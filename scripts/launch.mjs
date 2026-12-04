#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const HOST = "127.0.0.1";
const START_PORT = 3000;
const IS_WIN = process.platform === "win32";

function checkNodeVersion() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 18 || (major === 18 && minor < 18)) {
    throw new Error(
      `当前 Node.js 版本为 v${process.versions.node}，需要 v18.18 或更高版本（推荐 Node.js 20/22 LTS）。`
    );
  }
}

function runCommand(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: ROOT_DIR,
      stdio: "inherit",
      shell: IS_WIN,
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`命令执行失败（退出码 ${code}）：${cmd} ${args.join(" ")}`));
    });
  });
}

function getLatestMtimeMs(targetPath) {
  let latest = 0;
  if (!fs.existsSync(targetPath)) return 0;
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) return stat.mtimeMs;
  if (!stat.isDirectory()) return 0;

  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const mtime = getLatestMtimeMs(path.join(targetPath, entry.name));
    if (mtime > latest) latest = mtime;
  }
  return latest;
}

function needsInstall() {
  const nodeModulesDir = path.join(ROOT_DIR, "node_modules");
  const nextBin = path.join(nodeModulesDir, "next", "dist", "bin", "next");
  if (!fs.existsSync(nextBin)) return true;

  const pkgLock = path.join(ROOT_DIR, "package-lock.json");
  const installedLock = path.join(nodeModulesDir, ".package-lock.json");
  if (fs.existsSync(pkgLock) && fs.existsSync(installedLock)) {
    return fs.statSync(pkgLock).mtimeMs > fs.statSync(installedLock).mtimeMs;
  }
  return false;
}

function needsBuild() {
  const buildIdFile = path.join(ROOT_DIR, ".next", "BUILD_ID");
  if (!fs.existsSync(buildIdFile)) return true;
  const buildTime = fs.statSync(buildIdFile).mtimeMs;
  const watchTargets = [
    path.join(ROOT_DIR, "src"),
    path.join(ROOT_DIR, "package.json"),
    path.join(ROOT_DIR, "next.config.ts"),
    path.join(ROOT_DIR, "postcss.config.mjs"),
    path.join(ROOT_DIR, "tsconfig.json"),
  ];
  return watchTargets.some((target) => getLatestMtimeMs(target) > buildTime);
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, HOST);
  });
}

async function findAvailablePort(startPort = START_PORT) {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortFree(port)) return port;
  }
  throw new Error(`端口 ${startPort}~${startPort + 19} 均被占用，请关闭占用程序后重试。`);
}

function openBrowser(url) {
  if (process.platform === "darwin") {
    spawn("open", [url], { stdio: "ignore", detached: true }).unref();
  } else if (IS_WIN) {
    spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true }).unref();
  } else {
    spawn("xdg-open", [url], { stdio: "ignore", detached: true }).unref();
  }
}

function waitForServer(url, child, timeoutMs = 45_000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    let settled = false;

    const onExit = (code) => {
      if (settled) return;
      settled = true;
      reject(new Error(`服务启动提前退出（退出码 ${code ?? "未知"}）`));
    };
    child.once("exit", onExit);

    const poll = () => {
      if (settled) return;
      if (Date.now() > deadline) {
        settled = true;
        child.off("exit", onExit);
        reject(new Error("等待服务就绪超时，请查看上方日志"));
        return;
      }
      const req = http.get(url, (res) => {
        res.resume();
        if (!settled) {
          settled = true;
          child.off("exit", onExit);
          resolve();
        }
      });
      req.on("error", () => setTimeout(poll, 400));
      req.setTimeout(1500, () => {
        req.destroy();
        setTimeout(poll, 400);
      });
    };

    poll();
  });
}

async function main() {
  checkNodeVersion();

  if (needsInstall()) {
    console.log("\n[1/3] 首次启动或依赖有更新，正在安装依赖（npm install）...\n");
    await runCommand("npm", ["install"]);
  } else {
    console.log("[1/3] 依赖已就绪，跳过安装。");
  }

  if (needsBuild()) {
    console.log("\n[2/3] 正在构建本地应用（npm run build）...\n");
    await runCommand("npm", ["run", "build"]);
  } else {
    console.log("[2/3] 应用已构建，跳过编译。");
  }

  const port = await findAvailablePort(START_PORT);
  const url = `http://${HOST}:${port}`;
  console.log(`\n[3/3] 正在启动工作台：${url}`);
  console.log("      提示：保持本窗口开启即可使用，按 Ctrl+C 可停止服务。\n");

  const nextBin = path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next");
  const server = spawn(process.execPath, [nextBin, "start", "-H", HOST, "-p", String(port)], {
    cwd: ROOT_DIR,
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "production" },
  });

  const shutdown = () => {
    if (!server.killed) server.kill("SIGINT");
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  try {
    await waitForServer(url, server);
    console.log(`\n✓ 工作台已就绪，正在打开浏览器：${url}\n`);
    openBrowser(url);
  } catch (err) {
    shutdown();
    throw err;
  }

  await new Promise((resolve) => server.once("close", resolve));
}

main().catch((err) => {
  console.error(`\n[启动失败] ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
