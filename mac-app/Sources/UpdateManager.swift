import Cocoa
import Foundation

struct AppUpdateState {
    var currentVersion: String
    var repo: String
    var configured: Bool
    var status: String // idle, checking, upToDate, available, downloading, installing, error, unconfigured
    var hasUpdate: Bool
    var latestVersion: String
    var releaseNotes: String
    var releaseUrl: String
    var downloadUrl: String
    var assetName: String
    var progress: Double
    var statusMessage: String
    var error: String

    func toJSONString() -> String? {
        let dict: [String: Any] = [
            "isDesktopApp": true,
            "currentVersion": currentVersion,
            "repo": repo,
            "configured": configured,
            "status": status,
            "hasUpdate": hasUpdate,
            "latestVersion": latestVersion,
            "releaseNotes": releaseNotes,
            "releaseUrl": releaseUrl,
            "downloadUrl": downloadUrl,
            "assetName": assetName,
            "progress": progress,
            "statusMessage": statusMessage,
            "error": error,
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: dict, options: []),
              let json = String(data: data, encoding: .utf8) else {
            return nil
        }
        return json
    }
}

final class UpdateManager: NSObject, URLSessionDownloadDelegate {
    private(set) var state: AppUpdateState
    var onStateChange: ((AppUpdateState) -> Void)?

    private var downloadSession: URLSession?
    private var downloadTask: URLSessionDownloadTask?
    private var onBeforeQuit: (() -> Void)?
    private var tempWorkDir: URL?

    override init() {
        let info = Bundle.main.infoDictionary ?? [:]
        let version = (info["CFBundleShortVersionString"] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let currentVersion = (version?.isEmpty == false) ? version! : "0.1.0"

        let envRepo = ProcessInfo.processInfo.environment["PM_WORK_GITHUB_REPO"]?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let plistRepo = (info["PMWorkGitHubRepo"] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let repo = !envRepo.isEmpty ? envRepo : plistRepo

        self.state = AppUpdateState(
            currentVersion: currentVersion,
            repo: repo,
            configured: !repo.isEmpty,
            status: repo.isEmpty ? "unconfigured" : "idle",
            hasUpdate: false,
            latestVersion: currentVersion,
            releaseNotes: "",
            releaseUrl: repo.isEmpty ? "" : "https://github.com/\(repo)/releases",
            downloadUrl: "",
            assetName: "",
            progress: 0,
            statusMessage: "",
            error: ""
        )
        super.init()
    }

    private func notify() {
        let snapshot = state
        DispatchQueue.main.async { [weak self] in
            self?.onStateChange?(snapshot)
        }
    }

    func checkForUpdates(silent: Bool) {
        if state.status == "checking" || state.status == "downloading" || state.status == "installing" {
            return
        }
        guard !state.repo.isEmpty else {
            state.configured = false
            state.status = "unconfigured"
            state.hasUpdate = false
            state.error = ""
            notify()
            return
        }

        state.configured = true
        state.status = "checking"
        state.error = ""
        state.statusMessage = "正在检查新版本…"
        notify()

        guard let url = URL(string: "https://api.github.com/repos/\(state.repo)/releases/latest") else {
            state.status = silent ? "idle" : "error"
            state.error = silent ? "" : "无效的 GitHub 仓库配置：\(state.repo)"
            notify()
            return
        }

        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 12)
        req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        req.setValue("PM-Work/\(state.currentVersion)", forHTTPHeaderField: "User-Agent")

        URLSession.shared.dataTask(with: req) { [weak self] data, response, error in
            guard let self else { return }

            if let error {
                self.state.status = silent ? "idle" : "error"
                self.state.statusMessage = ""
                self.state.error = silent ? "" : "检查更新失败：\(error.localizedDescription)"
                self.notify()
                return
            }

            if let http = response as? HTTPURLResponse {
                if http.statusCode == 404 {
                    self.state.status = "upToDate"
                    self.state.hasUpdate = false
                    self.state.latestVersion = self.state.currentVersion
                    self.state.statusMessage = ""
                    self.state.error = ""
                    self.notify()
                    return
                }
                if !(200...299).contains(http.statusCode) {
                    self.state.status = silent ? "idle" : "error"
                    self.state.statusMessage = ""
                    self.state.error = silent ? "" : "GitHub API 返回状态 \(http.statusCode)"
                    self.notify()
                    return
                }
            }

            guard let data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                self.state.status = silent ? "idle" : "error"
                self.state.statusMessage = ""
                self.state.error = silent ? "" : "解析版本信息失败"
                self.notify()
                return
            }

            let rawTag = (json["tag_name"] as? String) ?? (json["name"] as? String) ?? self.state.currentVersion
            let latestVersion = Self.normalizeVersion(rawTag)
            let releaseNotes = ((json["body"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let releaseUrl = (json["html_url"] as? String) ?? "https://github.com/\(self.state.repo)/releases"
            let assets = (json["assets"] as? [[String: Any]]) ?? []
            let picked = Self.pickAsset(assets)
            let hasUpdate = Self.isNewer(latest: latestVersion, current: self.state.currentVersion)

            self.state.latestVersion = latestVersion
            self.state.releaseNotes = releaseNotes
            self.state.releaseUrl = releaseUrl
            self.state.downloadUrl = picked?.url ?? releaseUrl
            self.state.assetName = picked?.name ?? ""
            self.state.hasUpdate = hasUpdate
            self.state.status = hasUpdate ? "available" : "upToDate"
            self.state.statusMessage = ""
            self.state.error = ""
            self.notify()
        }.resume()
    }

    func installUpdate(onBeforeQuit: @escaping () -> Void) {
        guard state.hasUpdate else { return }
        if state.status == "downloading" || state.status == "installing" { return }

        guard let downloadURL = URL(string: state.downloadUrl), !state.downloadUrl.isEmpty else {
            if let fallback = URL(string: state.releaseUrl) {
                NSWorkspace.shared.open(fallback)
            }
            return
        }

        // Only auto-replace when asset is a .zip bundle; otherwise open browser to download DMG/Release
        if !state.assetName.lowercased().hasSuffix(".zip") {
            NSWorkspace.shared.open(downloadURL)
            return
        }

        // Ensure current bundle is in a writable directory (not running directly from read-only DMG volume)
        let bundleURL = Bundle.main.bundleURL
        let parentDir = bundleURL.deletingLastPathComponent()
        if bundleURL.path.hasPrefix("/Volumes/") || !FileManager.default.isWritableFile(atPath: parentDir.path) {
            state.status = "error"
            state.error = "请先将 PM Work.app 拖入「应用程序」文件夹后再使用自动更新，或点击查看 Release 手动下载。"
            notify()
            return
        }

        self.onBeforeQuit = onBeforeQuit
        state.status = "downloading"
        state.progress = 0
        state.statusMessage = "正在下载新版本 v\(state.latestVersion)…"
        state.error = ""
        notify()

        let config = URLSessionConfiguration.ephemeral
        let session = URLSession(configuration: config, delegate: self, delegateQueue: nil)
        self.downloadSession = session
        var req = URLRequest(url: downloadURL)
        req.setValue("PM-Work/\(state.currentVersion)", forHTTPHeaderField: "User-Agent")
        let task = session.downloadTask(with: req)
        self.downloadTask = task
        task.resume()
    }

    // MARK: - URLSessionDownloadDelegate

    func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didWriteData bytesWritten: Int64,
        totalBytesWritten: Int64,
        totalBytesExpectedToWrite: Int64
    ) {
        if totalBytesExpectedToWrite > 0 {
            let pct = Double(totalBytesWritten) / Double(totalBytesExpectedToWrite) * 100.0
            state.progress = min(99, max(0, pct))
            state.statusMessage = "正在下载新版本 (\(Int(state.progress))%)…"
            notify()
        }
    }

    func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didFinishDownloadingTo location: URL
    ) {
        let workDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("pm-work-update-\(UUID().uuidString)", isDirectory: true)
        self.tempWorkDir = workDir

        do {
            try FileManager.default.createDirectory(at: workDir, withIntermediateDirectories: true)
            let zipURL = workDir.appendingPathComponent("update.zip")
            try FileManager.default.moveItem(at: location, to: zipURL)

            state.status = "installing"
            state.progress = 100
            state.statusMessage = "正在解压并安装新版本…"
            notify()

            let extractDir = workDir.appendingPathComponent("extracted", isDirectory: true)
            try FileManager.default.createDirectory(at: extractDir, withIntermediateDirectories: true)

            let unzip = Process()
            unzip.executableURL = URL(fileURLWithPath: "/usr/bin/ditto")
            unzip.arguments = ["-x", "-k", zipURL.path, extractDir.path]
            try unzip.run()
            unzip.waitUntilExit()
            guard unzip.terminationStatus == 0 else {
                throw NSError(domain: "PMWorkUpdater", code: 1, userInfo: [NSLocalizedDescriptionKey: "解压更新包失败"])
            }

            guard let newAppURL = findAppBundle(in: extractDir) else {
                throw NSError(domain: "PMWorkUpdater", code: 2, userInfo: [NSLocalizedDescriptionKey: "更新包中未找到 .app 应用"])
            }

            let targetAppURL = Bundle.main.bundleURL
            let pid = ProcessInfo.processInfo.processIdentifier
            let scriptURL = workDir.appendingPathComponent("apply-update.sh")
            let script = """
            #!/bin/sh
            set -e
            PID=\(pid)
            TARGET="\(Self.shellEscape(targetAppURL.path))"
            NEW_APP="\(Self.shellEscape(newAppURL.path))"
            BACKUP="${TARGET}.old-backup"
            WORKDIR="\(Self.shellEscape(workDir.path))"

            for i in $(seq 1 60); do
              if ! kill -0 "$PID" 2>/dev/null; then
                break
              fi
              sleep 0.25
            done

            rm -rf "$BACKUP"
            mv "$TARGET" "$BACKUP"
            if mv "$NEW_APP" "$TARGET"; then
              rm -rf "$BACKUP"
            else
              mv "$BACKUP" "$TARGET"
              exit 1
            fi

            /usr/bin/xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null || true
            /usr/bin/open -n "$TARGET"
            rm -rf "$WORKDIR"
            """
            try script.write(to: scriptURL, atomically: true, encoding: .utf8)
            try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: scriptURL.path)

            let runner = Process()
            runner.executableURL = URL(fileURLWithPath: "/bin/sh")
            runner.arguments = [scriptURL.path]
            try runner.run()

            DispatchQueue.main.async { [weak self] in
                self?.onBeforeQuit?()
                NSApp.terminate(nil)
            }
        } catch {
            state.status = "error"
            state.statusMessage = ""
            state.error = "安装更新失败：\(error.localizedDescription)"
            notify()
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if let error {
            state.status = "error"
            state.statusMessage = ""
            state.error = "下载更新失败：\(error.localizedDescription)"
            notify()
        }
        downloadSession?.finishTasksAndInvalidate()
        downloadSession = nil
        downloadTask = nil
    }

    // MARK: - Helpers

    private func findAppBundle(in dir: URL) -> URL? {
        guard let items = try? FileManager.default.contentsOfDirectory(
            at: dir,
            includingPropertiesForKeys: nil,
            options: [.skipsHiddenFiles]
        ) else { return nil }
        if let direct = items.first(where: { $0.pathExtension.lowercased() == "app" }) {
            return direct
        }
        for item in items {
            if let nested = findAppBundle(in: item) {
                return nested
            }
        }
        return nil
    }

    private static func shellEscape(_ value: String) -> String {
        value.replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "\"", with: "\\\"")
            .replacingOccurrences(of: "$", with: "\\$")
            .replacingOccurrences(of: "`", with: "\\`")
    }

    private static func normalizeVersion(_ raw: String) -> String {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.lowercased().hasPrefix("v") {
            s.removeFirst()
        }
        return s
    }

    private static func isNewer(latest: String, current: String) -> Bool {
        let lParts = latest.split(separator: "-").first.map {
            $0.split(separator: ".").map { Int($0) ?? 0 }
        } ?? [0]
        let cParts = current.split(separator: "-").first.map {
            $0.split(separator: ".").map { Int($0) ?? 0 }
        } ?? [0]
        let count = max(lParts.count, cParts.count, 3)
        for i in 0..<count {
            let a = i < lParts.count ? lParts[i] : 0
            let b = i < cParts.count ? cParts[i] : 0
            if a > b { return true }
            if a < b { return false }
        }
        return false
    }

    private static func pickAsset(_ assets: [[String: Any]]) -> (name: String, url: String)? {
        let parsed: [(name: String, url: String)] = assets.compactMap { item in
            guard let name = item["name"] as? String,
                  let url = item["browser_download_url"] as? String else { return nil }
            let platformName = name.lowercased().replacingOccurrences(of: "darwin", with: "")
            guard !platformName.contains("win") else { return nil }
            return (name, url)
        }
        if let armZip = parsed.first(where: {
            $0.name.lowercased().contains("arm64") && $0.name.lowercased().hasSuffix(".zip")
        }) {
            return armZip
        }
        if let anyZip = parsed.first(where: { $0.name.lowercased().hasSuffix(".zip") }) {
            return anyZip
        }
        return parsed.first(where: { $0.name.lowercased().hasSuffix(".dmg") })
    }
}
