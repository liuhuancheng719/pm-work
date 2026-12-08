import Cocoa
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var splashView: NSView!
    private var splashLabel: NSTextField!
    private var portMenuItem: NSMenuItem?
    private var updateAccessoryController: NSTitlebarAccessoryViewController?
    private var titlebarUpdateButton: NSButton?
    private var updateCheckTimer: Timer?
    private var urlObservation: NSKeyValueObservation?
    private var isInWorkbench = false
    private let server = ServerController()
    private let updater = UpdateManager()
    private var currentURL: URL?
    private var signalSources: [DispatchSourceSignal] = []

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupSignalHandlers()
        setupMainMenu()
        setupWindow()
        setupUpdater()

        server.start(
            preferredPort: PortManager.defaultPort,
            onReady: { [weak self] url, port, isDefault in
                guard let self else { return }
                self.currentURL = url
                self.window.title = isDefault
                    ? "PM Work"
                    : "PM Work (127.0.0.1:\(port))"
                self.portMenuItem?.title = isDefault
                    ? "当前端口：127.0.0.1:\(port)"
                    : "当前端口：127.0.0.1:\(port)（默认 3000 已被占用，已自动切换）"
                self.webView.load(URLRequest(url: url))
            },
            onError: { [weak self] message in
                self?.showFatalError(message)
            }
        )
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }

    func applicationWillTerminate(_ notification: Notification) {
        updateCheckTimer?.invalidate()
        updateCheckTimer = nil
        urlObservation?.invalidate()
        urlObservation = nil
        server.stop()
    }

    private func setupSignalHandlers() {
        for sig in [SIGINT, SIGTERM] {
            signal(sig, SIG_IGN)
            let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
            source.setEventHandler { [weak self] in
                self?.server.stop()
                NSApp.terminate(nil)
            }
            source.resume()
            signalSources.append(source)
        }
    }

    private func setupWindow() {
        let frame = NSRect(x: 0, y: 0, width: 1380, height: 880)
        window = NSWindow(
            contentRect: frame,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "PM Work"
        window.minSize = NSSize(width: 960, height: 640)
        window.center()
        window.delegate = self

        let container = NSView(frame: frame)
        container.autoresizingMask = [.width, .height]
        window.contentView = container

        let config = WKWebViewConfiguration()
        config.preferences.javaScriptCanOpenWindowsAutomatically = true
        config.userContentController.add(self, name: "pmWorkUpdater")
        webView = WKWebView(frame: container.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isHidden = true
        urlObservation = webView.observe(\.url, options: [.new]) { [weak self] webView, _ in
            guard let self else { return }
            let inWorkbench = (webView.url?.path ?? "").hasPrefix("/workbench")
            DispatchQueue.main.async {
                self.updateWorkbenchVisibility(inWorkbench)
            }
        }
        container.addSubview(webView)

        splashView = NSView(frame: container.bounds)
        splashView.autoresizingMask = [.width, .height]
        splashView.wantsLayer = true
        splashView.layer?.backgroundColor = NSColor.windowBackgroundColor.cgColor

        let stack = NSStackView()
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing = 12
        stack.translatesAutoresizingMaskIntoConstraints = false

        let spinner = NSProgressIndicator()
        spinner.style = .spinning
        spinner.controlSize = .regular
        spinner.startAnimation(nil)

        splashLabel = NSTextField(labelWithString: "正在启动 PM Work…")
        splashLabel.font = NSFont.systemFont(ofSize: 15, weight: .medium)
        splashLabel.textColor = .labelColor

        let subLabel = NSTextField(labelWithString: "正在分配本地端口并加载工作台，关闭窗口后将自动释放端口")
        subLabel.font = NSFont.systemFont(ofSize: 12)
        subLabel.textColor = .secondaryLabelColor

        stack.addArrangedSubview(spinner)
        stack.addArrangedSubview(splashLabel)
        stack.addArrangedSubview(subLabel)
        splashView.addSubview(stack)

        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: splashView.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: splashView.centerYAnchor),
        ])
        container.addSubview(splashView)

        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    private func setupMainMenu() {
        let mainMenu = NSMenu()

        // App menu
        let appItem = NSMenuItem()
        let appMenu = NSMenu(title: "PM Work")
        let portItem = NSMenuItem(title: "当前端口：启动中…", action: nil, keyEquivalent: "")
        portItem.isEnabled = false
        portMenuItem = portItem
        appMenu.addItem(portItem)
        appMenu.addItem(withTitle: "检查更新…", action: #selector(menuCheckForUpdates), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "在浏览器中打开", action: #selector(openInBrowser), keyEquivalent: "O")
        appMenu.addItem(withTitle: "重新加载页面", action: #selector(reloadPage), keyEquivalent: "r")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "退出 PM Work", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        mainMenu.addItem(appItem)

        // Edit menu (essential for Cmd+C/V/X/A/Z inside WKWebView)
        let editItem = NSMenuItem()
        let editMenu = NSMenu(title: "编辑")
        editMenu.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "重做", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "拷贝", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu
        mainMenu.addItem(editItem)

        NSApp.mainMenu = mainMenu
    }

    @objc private func reloadPage() {
        webView.reload()
    }

    @objc private func openInBrowser() {
        if let url = currentURL {
            NSWorkspace.shared.open(url)
        }
    }

    // MARK: - Auto Update & Titlebar Button

    private static let updateCheckIntervalSeconds: TimeInterval = 2 * 60 * 60

    private func setupUpdater() {
        updater.onStateChange = { [weak self] state in
            self?.syncUpdateUI(state)
        }
        updater.checkForUpdates(silent: true)
        updateCheckTimer?.invalidate()
        updateCheckTimer = Timer.scheduledTimer(
            withTimeInterval: Self.updateCheckIntervalSeconds,
            repeats: true
        ) { [weak self] _ in
            self?.updater.checkForUpdates(silent: true)
        }
    }

    private func updateWorkbenchVisibility(_ inWorkbench: Bool) {
        guard isInWorkbench != inWorkbench else { return }
        isInWorkbench = inWorkbench
        syncUpdateUI(updater.state)
    }

    private func ensureTitlebarUpdateButton() {
        guard updateAccessoryController == nil else { return }

        let button = NSButton(title: "立即更新", target: self, action: #selector(handleTitlebarUpdateClick))
        button.bezelStyle = .rounded
        button.isBordered = false
        button.wantsLayer = true
        button.layer?.cornerRadius = 11
        button.layer?.backgroundColor = NSColor(calibratedRed: 0.09, green: 0.09, blue: 0.11, alpha: 1.0).cgColor
        button.font = NSFont.systemFont(ofSize: 11.5, weight: .medium)
        button.contentTintColor = .white
        button.attributedTitle = NSAttributedString(
            string: "立即更新",
            attributes: [
                .foregroundColor: NSColor.white,
                .font: NSFont.systemFont(ofSize: 11.5, weight: .medium),
            ]
        )
        button.translatesAutoresizingMaskIntoConstraints = false

        let holder = NSView(frame: NSRect(x: 0, y: 0, width: 88, height: 28))
        holder.addSubview(button)
        NSLayoutConstraint.activate([
            button.centerYAnchor.constraint(equalTo: holder.centerYAnchor),
            button.leadingAnchor.constraint(equalTo: holder.leadingAnchor, constant: 4),
            button.trailingAnchor.constraint(equalTo: holder.trailingAnchor, constant: -10),
            button.heightAnchor.constraint(equalToConstant: 22),
            button.widthAnchor.constraint(greaterThanOrEqualToConstant: 72),
        ])

        let accessory = NSTitlebarAccessoryViewController()
        accessory.view = holder
        accessory.layoutAttribute = .right
        window.addTitlebarAccessoryViewController(accessory)

        self.updateAccessoryController = accessory
        self.titlebarUpdateButton = button
    }

    private func removeTitlebarUpdateButton() {
        guard let accessory = updateAccessoryController else { return }
        if let idx = window.titlebarAccessoryViewControllers.firstIndex(of: accessory) {
            window.removeTitlebarAccessoryViewController(at: idx)
        }
        updateAccessoryController = nil
        titlebarUpdateButton = nil
    }

    private func setTitlebarButtonText(_ text: String, enabled: Bool) {
        guard let button = titlebarUpdateButton else { return }
        button.isEnabled = enabled
        button.attributedTitle = NSAttributedString(
            string: text,
            attributes: [
                .foregroundColor: NSColor.white,
                .font: NSFont.systemFont(ofSize: 11.5, weight: .medium),
            ]
        )
        let textWidth = (text as NSString).size(withAttributes: [
            .font: NSFont.systemFont(ofSize: 11.5, weight: .medium),
        ]).width
        if let holder = updateAccessoryController?.view {
            holder.setFrameSize(NSSize(width: max(88, ceil(textWidth) + 34), height: 28))
        }
    }

    private func syncUpdateUI(_ state: AppUpdateState) {
        if state.hasUpdate && isInWorkbench {
            ensureTitlebarUpdateButton()
            if state.status == "downloading" {
                setTitlebarButtonText("更新中 \(Int(state.progress))%", enabled: false)
            } else if state.status == "installing" {
                setTitlebarButtonText("安装中…", enabled: false)
            } else {
                setTitlebarButtonText("立即更新", enabled: true)
            }
            titlebarUpdateButton?.toolTip = "发现新版本 v\(state.latestVersion)，点击立即更新"
        } else {
            removeTitlebarUpdateButton()
        }

        pushUpdaterStateToWebView(state)
    }

    private func pushUpdaterStateToWebView(_ state: AppUpdateState) {
        guard let json = state.toJSONString() else { return }
        let js = """
        window.__pmWorkUpdaterState = \(json);
        window.dispatchEvent(new CustomEvent("pmwork-updater-change", { detail: window.__pmWorkUpdaterState }));
        """
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    @objc private func handleTitlebarUpdateClick() {
        updater.installUpdate { [weak self] in
            self?.server.stop()
        }
    }

    @objc private func menuCheckForUpdates() {
        updater.checkForUpdates(silent: false)
    }

    // MARK: - WKScriptMessageHandler

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "pmWorkUpdater",
              let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }

        switch action {
        case "getState":
            pushUpdaterStateToWebView(updater.state)
        case "check":
            updater.checkForUpdates(silent: false)
        case "install":
            updater.installUpdate { [weak self] in
                self?.server.stop()
            }
        case "openRelease":
            if let url = URL(string: updater.state.releaseUrl) {
                NSWorkspace.shared.open(url)
            }
        case "setWorkbenchActive":
            let active = (body["active"] as? Bool) ?? false
            updateWorkbenchVisibility(active)
        default:
            break
        }
    }

    private func showFatalError(_ message: String) {
        let alert = NSAlert()
        alert.alertStyle = .critical
        alert.messageText = "启动失败"
        alert.informativeText = message
        alert.addButton(withTitle: "退出")
        alert.runModal()
        server.stop()
        NSApp.terminate(nil)
    }

    // MARK: - WKNavigationDelegate

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView.isHidden {
            webView.isHidden = false
            splashView.isHidden = true
        }
        updateWorkbenchVisibility((webView.url?.path ?? "").hasPrefix("/workbench"))
        pushUpdaterStateToWebView(updater.state)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        if navigationAction.shouldPerformDownload {
            decisionHandler(.download)
            return
        }
        if let url = navigationAction.request.url,
           let scheme = url.scheme?.lowercased(),
           (scheme == "http" || scheme == "https"),
           url.host != "127.0.0.1" && url.host != "localhost" {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationResponse: WKNavigationResponse,
        decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
    ) {
        if !navigationResponse.canShowMIMEType {
            decisionHandler(.download)
            return
        }
        if let http = navigationResponse.response as? HTTPURLResponse,
           let disposition = http.value(forHTTPHeaderField: "Content-Disposition"),
           disposition.lowercased().contains("attachment") {
            decisionHandler(.download)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    // MARK: - WKDownloadDelegate

    func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String,
        completionHandler: @escaping (URL?) -> Void
    ) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename.isEmpty ? "download" : suggestedFilename
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.beginSheetModal(for: window) { result in
            completionHandler(result == .OK ? panel.url : nil)
        }
    }

    // MARK: - WKUIDelegate

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        guard let url = navigationAction.request.url else { return nil }
        if url.host == "127.0.0.1" || url.host == "localhost" {
            NSWorkspace.shared.open(url)
        } else {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping ([URL]?) -> Void
    ) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = true
        panel.beginSheetModal(for: window) { result in
            completionHandler(result == .OK ? panel.urls : nil)
        }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = "提示"
        alert.informativeText = message
        alert.addButton(withTitle: "好")
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = "确认"
        alert.informativeText = message
        alert.addButton(withTitle: "确定")
        alert.addButton(withTitle: "取消")
        alert.beginSheetModal(for: window) { resp in
            completionHandler(resp == .alertFirstButtonReturn)
        }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (String?) -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = prompt
        let input = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
        input.stringValue = defaultText ?? ""
        alert.accessoryView = input
        alert.addButton(withTitle: "确定")
        alert.addButton(withTitle: "取消")
        alert.beginSheetModal(for: window) { resp in
            completionHandler(resp == .alertFirstButtonReturn ? input.stringValue : nil)
        }
    }
}
