# PM Workflow Workbench 使用说明

面向产品经理的本地需求工作台：需求澄清 → 业务流程图 → 交互原型 → 规范 PRD 生成与 AI 多轮审查。

---

## 1. 运行前准备

1. **Node.js**：**无需提前安装**。双击启动脚本时会自动检测，若本机未安装或版本过低，会自动下载免安装版 Node.js 22 LTS 到当前目录的 `.node-runtime/`（无需管理员权限，也不影响系统环境）。
2. **至少 1 个本机已登录的 AI 代理 CLI**（支持以下任意一种）：
   - Codex（`npm install -g @openai/codex` → `codex login`）
   - Antigravity CLI（`agy`）
   - Qoder CLI 中国版 / 国际版（`qoderclicn` / `qodercli`）
   - CodeBuddy / WorkBuddy CLI（`codebuddy`）
3. **Chrome 或 Edge 浏览器（推荐）**：用于流程图 PNG 渲染和交互原型自动截屏。

---

## 2. 一键启动

解压后，直接双击对应系统的启动脚本即可：

* **Mac（仅兼容 Apple Silicon / M 系列芯片）**：双击 **`一键启动-Mac.command`**
  - 如首次双击提示“无法验证开发者”或“没有权限”，请右键脚本点击「打开」，或在终端进入该目录执行一次：
    ```bash
    chmod +x 一键启动-Mac.command
    xattr -dr com.apple.quarantine .
    ```
* **Windows**：双击 **`一键启动-Windows.bat`**

首次启动会自动执行依赖安装（`npm install`）与本地构建（`npm run build`），完成后自动打开浏览器；后续双击将直接秒开。保持终端窗口开启即可持续使用，关闭窗口或按 `Ctrl + C` 停止服务。

> 也可以在终端手动运行：`npm install && npm run build && npm run start`（或开发模式 `npm run dev`）。

---

## 3. 首次配置

1. 打开页面后，点击右上角 **「设置」→「AI 代理」**，选择你电脑上已安装并登录的 CLI 代理（可点「测试」确认连通）。
2. **可选**：
   - 在 **「设置 → 代码助手」** 填写自己的 `Space-Id` 与 `API-Key` 连接内网代码知识库；
   - 在 **「设置 → 知识库」** 选择本机历史文档目录与 PRD 沉淀目录。

---

## 4. 数据与隐私说明

* 所有个人配置、历史 PRD、需求池与日志均保存在当前目录的 `.workbench-data/` 下（不会上传外部）。
* 如需再转发给其他同事，请**不要**打包 `.workbench-data/`、`node_modules/`、`.next/`，但**务必保留** `.agents/`（内置 PRD 编写规范）。
