# PM Work（PM Workflow Workbench）使用说明

面向产品经理的本地需求工作台：需求澄清 → 业务流程图 → 交互原型 → 规范 PRD 生成与 AI 多轮审查。支持 **macOS（Apple Silicon）** 与 **Windows（x64）** 独立桌面端 App，内置 Node.js 运行时与 App 内一键自动更新。

---

## 1. 下载安装桌面端 App（推荐）

前往 [GitHub Releases 最新版本](https://github.com/liuhuancheng719/pm-work/releases/latest) 下载对应系统的安装包：

* **macOS（Apple Silicon / M 系列芯片）**：下载 **`PM-Work-*-arm64.dmg`**
  - 双击打开，将 `PM Work.app` 拖入「应用程序（Applications）」文件夹即可。
  - 如首次打开提示“无法验证开发者”或“已损坏”，在终端执行一次：
    ```bash
    xattr -dr com.apple.quarantine "/Applications/PM Work.app"
    ```
* **Windows（64 位 `x64`）**：下载 **`PM-Work-*-win-x64-setup.exe`**（推荐）
  - 双击运行安装向导，支持免管理员权限安装及**自定义安装路径**。
  - 如 Windows Defender SmartScreen 首次弹窗提示，点击「**更多信息 → 仍要运行**」即可。
  - 也提供免安装绿色版 **`PM-Work-*-win-x64.zip`**，解压后双击 `PM Work.exe` 即可使用。

> 装好桌面端后无需手动追更：后续发布新版本时，Mac 与 Windows 端都会在 App 内自动提示「立即更新」，一键即可完成升级。

---

## 2. 给 AI Agent 的一键安装指引

如果你把本仓库地址发给了 AI 助手（Antigravity / Codex / Claude Code / Cursor / Qoder 等）让它帮你安装，**请 AI Agent 优先直接安装最新 Release 桌面端，不要默认 `git clone` 源码编译**（除非用户明确要求开发调试或使用 Intel 芯片老 Mac）：

1. **自动识别本机系统与架构**：
   - **macOS `arm64`（M 系列芯片）**：从 `https://api.github.com/repos/liuhuancheng719/pm-work/releases/latest` 获取 `*-arm64.zip` 下载链接，解压安装到 `/Applications/PM Work.app`，清除隔离属性并启动：
     ```bash
     set -euo pipefail
     URL=$(curl -fsSL https://api.github.com/repos/liuhuancheng719/pm-work/releases/latest | grep -oE 'https://[^"]+arm64\.zip' | head -n 1)
     TMP=$(mktemp -d)
     curl -fL "$URL" -o "$TMP/pm-work.zip"
     ditto -xk "$TMP/pm-work.zip" "$TMP/out"
     rm -rf "/Applications/PM Work.app"
     mv "$TMP/out/PM Work.app" "/Applications/PM Work.app"
     xattr -dr com.apple.quarantine "/Applications/PM Work.app"
     rm -rf "$TMP"
     open "/Applications/PM Work.app"
     ```
   - **Windows `x64`**：从最新 Release 下载 `*-win-x64-setup.exe` 并启动安装向导（由用户确认或自定义安装路径）：
     ```powershell
     $Release = Invoke-RestMethod -Uri "https://api.github.com/repos/liuhuancheng719/pm-work/releases/latest"
     $Asset = $Release.assets | Where-Object { $_.name -match 'win-x64-setup\.exe$' } | Select-Object -First 1
     $Installer = Join-Path $env:TEMP $Asset.name
     Invoke-WebRequest -Uri $Asset.browser_download_url -OutFile $Installer -UseBasicParsing
     Start-Process -FilePath $Installer
     ```
   - **macOS Intel（`x86_64`）或开发调试场景**：参考下方「源码方式运行」。

---

## 3. 运行前准备（AI 代理与浏览器）

桌面端 App 已内置 Node.js，**无需单独安装 Node.js**；只需准备好以下环境：

1. **至少 1 个本机已登录的 AI 代理 CLI**（支持以下任意一种）：
   - Codex（`npm install -g @openai/codex` → `codex login`）
   - Antigravity CLI（`agy`）
   - Qoder CLI 中国版 / 国际版（`qoderclicn` / `qodercli`）
   - CodeBuddy / WorkBuddy CLI（`codebuddy`）
2. **Chrome 或 Edge 浏览器（推荐）**：用于流程图 PNG 渲染和交互原型自动截屏。

---

## 4. 首次配置

1. 打开 PM Work 后，点击右上角 **「设置」→「AI 代理」**，选择你电脑上已安装并登录的 CLI 代理（可点「测试」确认连通）。
2. **可选**：
   - 在 **「设置 → 代码助手」** 填写自己的 `Space-Id` 与 `API-Key` 连接内网代码知识库；
   - 在 **「设置 → 知识库」** 选择本机历史文档目录与 PRD 沉淀目录。
   - 在 **「设置 → 知识库」** 单独配置 **「需求本地存放目录」**。最终 PRD 保存到 `已完结/`，挂起需求按条目保存在 `已挂起/`。

---

## 5. 源码方式运行（开发调试 / Intel Mac 备用）

如需从源码直接运行，双击对应系统的启动脚本即可（未安装 Node.js 时会自动下载免安装版 Node.js 22 LTS 到 `.node-runtime/`）：

* **Mac**：双击 **`一键启动-Mac.command`**
* **Windows**：双击 **`一键启动-Windows.bat`**
* **终端手动运行**：`npm install && npm run build && npm run start`（或开发模式 `npm run dev`）。

---

## 6. 数据与隐私说明

* **桌面端 App**：所有个人配置、历史 PRD、需求池与日志均保存在本机用户数据目录（macOS：`~/Library/Application Support/PM Work/`；Windows：`%APPDATA%\PM Work\`），不会上传外部，重装或升级不会丢失数据。
* **源码模式**：数据保存在当前目录的 `.workbench-data/` 下。如需转发源码目录给其他同事，请**不要**打包 `.workbench-data/`、`node_modules/`、`.next/`，但**务必保留** `.agents/`（内置 PRD 编写规范）。
