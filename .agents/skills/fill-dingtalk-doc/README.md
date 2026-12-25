# fill-dingtalk-doc（PM Work 工作台改造版）

供 **PM Work 工作台「导入钉钉」**功能使用的通用多代理版本：将本地需求 Markdown **逐字**导入钉钉在线文档，默认按**「文档名称 + 后缀」新建文档**（不覆盖旧文档），通过零依赖 Node.js 脚本处理跨平台图片解析与上传，并支持多代理环境下的附件挂载能力探测与优雅降级。

## 目录结构

```text
pmwork/
├── SKILL.md                      # 主规范与执行流程
├── README.md                     # 本说明
├── references/
│   └── jsonml-recipes.md         # 钉钉 JSONML 模板
└── scripts/
    └── dingtalk-helper.mjs       # 零依赖 Node.js 辅助脚本（Node 16+，跨 Windows/macOS）
```

## 前置条件

1. **钉钉 MCP 连接器**：工作台已接通 `mcp__dingtalk__*`（支持新建文档、块读写与附件上传信息获取）。
2. **Node.js 16+**：运行 `scripts/dingtalk-helper.mjs`，无需 `npm install`。
3. **浏览器自动化（可选）**：仅当 Markdown 中包含本地文件附件链接（如 `.xlsx` / `.pdf` / `.html`）且希望自动挂载为卡片时需要；未配备或未登录时自动降级为输出待手动拖入清单。

## PM Work「导入钉钉」调用示例

工作台点击「导入钉钉」按钮时，建议把参数直接拼入提示词：

```text
请使用 fill-dingtalk-doc 技能将本地需求文档导入钉钉：
- md 路径：/绝对路径/需求文档.md
- 钉钉目标位置（目录或同级参考文档链接）：https://alidocs.dingtalk.com/i/nodes/xxxx
- 文档标题后缀（可选，不传默认 _YYYYMMDD_HHmm）：_导入
```

## 辅助脚本命令速查

```bash
# 1. 扫描 md 中所有本地图片，输出字节数、MIME、原图宽高及按规范算好的展示宽高
node scripts/dingtalk-helper.mjs inspect-images "/path/to/doc.md"

# 2. 生成带后缀的新文档标题（不传第 2 参数则默认 _YYYYMMDD_HHmm）
node scripts/dingtalk-helper.mjs new-title "桌访优化需求"

# 3. 按真实 MIME 上传图片并校验 HTTP 200
node scripts/dingtalk-helper.mjs upload-img "/path/to/img.png" "<uploadUrl>" "image/png"

# 4. 生成唯一 mwk UUID（可传数量）
node scripts/dingtalk-helper.mjs uuid 5

# 5. 生成带规范描边的图片块 JSONML
node scripts/dingtalk-helper.mjs build-img "/core/api/resources/img/xxx" "<resourceId>" 500 281
```
