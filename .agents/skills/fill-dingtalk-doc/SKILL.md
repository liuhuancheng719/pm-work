---
name: fill-dingtalk-doc
description: PM Work 工作台「导入钉钉」专用技能：将本地需求 markdown 原封不动按「文档名+后缀」新建钉钉在线文档（alidocs.dingtalk.com），通过钉钉 MCP 执行全套排版规范（去 H1、原生自动目录、高清原图+展示尺寸+描边、相对路径 src、文内段落链接、通用浏览器能力探测与附件降级）。Use when triggered by PM Work「导入钉钉」or when the user asks to 复制/填写/写入/同步 钉钉文档、md 转钉钉、需求文档放钉钉.
argument-hint: <md-path> <dingtalk-target-url> [title-suffix]
---

# Fill DingTalk Doc (PM Work Edition)

通过 `mcp__dingtalk__*` 工具把本地需求 md 逐字导入为**新的钉钉在线文档（名称加后缀，不覆盖旧文档）**，并执行下列规范。前提：已接入钉钉 MCP 连接器；本目录配套零依赖脚本 [scripts/dingtalk-helper.mjs](scripts/dingtalk-helper.mjs) 处理跨平台图片解析、上传与 JSONML 组装；模板见 [references/jsonml-recipes.md](references/jsonml-recipes.md)。

## 用户规范（必须执行）

1. **逐字复制**：不改任何文字，表格、列表、加粗原样保留。
2. **不写 H1 需求标题**：正文从第一个章节（如"修订说明"）开始（H1 仅用于提取新文档标题）。
3. **不复制 md 手动目录**：改为插入钉钉原生自动目录（toc jsonml，mode=outline），锚点指向文档内标题块，标题改动时自动更新。
4. **图片高清原图**：按 md 中 `![](…)` 或 `<img src="…">` 的相对路径、以 md 所在目录为基准解析本地原图；上传原始文件，禁止压缩/缩放或用截图替代。展示尺寸只用 img 的 width/height 属性（由 `dingtalk-helper.mjs inspect-images` 自动计算）：
   - 竖图（高>宽）目标宽 300；原宽 ≤330 直接用原宽。
   - 横图（宽≥高）目标宽 500；原宽 ≤550 直接用原宽。
   - 不放大、不裁切；height = round(展示宽 × 原高 / 原宽)。
5. **所有图片加描边**：img 属性加 `"outline":{"width":1,"type":"solid","color":"var(--we_line_light_color, rgba(23, 26, 29, 0.08))"},"radius":2,"shadow":""`。
6. **src 用相对路径**：用上传返回的 `resourceUrl`（`/core/api/resources/img/…`）+ `extraData.resourceId`；传完整 https 地址会触发外链转存导致"暂无权限访问"。
7. **本地文件链接 → 纯文本 + 附件挂载（通用探测/降级）**：md 中指向本地文件的相对路径链接（如 `../../outputs/….xlsx`、html/pdf）在钉钉里是死链，不得原样保留。正文改为纯文本（文字与加粗原样保留），并在下方预留承接空段落（**表格单元格内放同一单元格文字下方**）。**不要用 MCP API 写附件卡片、不要预上传附件**（API 写入会渲染为不可点的「插入资料」空占位）。随后按「附件卡片挂载」节探测当前代理是否具备浏览器能力，不可用或未登录时优雅降级输出待手动拖入清单。外部 https 链接原样保留；`#slug` 文内锚点**必须改写**为钉钉段落链接。
8. **新建文档不覆盖（PM Work 策略）**：每次导入均以 `<文档名><后缀>` 新建钉钉文档并写入，**严禁清空或覆盖已有文档**（除非用户显式要求局部修订指定旧文档）。

## 流程

1. **解析本地 MD 与图片**：
   - 读 md，提取 H1（无 H1 则取文件名）作为基础标题；正文去掉 H1 与手动目录段。
   - 运行脚本批量获取所有本地图片信息与展示尺寸（跨 Windows/macOS）：
     `node <skill-dir>/scripts/dingtalk-helper.mjs inspect-images "<md-path>"`
   - 若有 `exists: false` 的图片，先告知用户缺失路径或确认后继续。
2. **生成带后缀标题并新建钉钉文档**：
   - 生成新文档名（默认后缀 `_YYYYMMDD_HHmm`，若传入自定义 `title-suffix` 则使用传入值）：
     `node <skill-dir>/scripts/dingtalk-helper.mjs new-title "<基础标题>" [title-suffix]`
   - 确定目标父目录：若传入的是目录/空间链接或 nodeId，直接作为父目录；若传入的是已有钉钉文档链接，通过 `mcp__dingtalk__*` 查询其所在父目录（或同级目录），在该父目录下调用钉钉 MCP 的新建文档/节点工具（如 `create_document` / `create_node`，以当前接入的工具名为准）创建空白文档，获取新文档 `nodeId` 与 `docUrl`。
3. **逐张上传高清原图**：
   - 调用 `get_doc_attachment_upload_info{nodeId, fileName, fileSize, mimeType}`（参数取自第 1 步脚本输出）→ 得 `resourceId`、`resourceUrl`、`uploadUrl`。
   - 立即用脚本上传（自动按真实 `mimeType` 发送 PUT 并校验 200）：
     `node <skill-dir>/scripts/dingtalk-helper.mjs upload-img "<absPath>" "<uploadUrl>" "<mimeType>"`
   - 无需 commit；`uploadUrl` 有时效，`fileSize` 必须与脚本返回的字节数一致。
4. **自顶向下 `insert_document_block` 写正文**：
   - 新建空文档的首条空段落可能是占位块（作 `referenceBlockId` 会报 notFound），**首批插入不带 `referenceBlockId`（顺序追加），之后用返回 `newBlockIds` 末位链式 `where=after`**。
   - 文本/表格/列表用 `format=markdown` 分块插入；本地附件链接位置改为纯文本并插入一个承接空段落，记下 `{ fileName, absPath, blockUuid, location }`。
   - 图片块用脚本生成合法 JSONML 后以 `format=jsonml` 插入：
     `node <skill-dir>/scripts/dingtalk-helper.mjs build-img "<resourceUrl>" "<resourceId>" <width> <height>`
5. **插入原生自动目录（TOC）**：
   - `get_document_content` `format=jsonml` `scope=outline` → 按序得 h2/h3 的 uuid；用 `node <skill-dir>/scripts/dingtalk-helper.mjs uuid <数量>` 生成唯一 uuid。
   - 按 `references/jsonml-recipes.md` 构建 toc 节点（level 0=H2、level 1=H3 嵌套在 children，anchorId=对应标题 uuid），插入到首个章节标题前（`where=before`）。
6. **改写文内锚点链接（如 md 有 `#slug`）**：
   - `get_document_content` `format=jsonml` 全文 → 取所有 heading 块 uuid → 按 slug 映射章节号 → 把 `href` 以 `#` 开头的 a 节点改为段落链接并逐块 `update_document_block`。
7. **附件卡片挂载（仅当存在本地文件链接时）**：执行下节「附件卡片挂载（通用探测 + 优雅降级）」。
8. **最终验证与交付**：
   - `scope=tags tags=img` 核对全部图片的 outline/radius/尺寸/src；`scope=section` 读 toc 块；抽查正文逐字一致；代码块外无 `"href":"#` 残留。
   - 输出新文档标题、链接、导入统计，以及（若触发降级）待手动拖入附件清单。

## 文内锚点链接（`#slug` → 段落链接）

钉钉文内跳转唯一有效格式：
`https://alidocs.dingtalk.com/i/nodes/<docId>?utm_scene=team_space&anchorId=uu_<目标标题块uuid>`

- `<docId>` = 新文档 URL `nodes/` 后那段；`anchorId` = `uu_` + 目标标题块 uuid；slug 数字前缀映射章节号（`#323-…` → 3.2.3，`#31-…` → 3.1）。
- 保留 a 的 uuid、文字与外层结构，只换 href；顶层 p 与**表格单元格内 p** 均可直接用该 p 的 uuid 作 `blockId` 更新（无需整表替换）。

## 附件卡片挂载（通用能力探测 + 优雅降级）

因为钉钉 MCP API 无法创建有效 hetu 附件实例，仅浏览器内派发标准 DOM `drop` 事件可行。本技能**不绑定特定代理的私有浏览器接口**，按以下逻辑执行：

1. **能力探测**：检查当前运行代理是否具备可用的浏览器自动化工具（如 Playwright MCP、Chrome DevTools MCP、宿主内置浏览器等）且可访问已登录态的钉钉页面。
   - **若无浏览器工具、未登录钉钉或打开失败**：立即**优雅降级**，不报错中断导入流程。在最终回复中输出「待手动拖入附件清单」表格（列：文件名 | 本地路径 | 目标文档位置与已预留空位说明）。
2. **通用 DOM `drop` 挂载流程（当浏览器工具可用时）**：
   - 打开新文档页面，执行页面 JS 读取 `iframe#wiki-doc-iframe` 的 `src`，直接导航到该编辑器 URL（避开跨域 iframe 限制）。
   - 若页面处于隐藏/虚拟渲染状态导致 `[data-block-uuid]` 未挂载：先激活/重载页面恢复真实视口尺寸，再对滚动容器（`scrollHeight > clientHeight` 且 `overflowY=auto`）设置 `scrollTop` 并派发 `new Event("scroll", { bubbles: true })`，等待目标块 `[data-block-uuid="<承接空段uuid>"]` 出现在 DOM 中（或用 `Meta+f` 查找对应文字定位）。
   - 读取本地原文件转 base64，在页面 JS 中转为 `Uint8Array` → `new File([arr], fileName, { type: mime })` → `DataTransfer.items.add(file)`，对目标块元素中心坐标依次派发 `dragenter`、`dragover`、`drop`（`DragEvent`, `bubbles: true`, `cancelable: true`）。
   - 等待 2–5s，确认 `.wd3-file-card` 渲染出文件名与大小且无「插入资料」占位（若可点击，可派发 click 验证 `iframe[title=preview]` 预览浮层弹出后按 Escape 关闭）。
   - 任何单条挂载失败时，将该条归入降级清单继续处理其余附件，确保主导入流程成功收尾。

## 局部修订已有文档（仅用户显式要求时）

先 `get_document_content` `scope=section` `startBlockId=<块id>` 读完整块 jsonml，改属性后整块写回 `update_document_block`（禁止只写裸 img）。标题改号保留原 uuid（TOC 锚点不失效，仅同步更新 TOC 块文字）；章节换位则删旧块后在新位置重新插入并同步 TOC。

## 钉钉文档高频踩坑（实测留存）

- `delete_document_block` 参数名是 **blockId**（逗号分隔 ≤50 个），不是 `blockIds`；批量删 50 个可能静默漏删，需 `list_document_blocks` 复查补删。
- 裸 `["toc",{}]` 会被拒，必须发完整结构（含 styles/content/uuid）。
- markdown 中 `**加粗**` 紧跟数字、闭合 `**` 直接接正文无空格，或同一条目多处 `**加粗**` 夹正文会被解析错乱/合并 → 读回该块 jsonml 拆 leaf 用 `"bold":true` 重写；粗体内含行内代码时把 `inlineCode` 移出粗体范围。
- 读回的 `["fragment",{source},…]` 外层仅供消费，写回时剥掉；uuid 格式 `"mwk"+16位小写字母数字`，更新时保留原 uuid。
- 附件卡片不可跨文档复用（`resourceId` 绑定原文档）；`card` 节点不带 `referenceBlockId` 追加会报 `systemError`，须用前一块 `where=after`。
- 嵌套有序列表（bullet 下的 `1. 2. 3.`）会被存成 `lowerLetter` 且跨组续号 → 逐块更新 `listStyle.format="decimal"` 并为新起号组换新 `listId`。
- 有序列表中间夹表格会断号 → 更新后续项及子 bullet 的 `list.listId` 与前一组一致；同一 chunk 列表项中间 `where=after` 插图不会断号。
- **图文表（HTML `<table>` 放图 + 规则列表）**：`insert_document_block` 不接受 `table` jsonml，但 `update_document_block` 接受整表重写 → 先用 markdown 插等行数骨架表拿 `table blockId`，再一次 `update_document_block` 写完整 table jsonml（保留 table uuid，`colsWidth` 可设 `[35,65]`）。
- **表格单元格内跨行有序编号会各自变成 1**：去掉该类 p 的 `list`，改为普通段落 + 字面编号前缀（`1. ` + 加粗 leaf）；单单元格内连续 1..N 可保留原生 list。
