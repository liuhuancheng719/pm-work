using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace PmWork.Desktop;

internal sealed class MainForm : Form
{
    private readonly ServerController server;
    private readonly CancellationTokenSource lifetime = new();
    private readonly UpdateManager updater;
    private readonly System.Windows.Forms.Timer updateCheckTimer = new() { Interval = 2 * 60 * 60 * 1000 };
    private readonly WebView2 webView = new() { Dock = DockStyle.Fill, Visible = false };
    private readonly Panel splash = new() { Dock = DockStyle.Fill, BackColor = Color.White };
    private readonly Label splashDetail = new()
    {
        AutoSize = true,
        Anchor = AnchorStyles.None,
        Text = "正在分配本地端口并加载工作台，关闭窗口后将自动释放端口"
    };
    private readonly ToolStripMenuItem portItem = new("当前端口：分配中") { Enabled = false };
    private readonly ToolStripMenuItem checkItem = new("检查更新") { Enabled = false };
    private readonly ToolStripMenuItem browserItem = new("在浏览器中打开") { Enabled = false };
    private readonly ToolStripMenuItem reloadItem = new("重新加载页面") { Enabled = false, ShortcutKeys = Keys.Control | Keys.R };
    private readonly ToolStripMenuItem updateItem = new("立即更新") { Alignment = ToolStripItemAlignment.Right, Available = false };
    private Uri? serverUrl;
    private bool isInWorkbench;

    internal MainForm(ServerController server)
    {
        this.server = server;
        updater = new UpdateManager(lifetime.Token);
        Text = "PM Work";
        Size = new Size(1380, 880);
        MinimumSize = new Size(960, 640);
        StartPosition = FormStartPosition.CenterScreen;
        Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? Icon;

        var menu = new MenuStrip();
        var appMenu = new ToolStripMenuItem("PM Work");
        var exitItem = new ToolStripMenuItem("退出");
        appMenu.DropDownItems.AddRange(new ToolStripItem[]
        {
            portItem, checkItem, browserItem, reloadItem, new ToolStripSeparator(), exitItem
        });
        menu.Items.AddRange(new ToolStripItem[] { appMenu, updateItem });
        MainMenuStrip = menu;

        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 4 };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        var splashTitle = new Label
        {
            Text = "正在启动 PM Work…",
            AutoSize = true,
            Anchor = AnchorStyles.None,
            Font = new Font(Font.FontFamily, 18, FontStyle.Bold),
            Margin = new Padding(0, 0, 0, 12)
        };
        layout.Controls.Add(splashTitle, 0, 1);
        layout.Controls.Add(splashDetail, 0, 2);
        splash.Controls.Add(layout);
        Controls.Add(webView);
        Controls.Add(splash);
        Controls.Add(menu);

        exitItem.Click += (_, _) => Close();
        reloadItem.Click += (_, _) => webView.CoreWebView2?.Reload();
        browserItem.Click += (_, _) => OpenBrowser((webView.Source ?? serverUrl)?.AbsoluteUri ?? "");
        updateItem.Click += async (_, _) => await InstallUpdateAsync();
        checkItem.Click += async (_, _) =>
        {
            await updater.CheckAsync();
            if (lifetime.IsCancellationRequested)
                return;
            var state = updater.State;
            if (state.Status is "upToDate" or "error" or "unconfigured" || (state.HasUpdate && !isInWorkbench))
            {
                var message = state.Status switch
                {
                    "error" => state.Error,
                    "unconfigured" => "尚未配置 GitHub 发布仓库。",
                    "upToDate" => "当前已是最新版本。",
                    _ => $"发现新版本 v{state.LatestVersion}。请在工作台中安装更新。"
                };
                MessageBox.Show(this, message, "检查更新", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        };
        updater.StateChanged += OnUpdaterStateChanged;
        updateCheckTimer.Tick += async (_, _) => await updater.CheckAsync(silent: true);
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try
        {
            Directory.CreateDirectory(ServerController.DataDir);
            var environment = await CoreWebView2Environment.CreateAsync(
                userDataFolder: Path.Combine(ServerController.DataDir, "WebView2"));
            if (lifetime.IsCancellationRequested)
                return;
            await webView.EnsureCoreWebView2Async(environment);
            if (lifetime.IsCancellationRequested)
                return;
            var core = webView.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.WebMessageReceived += ReceiveWebMessage;
            core.NavigationStarting += (_, args) =>
            {
                if (Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri) &&
                    (uri.Scheme is "http" or "https") && !uri.IsLoopback)
                {
                    args.Cancel = true;
                    OpenBrowser(args.Uri);
                }
            };
            core.NewWindowRequested += (_, args) =>
            {
                args.Handled = true;
                OpenBrowser(args.Uri);
            };
            core.NavigationCompleted += OnNavigationCompleted;
            await core.AddScriptToExecuteOnDocumentCreatedAsync("""
                if (window.top === window && window.location.hostname === "127.0.0.1") {
                    window.webkit ??= {};
                    window.webkit.messageHandlers ??= {};
                    window.webkit.messageHandlers.pmWorkUpdater = {
                        postMessage: (message) => window.chrome.webview.postMessage(message)
                    };
                }
                """);
            if (lifetime.IsCancellationRequested)
                return;
            await StartServerAsync();
            if (lifetime.IsCancellationRequested)
                return;
            updateCheckTimer.Start();
            _ = updater.CheckAsync(silent: true);
        }
        catch (WebView2RuntimeNotFoundException) when (!lifetime.IsCancellationRequested)
        {
            var result = MessageBox.Show(this,
                "PM Work 需要 Microsoft Edge WebView2 运行时。是否打开微软下载页面？",
                "缺少 WebView2 运行时", MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
            if (result == DialogResult.Yes)
                OpenBrowser("https://developer.microsoft.com/microsoft-edge/webview2/#download-section");
            Close();
        }
        catch (Exception error)
        {
            if (!lifetime.IsCancellationRequested)
                ShowStartupError(error);
        }
    }

    private async Task StartServerAsync()
    {
        var url = await server.StartAsync(lifetime.Token);
        if (lifetime.IsCancellationRequested)
            return;
        var current = webView.Source;
        var destination = current is not null && IsWorkbenchOrigin(current)
            ? new UriBuilder(url) { Path = current.AbsolutePath, Query = current.Query, Fragment = current.Fragment }.Uri
            : url;
        serverUrl = url;
        Text = $"PM Work ({url.Authority})";
        portItem.Text = $"当前端口：{url.Port}";
        browserItem.Enabled = reloadItem.Enabled = true;
        SyncUpdateMenu();
        webView.CoreWebView2.Navigate(destination.AbsoluteUri);
    }

    private async void OnNavigationCompleted(object? sender, CoreWebView2NavigationCompletedEventArgs args)
    {
        if (lifetime.IsCancellationRequested || !IsWorkbenchOrigin(webView.Source))
            return;
        if (!args.IsSuccess)
        {
            if (args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled && splash.Visible)
                splashDetail.Text = "加载工作台失败，请从菜单重新加载页面。";
            return;
        }
        splash.Visible = false;
        webView.Visible = true;
        isInWorkbench = webView.Source?.AbsolutePath.StartsWith("/workbench", StringComparison.Ordinal) == true;
        SyncUpdateMenu();
        await PushUpdaterStateAsync();
    }

    private async void ReceiveWebMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (lifetime.IsCancellationRequested ||
            !Uri.TryCreate(args.Source, UriKind.Absolute, out var source) ||
            !IsWorkbenchOrigin(source))
            return;

        JsonDocument message;
        try { message = JsonDocument.Parse(args.WebMessageAsJson); }
        catch (JsonException) { return; }
        using (message)
        {
            var body = message.RootElement;
            if (body.ValueKind != JsonValueKind.Object ||
                !body.TryGetProperty("action", out var action) || action.ValueKind != JsonValueKind.String)
                return;
            switch (action.GetString())
            {
                case "getState":
                    await PushUpdaterStateAsync();
                    break;
                case "check":
                    await updater.CheckAsync();
                    break;
                case "install":
                    await InstallUpdateAsync();
                    break;
                case "openRelease":
                    OpenBrowser(updater.State.ReleaseUrl);
                    break;
                case "setWorkbenchActive":
                    isInWorkbench = body.TryGetProperty("active", out var active) && active.ValueKind == JsonValueKind.True;
                    SyncUpdateMenu();
                    break;
            }
        }
    }

    private bool IsWorkbenchOrigin(Uri? source) =>
        source is not null && serverUrl is not null &&
        source.Scheme == serverUrl.Scheme && source.Host == serverUrl.Host && source.Port == serverUrl.Port;

    private async void OnUpdaterStateChanged()
    {
        if (IsDisposed || Disposing || lifetime.IsCancellationRequested)
            return;
        if (InvokeRequired)
        {
            try { BeginInvoke((Action)OnUpdaterStateChanged); }
            catch (InvalidOperationException) when (IsDisposed || Disposing || !IsHandleCreated) { }
            return;
        }
        if (!IsHandleCreated)
            return;

        SyncUpdateMenu();
        await PushUpdaterStateAsync();
    }

    private void SyncUpdateMenu()
    {
        var state = updater.State;
        checkItem.Enabled = serverUrl is not null && !updater.IsBusy;
        updateItem.Available = state.HasUpdate && isInWorkbench;
        updateItem.Enabled = !updater.IsBusy;
        updateItem.Text = state.Status switch
        {
            "downloading" => $"更新中 {state.Progress:0}%",
            "installing" => "安装中…",
            _ => "立即更新"
        };
        updateItem.ToolTipText = $"发现新版本 v{state.LatestVersion}";
    }

    private async Task PushUpdaterStateAsync()
    {
        if (lifetime.IsCancellationRequested || webView.CoreWebView2 is not { } core ||
            serverUrl is null || !IsWorkbenchOrigin(webView.Source))
            return;

        var json = JsonSerializer.Serialize(updater.State, UpdateManager.WebJson);
        var origin = JsonSerializer.Serialize(serverUrl.GetLeftPart(UriPartial.Authority));
        try
        {
            await core.ExecuteScriptAsync($$"""
                if (window.location.origin === {{origin}}) {
                    window.__pmWorkUpdaterState = {{json}};
                    window.dispatchEvent(new CustomEvent("pmwork-updater-change", {
                        detail: window.__pmWorkUpdaterState
                    }));
                }
                """);
        }
        catch (COMException) { }
        catch (InvalidOperationException) { }
    }

    private async Task InstallUpdateAsync()
    {
        var serverStopped = false;
        if (await updater.InstallAsync(() =>
            {
                serverStopped = true;
                server.Stop();
            }))
        {
            Close();
            return;
        }

        if (!serverStopped || lifetime.IsCancellationRequested)
            return;
        try { await StartServerAsync(); }
        catch (Exception error)
        {
            if (!lifetime.IsCancellationRequested)
                ShowStartupError(error);
        }
    }

    private void OpenBrowser(string url)
    {
        try { UpdateManager.OpenBrowser(url); }
        catch (Win32Exception error)
        {
            MessageBox.Show(this, $"无法打开浏览器：{error.Message}", "PM Work",
                MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }

    private void ShowStartupError(Exception error)
    {
        MessageBox.Show(this, error.Message, "启动失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
        Close();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        if (!e.Cancel)
        {
            updateCheckTimer.Stop();
            lifetime.Cancel();
            server.Stop();
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            updater.StateChanged -= OnUpdaterStateChanged;
            updateCheckTimer.Dispose();
            lifetime.Dispose();
        }
        base.Dispose(disposing);
    }
}
