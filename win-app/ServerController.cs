using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace PmWork.Desktop;

internal sealed class ServerController
{
    internal static string DataDir { get; } = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PM Work");

    private static readonly string LogPath = Path.Combine(DataDir, "desktop-server.log");
    private readonly object logLock = new();
    private Process? child;
    private SafeFileHandle? job;
    private StreamWriter? log;

    internal async Task<Uri> StartAsync(CancellationToken cancellationToken)
    {
        var nodeDir = Path.Combine(AppContext.BaseDirectory, "resources", "node");
        var appDir = Path.Combine(AppContext.BaseDirectory, "resources", "app");
        var node = Path.Combine(nodeDir, "node.exe");
        var wrapper = Path.Combine(appDir, "server-wrapper.mjs");
        if (!File.Exists(node))
            throw new FileNotFoundException($"缺少内置 Node.js 运行时：{node}");
        if (!File.Exists(wrapper))
            throw new FileNotFoundException($"缺少服务入口文件：{wrapper}");

        Directory.CreateDirectory(DataDir);
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(TimeSpan.FromSeconds(30));
        using var http = new HttpClient(new HttpClientHandler { UseProxy = false, AllowAutoRedirect = false })
        {
            Timeout = TimeSpan.FromSeconds(1)
        };
        var excluded = new HashSet<int>();
        try
        {
            for (var attempt = 0; attempt <= 3; attempt++)
            {
                deadline.Token.ThrowIfCancellationRequested();
                var port = PortManager.FindAvailablePort(excluded);
                var url = new Uri($"http://127.0.0.1:{port}/");
                var process = StartProcess(node, wrapper, appDir, port, attempt != 0);
                while (!process.HasExited)
                {
                    try
                    {
                        using var response = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, deadline.Token);
                        deadline.Token.ThrowIfCancellationRequested();
                        if (!process.HasExited)
                            return url;
                    }
                    catch (HttpRequestException)
                    {
                        // The server is still starting.
                    }
                    catch (OperationCanceledException) when (!deadline.IsCancellationRequested)
                    {
                        // A single probe timed out.
                    }
                    await Task.Delay(250, deadline.Token);
                }

                Stop();
                excluded.Add(port);
            }

            throw new IOException($"本地服务异常退出，请检查日志：{LogPath}");
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            Stop();
            throw new TimeoutException($"本地服务启动超时，请检查日志：{LogPath}");
        }
        catch
        {
            Stop();
            throw;
        }
    }

    private Process StartProcess(string node, string wrapper, string appDir, int port, bool appendLog)
    {
        var start = new ProcessStartInfo(node)
        {
            WorkingDirectory = appDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        start.ArgumentList.Add(wrapper);
        start.Environment["NODE_ENV"] = "production";
        start.Environment["HOSTNAME"] = "127.0.0.1";
        start.Environment["PORT"] = port.ToString();
        start.Environment["PARENT_PID"] = Environment.ProcessId.ToString();
        start.Environment["WORKBENCH_DATA_DIR"] = DataDir;
        start.Environment.TryGetValue("PATH", out var existingPath);
        start.Environment["PATH"] = EnrichedPath(Path.GetDirectoryName(node)!, existingPath);

        var attemptLog = new StreamWriter(LogPath, appendLog) { AutoFlush = true };
        log = attemptLog;
        attemptLog.WriteLine($"[PM Work] Starting local server on port {port}");
        job = CreateServerJob();
        // Keep the Process alive after launch so the redirected stdin stays open.
        var process = new Process { StartInfo = start };
        process.OutputDataReceived += (_, args) => WriteLog(attemptLog, args.Data);
        process.ErrorDataReceived += (_, args) => WriteLog(attemptLog, args.Data);
        try
        {
            if (!process.Start())
                throw new IOException("无法启动本地服务。");
        }
        catch
        {
            process.Dispose();
            throw;
        }

        child = process;
        if (!AssignProcessToJobObject(job, process.SafeHandle))
        {
            var error = new Win32Exception(Marshal.GetLastWin32Error());
            if (!process.HasExited)
            {
                process.Kill(entireProcessTree: true);
                throw error;
            }
        }

        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
        return process;
    }

    internal void Stop()
    {
        var process = child;
        child = null;
        try
        {
            if (process is not null)
            {
                try { process.StandardInput.Close(); }
                catch (IOException) { }
                process.WaitForExit(2000);
            }
        }
        finally
        {
            // Closing this handle also terminates any descendants left in the job.
            job?.Dispose();
            job = null;
            process?.Dispose();
            lock (logLock)
            {
                log?.Dispose();
                log = null;
            }
        }
    }

    private void WriteLog(StreamWriter attemptLog, string? line)
    {
        if (line is null)
            return;
        lock (logLock)
        {
            if (ReferenceEquals(log, attemptLog))
                attemptLog.WriteLine(line);
        }
    }

    private static string EnrichedPath(string nodeDir, string? existing)
    {
        var roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string?[] paths =
        [
            nodeDir,
            Path.Combine(roaming, "npm"),
            Path.Combine(local, "Programs", "nodejs"),
            Path.Combine(home, ".local", "bin"),
            Path.Combine(home, ".volta", "bin"),
            Path.Combine(local, "Microsoft", "WinGet", "Links"),
            Environment.GetEnvironmentVariable("NVM_SYMLINK"),
            existing
        ];
        return string.Join(Path.PathSeparator, paths.Where(path => !string.IsNullOrWhiteSpace(path)));
    }

    private static SafeFileHandle CreateServerJob()
    {
        const int JobObjectExtendedLimitInformation = 9;
        const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;
        var handle = CreateJobObjectW(IntPtr.Zero, null);
        if (handle.IsInvalid)
        {
            var error = new Win32Exception(Marshal.GetLastWin32Error());
            handle.Dispose();
            throw error;
        }

        var limits = new ExtendedLimitInformation();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if (SetInformationJobObject(handle, JobObjectExtendedLimitInformation, ref limits,
                (uint)Marshal.SizeOf<ExtendedLimitInformation>()))
            return handle;

        var configurationError = new Win32Exception(Marshal.GetLastWin32Error());
        handle.Dispose();
        throw configurationError;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BasicLimitInformation
    {
        public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct IoCounters
    {
        public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount;
        public ulong ReadTransferCount, WriteTransferCount, OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ExtendedLimitInformation
    {
        public BasicLimitInformation BasicLimitInformation;
        public IoCounters IoInfo;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern SafeFileHandle CreateJobObjectW(IntPtr attributes, string? name);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetInformationJobObject(SafeFileHandle job, int infoClass,
        ref ExtendedLimitInformation info, uint length);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool AssignProcessToJobObject(SafeFileHandle job, SafeProcessHandle process);
}
