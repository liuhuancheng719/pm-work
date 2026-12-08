using System.ComponentModel;
using System.Diagnostics;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace PmWork.Desktop;

internal sealed record AppUpdateState(string CurrentVersion, string Repo)
{
    public bool IsDesktopApp => true;
    public bool Configured => Repo.Length > 0;
    public string Status { get; init; } = "idle";
    public bool HasUpdate { get; init; }
    public string LatestVersion { get; init; } = CurrentVersion;
    public string ReleaseNotes { get; init; } = "";
    public string ReleaseUrl { get; init; } = Repo.Length > 0 ? $"https://github.com/{Repo}/releases" : "";
    public string DownloadUrl { get; init; } = "";
    public string AssetName { get; init; } = "";
    public double Progress { get; init; }
    public string StatusMessage { get; init; } = "";
    public string Error { get; init; } = "";
}

internal sealed class UpdateManager
{
    private const string ExeName = "PM Work.exe";
    private static readonly HttpClient Http = new();
    internal static readonly JsonSerializerOptions WebJson = new(JsonSerializerDefaults.Web);
    private static readonly string BaseDir = AppContext.BaseDirectory;
    private readonly CancellationToken lifetime;
    internal AppUpdateState State { get; private set; }
    internal bool IsBusy => State.Status is "checking" or "downloading" or "installing";
    internal event Action? StateChanged;

    internal UpdateManager(CancellationToken lifetime)
    {
        this.lifetime = lifetime;
        var assembly = Assembly.GetExecutingAssembly();
        var version = NormalizeVersion(assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion
            ?? assembly.GetName().Version?.ToString() ?? "0.1.0");
        var repo = Environment.GetEnvironmentVariable("PM_WORK_GITHUB_REPO")?.Trim();
        if (string.IsNullOrEmpty(repo))
        {
            repo = assembly.GetCustomAttributes<AssemblyMetadataAttribute>()
                .FirstOrDefault(attribute => attribute.Key == "PMWorkGitHubRepo")?.Value?.Trim() ?? "";
        }
        State = new AppUpdateState(version, repo) { Status = repo.Length == 0 ? "unconfigured" : "idle" };
    }

    internal async Task CheckAsync(bool silent = false)
    {
        if (IsBusy || !State.Configured || lifetime.IsCancellationRequested)
            return;

        SetState(State with { Status = "checking", StatusMessage = "正在检查新版本…", Error = "" });
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(lifetime);
            timeout.CancelAfter(TimeSpan.FromSeconds(12));
            if (!Regex.IsMatch(State.Repo, @"\A[\w.-]+/[\w.-]+\z"))
                throw new InvalidOperationException("无效的 GitHub 仓库配置。");
            using var request = new HttpRequestMessage(HttpMethod.Get,
                $"https://api.github.com/repos/{State.Repo}/releases/latest");
            request.Headers.UserAgent.ParseAdd($"PM-Work/{State.CurrentVersion}");
            request.Headers.Accept.ParseAdd("application/vnd.github+json");
            using var response = await Http.SendAsync(request, timeout.Token);
            var releasesUrl = $"https://github.com/{State.Repo}/releases";
            if (response.StatusCode == HttpStatusCode.NotFound)
            {
                SetState(new AppUpdateState(State.CurrentVersion, State.Repo) { Status = "upToDate" });
                return;
            }
            response.EnsureSuccessStatusCode();
            await using var body = await response.Content.ReadAsStreamAsync(timeout.Token);
            var release = await JsonSerializer.DeserializeAsync<GitHubRelease>(body, WebJson, timeout.Token)
                ?? throw new JsonException("解析版本信息失败。");
            var latest = NormalizeVersion(release.TagName ?? release.Name ?? State.CurrentVersion);
            var releaseUrl = release.HtmlUrl ?? releasesUrl;
            var hasUpdate = IsNewer(latest, State.CurrentVersion);
            var asset = PickAsset(release.Assets ?? [],
                File.Exists(Path.Combine(BaseDir, "unins000.exe")) || !CanWriteTo(BaseDir));
            SetState(State with
            {
                Status = hasUpdate ? "available" : "upToDate",
                LatestVersion = latest,
                HasUpdate = hasUpdate,
                ReleaseNotes = release.Body?.Trim() ?? "",
                ReleaseUrl = releaseUrl,
                DownloadUrl = asset?.DownloadUrl ?? releaseUrl,
                AssetName = asset?.Name ?? "",
                Progress = 0,
                StatusMessage = ""
            });
        }
        catch (OperationCanceledException) when (lifetime.IsCancellationRequested) { }
        catch (Exception error)
        {
            SetState(State with
            {
                Status = silent ? "idle" : "error",
                StatusMessage = "",
                Error = silent ? "" : $"检查更新失败：{error.Message}"
            });
        }
    }

    internal async Task<bool> InstallAsync(Action onBeforeQuit)
    {
        if (!State.HasUpdate || IsBusy || lifetime.IsCancellationRequested)
            return false;

        string? workDir = null;
        var handedOff = false;
        try
        {
            var isExe = State.AssetName.EndsWith(".exe", StringComparison.OrdinalIgnoreCase);
            var isZip = State.AssetName.EndsWith(".zip", StringComparison.OrdinalIgnoreCase);
            if ((!isExe && !isZip) || (isZip && !CanWriteTo(BaseDir)))
            {
                OpenBrowser(State.DownloadUrl);
                return false;
            }

            if (!Uri.TryCreate(State.DownloadUrl, UriKind.Absolute, out var download) || download.Scheme != "https")
                throw new InvalidOperationException("无效的更新下载地址。");

            workDir = Path.Combine(Path.GetTempPath(), $"pm-work-update-{Guid.NewGuid():N}");
            Directory.CreateDirectory(workDir);
            var file = Path.Combine(workDir, isExe ? "setup.exe" : "update.zip");
            SetState(State with { Status = "downloading", Progress = 0, Error = "",
                StatusMessage = $"正在下载新版本 v{State.LatestVersion}…" });
            await DownloadAsync(download, file);
            SetState(State with { Status = "installing", Progress = 100, StatusMessage = "正在准备安装新版本…" });

            ProcessStartInfo start;
            if (isExe)
            {
                start = new ProcessStartInfo(file)
                {
                    UseShellExecute = true,
                    WorkingDirectory = workDir,
                    Arguments = "/SILENT /CLOSEAPPLICATIONS /NORESTART /RELAUNCH"
                };
            }
            else
            {
                var extracted = Path.Combine(workDir, "extracted");
                await Task.Run(() => ZipFile.ExtractToDirectory(file, extracted), lifetime);
                var source = File.Exists(Path.Combine(extracted, ExeName)) ? extracted :
                    Directory.EnumerateDirectories(extracted).FirstOrDefault(dir => File.Exists(Path.Combine(dir, ExeName)));
                if (source is null)
                    throw new InvalidDataException($"更新包中未找到 {ExeName}。");

                var script = Path.Combine(workDir, "apply-update.ps1");
                await File.WriteAllTextAsync(script, ApplyZipScript, lifetime);
                start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,
                    "WindowsPowerShell", "v1.0", "powershell.exe"))
                {
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WorkingDirectory = Path.GetTempPath()
                };
                foreach (var arg in new[] { "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                             "-File", script, Environment.ProcessId.ToString(), source, Path.TrimEndingDirectorySeparator(BaseDir) })
                    start.ArgumentList.Add(arg);
            }

            lifetime.ThrowIfCancellationRequested();
            onBeforeQuit();
            Launch(start);
            handedOff = true;
            return true;
        }
        catch (OperationCanceledException) when (lifetime.IsCancellationRequested)
        {
            return false;
        }
        catch (Exception error)
        {
            SetState(State with { Status = "error", StatusMessage = "", Error = $"安装更新失败：{error.Message}" });
            return false;
        }
        finally
        {
            if (!handedOff && workDir is not null)
            {
                try { Directory.Delete(workDir, recursive: true); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }
    }

    private async Task DownloadAsync(Uri url, string file)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(lifetime);
        timeout.CancelAfter(TimeSpan.FromMinutes(15));
        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        request.Headers.UserAgent.ParseAdd($"PM-Work/{State.CurrentVersion}");
        using var response = await Http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
        response.EnsureSuccessStatusCode();
        await using var input = await response.Content.ReadAsStreamAsync(timeout.Token);
        await using var output = File.Create(file);
        var length = response.Content.Headers.ContentLength;
        var buffer = new byte[65536];
        long received = 0;
        int count;
        while ((count = await input.ReadAsync(buffer, timeout.Token)) > 0)
        {
            await output.WriteAsync(buffer.AsMemory(0, count), timeout.Token);
            received += count;
            if (length is > 0)
            {
                var progress = Math.Min(99, (int)(100d * received / length.Value));
                if (progress != State.Progress)
                    SetState(State with { Progress = progress, StatusMessage = $"正在下载新版本 ({progress}%)…" });
            }
        }
    }

    internal static void OpenBrowser(string url)
    {
        if (Uri.TryCreate(url, UriKind.Absolute, out var target) && target.Scheme is "http" or "https")
            Launch(new ProcessStartInfo(target.AbsoluteUri) { UseShellExecute = true });
    }

    private static void Launch(ProcessStartInfo start)
    {
        using var process = Process.Start(start);
        if (process is null && !start.UseShellExecute)
            throw new Win32Exception("无法启动更新程序。");
    }

    private void SetState(AppUpdateState state)
    {
        State = state;
        if (!lifetime.IsCancellationRequested)
            StateChanged?.Invoke();
    }

    private static bool CanWriteTo(string folder)
    {
        var probe = Path.Combine(folder, $".pm-work-write-{Guid.NewGuid():N}");
        try
        {
            using var file = new FileStream(probe, FileMode.CreateNew, FileAccess.Write, FileShare.None, 1, FileOptions.DeleteOnClose);
            return true;
        }
        catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
    }

    private static string NormalizeVersion(string version) =>
        version.Trim().TrimStart('v', 'V').Split('+', 2)[0];

    private static bool IsNewer(string latest, string current)
    {
        var left = latest.Split('-', 2)[0].Split('.');
        var right = current.Split('-', 2)[0].Split('.');
        for (var index = 0; index < Math.Max(left.Length, right.Length); index++)
        {
            var a = index < left.Length && int.TryParse(left[index], out var first) ? first : 0;
            var b = index < right.Length && int.TryParse(right[index], out var second) ? second : 0;
            if (a != b)
                return a > b;
        }
        return false;
    }

    private static ReleaseAsset? PickAsset(IEnumerable<ReleaseAsset> assets, bool preferInstaller)
    {
        var candidates = assets.Where(asset => !string.IsNullOrWhiteSpace(asset.DownloadUrl) &&
            Regex.IsMatch(asset.Name ?? "", "(?<!dar)win", RegexOptions.IgnoreCase)).ToArray();
        var installer = candidates.FirstOrDefault(asset => Regex.IsMatch(asset.Name ?? "",
            @"win.*setup.*\.exe$", RegexOptions.IgnoreCase));
        var zip = candidates.FirstOrDefault(asset => asset.Name?.EndsWith(".zip", StringComparison.OrdinalIgnoreCase) == true);
        return preferInstaller
            ? installer ?? candidates.FirstOrDefault(asset => asset.Name?.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) == true) ?? zip
            : zip ?? installer;
    }

    private sealed record GitHubRelease(
        [property: JsonPropertyName("tag_name")] string? TagName,
        string? Name, string? Body,
        [property: JsonPropertyName("html_url")] string? HtmlUrl,
        ReleaseAsset[]? Assets);

    private sealed record ReleaseAsset(string? Name,
        [property: JsonPropertyName("browser_download_url")] string? DownloadUrl);

    private const string ApplyZipScript = """
        param([int]$ParentPid, [string]$Source, [string]$Target)
        $ErrorActionPreference = 'Stop'
        if (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue) {
            Wait-Process -Id $ParentPid -ErrorAction SilentlyContinue
        }

        $backup = Join-Path $PSScriptRoot 'backup'
        $changed = [System.Collections.Generic.List[object]]::new()
        $app = Join-Path $Target 'PM Work.exe'
        try {
            foreach ($file in Get-ChildItem -LiteralPath $Source -Recurse -File -Force) {
                $relative = $file.FullName.Substring($Source.Length + 1)
                $destination = Join-Path $Target $relative
                $original = $null
                if ([IO.File]::Exists($destination)) {
                    $original = Join-Path $backup $relative
                    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($original)) | Out-Null
                    [IO.File]::Copy($destination, $original)
                }
                [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination)) | Out-Null
                $changed.Add(@{ Destination = $destination; Original = $original })
                [IO.File]::Copy($file.FullName, $destination, $true)
            }
            Start-Process -FilePath $app -WorkingDirectory $Target
        } catch {
            foreach ($entry in $changed) {
                if ($entry.Original) {
                    [IO.File]::Copy($entry.Original, $entry.Destination, $true)
                } else {
                    [IO.File]::Delete($entry.Destination)
                }
            }
            Start-Process -FilePath $app -WorkingDirectory $Target
        }
        Remove-Item -LiteralPath $PSScriptRoot -Recurse -Force
        """;
}
