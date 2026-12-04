import Foundation
import Darwin

struct PortAllocation {
    let port: UInt16
    let isDefault: Bool
}

enum PortManager {
    static let defaultPort: UInt16 = 3000
    static let fallbackEndPort: UInt16 = 3050

    /// Probes 3000 first; if occupied, scans 3001..3050; if all busy, asks kernel for an ephemeral port.
    static func findAvailablePort(preferred: UInt16 = defaultPort, excluding: Set<UInt16> = []) -> PortAllocation? {
        if !excluding.contains(preferred), canBind(port: preferred) {
            return PortAllocation(port: preferred, isDefault: preferred == defaultPort)
        }
        for candidate in (preferred + 1)...fallbackEndPort {
            if !excluding.contains(candidate), canBind(port: candidate) {
                return PortAllocation(port: candidate, isDefault: false)
            }
        }
        if let ephemeral = bindEphemeralPort() {
            return PortAllocation(port: ephemeral, isDefault: false)
        }
        return nil
    }

    private static func canBind(port: UInt16) -> Bool {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return false }
        defer { close(fd) }

        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        addr.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))

        let result = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        return result == 0
    }

    private static func bindEphemeralPort() -> UInt16? {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return nil }
        defer { close(fd) }

        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = 0
        addr.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))

        let bound = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard bound == 0 else { return nil }

        var assigned = sockaddr_in()
        var len = socklen_t(MemoryLayout<sockaddr_in>.size)
        let ok = withUnsafeMutablePointer(to: &assigned) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                getsockname(fd, $0, &len)
            }
        }
        guard ok == 0 else { return nil }
        return UInt16(bigEndian: assigned.sin_port)
    }
}

final class ServerController {
    private var process: Process?
    private var keepAlivePipe: Pipe?
    private(set) var currentPort: UInt16 = 0
    private(set) var usedDefaultPort: Bool = true
    private var isStopping = false

    func start(
        preferredPort: UInt16 = PortManager.defaultPort,
        onReady: @escaping (URL, UInt16, Bool) -> Void,
        onError: @escaping (String) -> Void
    ) {
        startAttempt(excluding: [], retriesLeft: 3, preferredPort: preferredPort, onReady: onReady, onError: onError)
    }

    private func startAttempt(
        excluding: Set<UInt16>,
        retriesLeft: Int,
        preferredPort: UInt16,
        onReady: @escaping (URL, UInt16, Bool) -> Void,
        onError: @escaping (String) -> Void
    ) {
        guard let resourcesURL = Bundle.main.resourceURL else {
            onError("找不到应用资源目录（Contents/Resources）。")
            return
        }
        let nodeBin = resourcesURL.appendingPathComponent("node/bin/node")
        let appDir = resourcesURL.appendingPathComponent("app")
        let wrapperScript = appDir.appendingPathComponent("server-wrapper.mjs")

        guard FileManager.default.isExecutableFile(atPath: nodeBin.path) else {
            onError("缺少内置 Node.js 运行时：\(nodeBin.path)")
            return
        }
        guard FileManager.default.fileExists(atPath: wrapperScript.path) else {
            onError("缺少服务入口文件：\(wrapperScript.path)")
            return
        }
        guard let alloc = PortManager.findAvailablePort(preferred: preferredPort, excluding: excluding) else {
            onError("无法找到可用的本地端口，请关闭部分本地服务后重试。")
            return
        }

        let dataDir = Self.ensureDataDir()
        let logFile = dataDir.appendingPathComponent("desktop-server.log")
        FileManager.default.createFile(atPath: logFile.path, contents: nil)
        let logHandle = try? FileHandle(forWritingTo: logFile)
        logHandle?.truncateFile(atOffset: 0)

        let pipe = Pipe()
        let proc = Process()
        proc.executableURL = nodeBin
        proc.arguments = [wrapperScript.path]
        proc.currentDirectoryURL = appDir
        proc.standardInput = pipe
        if let logHandle {
            proc.standardOutput = logHandle
            proc.standardError = logHandle
        }

        var env = ProcessInfo.processInfo.environment
        env["NODE_ENV"] = "production"
        env["HOSTNAME"] = "127.0.0.1"
        env["PORT"] = String(alloc.port)
        env["PARENT_PID"] = String(ProcessInfo.processInfo.processIdentifier)
        env["WORKBENCH_DATA_DIR"] = dataDir.path
        env["PATH"] = Self.enrichedPath(existing: env["PATH"] ?? "", nodeBinDir: nodeBin.deletingLastPathComponent().path)
        proc.environment = env

        do {
            try proc.run()
        } catch {
            onError("启动本地服务失败：\(error.localizedDescription)")
            return
        }

        self.process = proc
        self.keepAlivePipe = pipe
        self.currentPort = alloc.port
        self.usedDefaultPort = alloc.isDefault

        let url = URL(string: "http://127.0.0.1:\(alloc.port)")!
        waitForReady(url: url, process: proc, deadline: Date().addingTimeInterval(30)) { [weak self] ready in
            guard let self, !self.isStopping else { return }
            if ready {
                DispatchQueue.main.async {
                    onReady(url, alloc.port, alloc.isDefault)
                }
            } else if !proc.isRunning, retriesLeft > 0 {
                // Likely a race condition on port bind; retry with next port
                var nextExcluded = excluding
                nextExcluded.insert(alloc.port)
                self.startAttempt(
                    excluding: nextExcluded,
                    retriesLeft: retriesLeft - 1,
                    preferredPort: preferredPort,
                    onReady: onReady,
                    onError: onError
                )
            } else {
                self.stop()
                DispatchQueue.main.async {
                    onError("本地服务在端口 \(alloc.port) 启动超时或异常退出，请检查日志：\(logFile.path)")
                }
            }
        }
    }

    private func waitForReady(url: URL, process: Process, deadline: Date, completion: @escaping (Bool) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async {
            let config = URLSessionConfiguration.ephemeral
            config.timeoutIntervalForRequest = 1.0
            let session = URLSession(configuration: config)

            while !self.isStopping && Date() < deadline {
                if !process.isRunning {
                    completion(false)
                    return
                }
                let sem = DispatchSemaphore(value: 0)
                var ok = false
                let task = session.dataTask(with: url) { _, response, error in
                    if error == nil, response is HTTPURLResponse {
                        ok = true
                    }
                    sem.signal()
                }
                task.resume()
                _ = sem.wait(timeout: .now() + 1.2)
                if ok {
                    completion(true)
                    return
                }
                Thread.sleep(forTimeInterval: 0.25)
            }
            completion(false)
        }
    }

    func stop() {
        isStopping = true
        // Close stdin pipe first to signal wrapper immediately
        try? keepAlivePipe?.fileHandleForWriting.close()
        keepAlivePipe = nil

        guard let proc = process else { return }
        process = nil

        if proc.isRunning {
            let pid = proc.processIdentifier
            proc.terminate() // SIGTERM
            let deadline = Date().addingTimeInterval(2.0)
            while proc.isRunning && Date() < deadline {
                Thread.sleep(forTimeInterval: 0.05)
            }
            if proc.isRunning {
                kill(pid, SIGKILL)
                proc.waitUntilExit()
            }
        }
        currentPort = 0
    }

    private static func ensureDataDir() -> URL {
        let fm = FileManager.default
        let appSupport = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let dir = appSupport.appendingPathComponent("PM Work", isDirectory: true)
        if !fm.fileExists(atPath: dir.path) {
            for legacyName in ["Jam Flow", "PM Workspace"] {
                let legacyDir = appSupport.appendingPathComponent(legacyName, isDirectory: true)
                if fm.fileExists(atPath: legacyDir.path) {
                    try? fm.copyItem(at: legacyDir, to: dir)
                    break
                }
            }
        }
        try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    private static func enrichedPath(existing: String, nodeBinDir: String) -> String {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        var parts: [String] = [
            nodeBinDir,
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "\(home)/.local/bin",
            "\(home)/.volta/bin",
            "\(home)/.fnm/current/bin",
            "\(home)/.npm-global/bin",
        ]
        let nvmRoot = "\(home)/.nvm/versions/node"
        if let versions = try? FileManager.default.contentsOfDirectory(atPath: nvmRoot),
           let latest = versions.sorted().last {
            parts.append("\(nvmRoot)/\(latest)/bin")
        }
        if !existing.isEmpty {
            parts.append(existing)
        }
        return parts.joined(separator: ":")
    }
}
