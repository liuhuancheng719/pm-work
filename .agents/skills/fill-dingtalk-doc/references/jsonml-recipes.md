# JSONML 模板（钉钉文档）

以下结构均经真实文档验证。占位符 `<…>` 替换为实际值；uuid 用 "mwk"+16 位小写字母数字（可用 `node scripts/dingtalk-helper.mjs uuid` 生成，全文唯一）。

## 图片块（p 包裹 img）

insert/update 时整块提交。推荐直接调用 `node scripts/dingtalk-helper.mjs build-img "<resourceUrl>" "<resourceId>" <width> <height>` 生成。width/height 为展示尺寸（按 SKILL.md 规则计算）；src 用上传返回的 resourceUrl；outline/radius/shadow 为描边，必加。

```json
["p",{"uuid":"<p-id>"},
  ["span",{"data-type":"text"},["span",{"data-type":"leaf"},""]],
  ["img",{
    "uuid":"<img-id>",
    "src":"/core/api/resources/img/<hash>",
    "width":500,"height":281,
    "extraData":{"resourceId":"<resourceId>"},
    "outline":{"width":1,"type":"solid","color":"var(--we_line_light_color, rgba(23, 26, 29, 0.08))"},
    "radius":2,"shadow":""
  },["span",{"data-type":"text"},["span",{"data-type":"leaf"},""]]],
  ["span",{"data-type":"text"},["span",{"data-type":"leaf"},""]]
]
```

## 原生自动目录（toc）

mode=outline 时标题改动自动同步。styles 照抄钉钉现有文档；maxLevel 与层级数一致（H2+H3 → 2）。content 按文档顺序：level 0=H2，其 H3 子标题放入该条目 children（level 1）；无子标题的条目 children 为 []。每条 anchorId 必须是**同一文档内**标题块的 uuid（scope=outline 读取）。

```json
["toc",{
  "mode":"outline","title":"目录",
  "styles":{
    "title":{"font":"DingTalk JinBuTi","color":"rgb(23, 24, 28)","numbering":false,"css":{"fontWeight":"normal"}},
    "item":{"symbol":"disc","css":{}},
    "global":{"maxLevel":2,"bgColor":"rgba(166, 166, 166, 0.1)","css":{}}
  },
  "content":[
    {"uuid":"<id>","anchorId":"<h2-uuid>","contents":[{"type":"text","data":"1. 章节名"}],"text":"1. 章节名","level":0,"children":[]},
    {"uuid":"<id>","anchorId":"<h2-uuid>","contents":[{"type":"text","data":"2. 章节名"}],"text":"2. 章节名","level":0,"children":[
      {"uuid":"<id>","anchorId":"<h3-uuid>","contents":[{"type":"text","data":"2.1 子章节"}],"text":"2.1 子章节","level":1,"children":[]}
    ]}
  ],
  "uuid":"<toc-id>"
},["span",{"data-type":"text"},["span",{"data-type":"leaf"},""]]]
```

## 附件卡片（card hetu，只读对照；挂载走通用浏览器 drop 或降级）

**结论**：hetu 插件实例数据只在编辑器自身上传链路中创建；MCP 上传（`get_doc_attachment_upload_info`+PUT）只创建文件资源。API 写入的卡片无论 `metadata.id` 填 resourceId 还是独立 UUID，都渲染为「插入资料」空占位、不可点。故**不要用 API 创建附件卡片**。可行自动挂载路径 = 通过当前代理可用的浏览器工具在编辑器页面内派发标准 DOM `drop` 事件（流程见 SKILL.md「附件卡片挂载」）；浏览器不可用或未登录时优雅降级为输出待手动拖入清单。

正常卡片结构（UI 创建，读回对照用）：`metadata.id` 与 `resourceId` 是**两个不同 UUID**（插件实例 ID vs 文件资源 ID）；name 为上传时真实文件名，size 为实际字节，viewType wideCard；在表格内时 card 节点直接位于 tc 下、文字 p 之后。

```json
["card",{"cardType":"hetu","metadata":{"id":"<实例UUID，≠resourceId>","type":"application/x-alidocs-plugin-attachment"},"uuid":"<块id>","name":"<真实文件名>","type":"<mime>","size":<字节数>,"resourceId":"<文件资源UUID>","viewType":"wideCard"},["span",{"data-type":"text"},["span",{"data-type":"leaf"},""]]]
```

## 文内锚点链接（a 节点，段落链接格式）

钉钉不识别 md 的 `#slug` 锚点。文内跳转 href 必须是 `https://alidocs.dingtalk.com/i/nodes/<docId>?utm_scene=team_space&anchorId=uu_<目标标题块uuid>`。改 href 时保留原 a uuid 与内部 span 文字：

```json
["a",{"href":"https://alidocs.dingtalk.com/i/nodes/<docId>?utm_scene=team_space&anchorId=uu_<目标标题块uuid>","uuid":"<a-uuid>"},["span",{"data-type":"text"},["span",{"data-type":"leaf"},"第 3.2.3 节"]]]
```

## 加粗 leaf（markdown 解析错乱时的替代）

`**文字**` 紧跟数字、或闭合 `**` 后直接接正文（无空格，如 `使用**桌访原因（评价）**执行`）等场景 markdown 会解析错，`**` 变成字面文本。插入后读回 markdown，出现 `\*\*` 转义即说明该段加粗失败；用 jsonml 段落修复（update_document_block，uuid 沿用原 blockId）：

```json
["p",{"uuid":""},["span",{"data-type":"text"},["span",{"data-type":"leaf","bold":true},"加粗文字"],["span",{"data-type":"leaf"},"后续普通文字"]]]
```
