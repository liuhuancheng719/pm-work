import {
  extractToolResultText,
  openMcpSession,
  parseMcpConfigJson,
  type McpToolInfo,
  type ParsedMcpConfig,
} from "@/lib/mcp-client";
import {
  buildImgBlockJsonml,
  buildSuffixedDocTitle,
  buildTocBlockJsonml,
  collectRewrittenAnchorBlocks,
  decodeImageInput,
  extractOutlineHeadings,
  extractTitleAndCleanMarkdown,
  putBufferToUploadUrl,
  rewriteLocalAttachmentLinks,
  splitMarkdownWithImageTokens,
  type DingtalkImportImageInput,
  type DingtalkPendingAttachment,
} from "@/lib/dingtalk-skill";
import type { DingtalkMcpConfig } from "@/types/workbench";

const TITLE_PARAM_CANDIDATES = [
  "name",
  "title",
  "docName",
  "doc_name",
  "documentName",
  "document_name",
  "fileName",
  "file_name",
  "subject",
];

const CONTENT_PARAM_CANDIDATES = [
  "markdown",
  "markdownContent",
  "markdown_content",
  "mdContent",
  "md_content",
  "content",
  "body",
  "text",
  "data",
];

const PARENT_PARAM_CANDIDATES = [
  "parentId",
  "parent_id",
  "parentNodeId",
  "parent_node_id",
  "parentDentryUuid",
  "parent_dentry_uuid",
  "folderId",
  "folder_id",
  "workspaceId",
  "workspace_id",
  "spaceId",
  "space_id",
  "nodeId",
  "node_id",
  "targetId",
  "target_id",
];

const FORMAT_PARAM_CANDIDATES = ["format", "contentType", "content_type", "docType", "doc_type"];

/**
 * Supports either pasting a bare Streamable HTTP URL (https://mcp-gw.dingtalk.com/...)
 * or a standard MCP JSON config block.
 */
export function parseDingtalkMcpInput(raw: string): ParsedMcpConfig {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("请粘贴钉钉 MCP 地址（URL）或 JSON 配置");
  }
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return {
      suggestedName: "钉钉文档",
      transport: "http",
      url: trimmed,
    };
  }
  const parsed = parseMcpConfigJson(trimmed);
  return {
    ...parsed,
    suggestedName: parsed.suggestedName || "钉钉文档",
  };
}

function scoreImportTool(tool: McpToolInfo): number {
  const name = tool.name.toLowerCase();
  const desc = (tool.description || "").toLowerCase();
  const props = Object.keys(tool.inputSchema?.properties ?? {}).map((k) => k.toLowerCase());

  let score = 0;
  if (/create|import|write|add|new|upload|publish|save/.test(name)) score += 40;
  if (/doc|document|markdown|md|note|page|file/.test(name)) score += 30;
  if (/markdown|md/.test(name) || /markdown/.test(desc)) score += 20;
  if (/创建|导入|新建|写入/.test(desc)) score += 25;
  if (/文档/.test(desc)) score += 15;
  if (props.some((p) => CONTENT_PARAM_CANDIDATES.some((c) => c.toLowerCase() === p))) score += 25;
  if (props.some((p) => TITLE_PARAM_CANDIDATES.some((c) => c.toLowerCase() === p))) score += 15;
  if (/delete|remove|list|search|query|get|read|parse|fetch/.test(name)) score -= 30;
  return score;
}

export function pickRecommendedImportTool(tools: McpToolInfo[]): string {
  if (!tools.length) return "";
  const sorted = [...tools].sort((a, b) => scoreImportTool(b) - scoreImportTool(a));
  return sorted[0]?.name || "";
}

export async function verifyDingtalkMcpConnection(parsed: ParsedMcpConfig): Promise<{
  toolNames: string[];
  toolCount: number;
  recommendedToolName: string;
}> {
  const session = await openMcpSession(parsed);
  try {
    const tools = await session.listTools();
    const toolNames = tools
      .map((t) => (typeof t?.name === "string" ? t.name.trim() : ""))
      .filter(Boolean);
    return {
      toolNames,
      toolCount: toolNames.length,
      recommendedToolName: pickRecommendedImportTool(tools),
    };
  } finally {
    session.close();
  }
}

function findMatchingProp(
  props: Record<string, { type?: string; description?: string }>,
  candidates: string[]
): string | null {
  const keys = Object.keys(props);
  for (const candidate of candidates) {
    if (candidate in props) return candidate;
    const lower = candidate.toLowerCase();
    const hit = keys.find((k) => k.toLowerCase() === lower);
    if (hit) return hit;
  }
  return null;
}

function buildToolArguments(
  tool: McpToolInfo,
  input: { title: string; markdown: string; parentId?: string }
): Record<string, unknown> {
  const props = tool.inputSchema?.properties ?? {};
  const propKeys = Object.keys(props);
  const args: Record<string, unknown> = {};

  const titleKey = findMatchingProp(props, TITLE_PARAM_CANDIDATES);
  const contentKey = findMatchingProp(props, CONTENT_PARAM_CANDIDATES);
  const parentKey = findMatchingProp(props, PARENT_PARAM_CANDIDATES);
  const formatKey = findMatchingProp(props, FORMAT_PARAM_CANDIDATES);

  if (titleKey) args[titleKey] = input.title;
  if (contentKey) args[contentKey] = input.markdown;
  if (parentKey && input.parentId?.trim()) args[parentKey] = input.parentId.trim();
  if (formatKey && !(formatKey in args)) {
    const desc = (props[formatKey]?.description || "").toLowerCase();
    if (!desc || desc.includes("markdown") || desc.includes("md")) {
      args[formatKey] = "markdown";
    }
  }

  // Fallback when schema has no standard property names
  if (!contentKey) {
    const requiredStrings = (tool.inputSchema?.required ?? []).filter(
      (k) => !(k in args) && (!props[k]?.type || props[k]?.type === "string")
    );
    if (requiredStrings.length === 1) {
      args[requiredStrings[0]] = input.markdown;
    } else if (propKeys.length === 0) {
      args.title = input.title;
      args.name = input.title;
      args.markdown = input.markdown;
      args.content = input.markdown;
    }
  }
  if (!titleKey && propKeys.length > 0) {
    const remainingReq = (tool.inputSchema?.required ?? []).filter(
      (k) => !(k in args) && (!props[k]?.type || props[k]?.type === "string")
    );
    if (remainingReq.length === 1) {
      args[remainingReq[0]] = input.title;
    }
  }

  return args;
}

function extractUrlFromUnknown(value: unknown): string {
  if (typeof value === "string") {
    const dingMatch = value.match(/https?:\/\/(?:alidocs|docs)\.dingtalk\.com\/[^\s"'<>)\]}]+/i);
    if (dingMatch) return dingMatch[0];
    const anyUrl = value.match(/https?:\/\/[^\s"'<>)\]}]+/i);
    return anyUrl ? anyUrl[0] : "";
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = extractUrlFromUnknown(item);
      if (found) return found;
    }
    return "";
  }
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    for (const key of ["url", "docUrl", "doc_url", "documentUrl", "document_url", "dentryUrl", "link", "href"]) {
      if (typeof rec[key] === "string" && /^https?:\/\//i.test(rec[key] as string)) {
        return (rec[key] as string).trim();
      }
    }
    for (const v of Object.values(rec)) {
      const found = extractUrlFromUnknown(v);
      if (found) return found;
    }
  }
  return "";
}

function extractNodeIdFromUnknown(value: unknown): string {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const rec = value as Record<string, unknown>;
    for (const key of ["dentryUuid", "nodeId", "node_id", "docId", "doc_id", "documentId"]) {
      if (typeof rec[key] === "string" && (rec[key] as string).trim()) {
        return (rec[key] as string).trim();
      }
    }
    for (const v of Object.values(rec)) {
      const found = extractNodeIdFromUnknown(v);
      if (found) return found;
    }
  }
  return "";
}

const DINGTALK_MAX_CHUNK_CHARS = 9_000;

function splitMarkdownChunks(markdown: string, maxChars = DINGTALK_MAX_CHUNK_CHARS): string[] {
  if (markdown.length <= maxChars) return [markdown];
  const chunks: string[] = [];
  let remaining = markdown;
  while (remaining.length > maxChars) {
    const window = remaining.slice(0, maxChars);
    let cut = window.lastIndexOf("\n\n");
    if (cut < maxChars * 0.4) cut = window.lastIndexOf("\n");
    if (cut < maxChars * 0.2) cut = maxChars;
    chunks.push(remaining.slice(0, cut).trimEnd());
    remaining = remaining.slice(cut).replace(/^\n+/, "");
  }
  if (remaining) chunks.push(remaining);
  return chunks.filter(Boolean);
}

export interface DingtalkImportResult {
  toolName: string;
  title: string;
  url: string;
  message: string;
  uploadedImages: number;
  tocInserted: boolean;
  anchorsRewritten: number;
  pendingAttachments: DingtalkPendingAttachment[];
  warnings: string[];
}

function parseJsonMaybe(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function extractStringField(value: unknown, keys: string[]): string {
  if (!value || typeof value !== "object") return "";
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = extractStringField(item, keys);
      if (hit) return hit;
    }
    return "";
  }
  const rec = value as Record<string, unknown>;
  for (const key of keys) {
    if (typeof rec[key] === "string" && (rec[key] as string).trim()) {
      return (rec[key] as string).trim();
    }
  }
  for (const v of Object.values(rec)) {
    const hit = extractStringField(v, keys);
    if (hit) return hit;
  }
  return "";
}

function extractNewBlockIds(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = extractNewBlockIds(item);
      if (hit.length) return hit;
    }
    return [];
  }
  const rec = value as Record<string, unknown>;
  for (const key of ["newBlockIds", "blockIds", "createdBlockIds", "ids"]) {
    const arr = rec[key];
    if (Array.isArray(arr)) {
      const ids = arr.filter((x): x is string => typeof x === "string" && Boolean(x.trim()));
      if (ids.length) return ids;
    }
  }
  for (const key of ["blockId", "newBlockId", "uuid"]) {
    if (typeof rec[key] === "string" && (rec[key] as string).trim()) {
      return [(rec[key] as string).trim()];
    }
  }
  for (const v of Object.values(rec)) {
    const hit = extractNewBlockIds(v);
    if (hit.length) return hit;
  }
  return [];
}

function extractJsonmlPayload(value: unknown): unknown {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    const parsed = parseJsonMaybe(value);
    if (parsed) return extractJsonmlPayload(parsed);
    return null;
  }
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    for (const key of ["jsonml", "content", "data", "body", "result"]) {
      if (key in rec) {
        const found = extractJsonmlPayload(rec[key]);
        if (found) return found;
      }
    }
  }
  return null;
}

function extractDocIdFromUrl(url: string): string {
  const m = url.match(/\/nodes\/([^/?#]+)/i);
  return m ? m[1] : "";
}

function buildInsertBlockArgs(
  tool: McpToolInfo,
  params: {
    nodeId: string;
    format: "markdown" | "jsonml";
    content: string | unknown[];
    referenceBlockId?: string;
    where?: "before" | "after";
  }
): Record<string, unknown> {
  const props = tool.inputSchema?.properties ?? {};
  const args: Record<string, unknown> = {};

  const nodeKey = findMatchingProp(props, ["nodeId", "node_id", "docId", "doc_id", "dentryUuid"]) || "nodeId";
  const formatKey = findMatchingProp(props, ["format", "contentType", "content_type"]) || "format";
  args[nodeKey] = params.nodeId;
  args[formatKey] = params.format;

  if (params.format === "jsonml") {
    const jsonmlKey = findMatchingProp(props, ["jsonml", "content", "data", "block"]) || "jsonml";
    const jsonmlPropType = props[jsonmlKey]?.type;
    args[jsonmlKey] =
      jsonmlPropType === "string" ? JSON.stringify(params.content) : params.content;
  } else {
    const mdKey = findMatchingProp(props, ["markdown", "content", "text", "data"]) || "markdown";
    args[mdKey] = String(params.content);
  }

  if (params.referenceBlockId) {
    const refKey =
      findMatchingProp(props, ["referenceBlockId", "reference_block_id", "targetBlockId", "blockId"]) ||
      "referenceBlockId";
    const whereKey = findMatchingProp(props, ["where", "position", "insertPosition"]) || "where";
    args[refKey] = params.referenceBlockId;
    args[whereKey] = params.where || "after";
  }

  return args;
}

function buildCreateBlankDocArgs(
  tool: McpToolInfo,
  input: { title: string; parentId?: string; initialMarkdown?: string }
): Record<string, unknown> {
  const props = tool.inputSchema?.properties ?? {};
  const required = new Set(tool.inputSchema?.required ?? []);
  const args: Record<string, unknown> = {};

  const titleKey = findMatchingProp(props, TITLE_PARAM_CANDIDATES) || "name";
  const contentKey = findMatchingProp(props, CONTENT_PARAM_CANDIDATES);
  const parentKey = findMatchingProp(props, PARENT_PARAM_CANDIDATES);
  const formatKey = findMatchingProp(props, FORMAT_PARAM_CANDIDATES);

  args[titleKey] = input.title;
  if (parentKey && input.parentId?.trim()) args[parentKey] = input.parentId.trim();
  if (contentKey && (input.initialMarkdown !== undefined || required.has(contentKey))) {
    args[contentKey] = input.initialMarkdown ?? "";
    if (formatKey && !(formatKey in args)) {
      const desc = (props[formatKey]?.description || "").toLowerCase();
      if (!desc || desc.includes("markdown") || desc.includes("md")) {
        args[formatKey] = "markdown";
      }
    }
  }
  return args;
}

export async function importMarkdownToDingtalk(
  config: DingtalkMcpConfig,
  input: {
    title: string;
    markdown: string;
    parentId?: string;
    titleSuffix?: string;
    images?: DingtalkImportImageInput[];
  }
): Promise<DingtalkImportResult> {
  const rawMarkdown = input.markdown.trim();
  if (!rawMarkdown) {
    throw new Error("PRD 内容为空，无法导入钉钉");
  }

  // Skill 规范 2、3、7、8：去 H1 与手动目录、处理本地附件链接、生成带后缀新文档标题
  const { baseTitle, body: cleanedBody } = extractTitleAndCleanMarkdown(rawMarkdown, input.title);
  const finalTitle = buildSuffixedDocTitle(baseTitle, input.titleSuffix);
  const { markdown: bodyWithoutLocalLinks, pendingAttachments } =
    rewriteLocalAttachmentLinks(cleanedBody);
  const segments = splitMarkdownWithImageTokens(bodyWithoutLocalLinks);
  const imageMap = new Map((input.images ?? []).map((img) => [img.id, img]));
  const warnings: string[] = [];

  const session = await openMcpSession(config);
  try {
    const tools = await session.listTools();
    if (!tools.length) {
      throw new Error("钉钉 MCP 未返回任何可用工具，请检查权限与配置");
    }

    const byName = new Map(tools.map((t) => [t.name, t]));
    const preferredName = config.toolName?.trim() || pickRecommendedImportTool(tools);
    const createTool =
      byName.get(preferredName) ||
      byName.get("create_document") ||
      byName.get(pickRecommendedImportTool(tools)) ||
      tools[0];

    const insertBlockTool = byName.get("insert_document_block");
    const updateBlockTool = byName.get("update_document_block");
    const getContentTool = byName.get("get_document_content");
    const uploadInfoTool = byName.get("get_doc_attachment_upload_info");
    const hasUpdateDoc = byName.has("update_document");
    const parentId = input.parentId ?? config.targetParentId;

    const callToolChecked = async (toolName: string, args: Record<string, unknown>) => {
      const res = await session.callTool(toolName, args);
      const rec = res && typeof res === "object" ? (res as { isError?: boolean }) : null;
      const rawText = extractToolResultText(res);
      if (rec?.isError) {
        throw new Error(rawText || `钉钉 MCP 工具「${toolName}」执行失败`);
      }
      const parsed = rawText ? parseJsonMaybe(rawText) : null;
      return { res, rawText, parsed };
    };

    // 模式 A：完整 fill-dingtalk-doc 块级规范流（当钉钉 MCP 支持 insert_document_block）
    if (insertBlockTool) {
      // 1) 创建空白新文档（名称加后缀，不覆盖已有文档）
      let createOut: { res: unknown; rawText: string; parsed: unknown };
      let firstSegmentConsumed = false;
      try {
        createOut = await callToolChecked(
          createTool.name,
          buildCreateBlankDocArgs(createTool, { title: finalTitle, parentId })
        );
      } catch (blankErr) {
        // 若 create_document 强制要求非空首段，则用首个 markdown 片段创建
        const firstMdIdx = segments.findIndex((s) => s.type === "markdown");
        if (firstMdIdx === 0 && segments[0].type === "markdown") {
          const firstChunk = splitMarkdownChunks(segments[0].text)[0] || " ";
          createOut = await callToolChecked(
            createTool.name,
            buildCreateBlankDocArgs(createTool, {
              title: finalTitle,
              parentId,
              initialMarkdown: firstChunk,
            })
          );
          if (firstChunk === segments[0].text) {
            firstSegmentConsumed = true;
          } else {
            segments[0] = {
              type: "markdown",
              text: segments[0].text.slice(firstChunk.length).trimStart(),
            };
          }
        } else {
          throw blankErr;
        }
      }

      const url =
        extractUrlFromUnknown(createOut.parsed) ||
        extractUrlFromUnknown(createOut.rawText) ||
        extractUrlFromUnknown(createOut.res);
      const nodeId =
        extractNodeIdFromUnknown(createOut.parsed) ||
        extractNodeIdFromUnknown(createOut.res) ||
        extractDocIdFromUrl(url);

      if (!nodeId) {
        throw new Error("新文档已创建，但未获取到 nodeId，无法继续执行块级写入");
      }

      // 2) 自顶向下按块写入（首批不带 referenceBlockId，之后用 newBlockIds 末位链式 where=after）
      let lastBlockId: string | undefined;
      let uploadedImages = 0;

      const appendBlock = async (format: "markdown" | "jsonml", content: string | unknown[]) => {
        const blockArgs = buildInsertBlockArgs(insertBlockTool, {
          nodeId,
          format,
          content,
          referenceBlockId: lastBlockId,
          where: lastBlockId ? "after" : undefined,
        });
        const out = await callToolChecked(insertBlockTool.name, blockArgs);
        const ids = extractNewBlockIds(out.parsed ?? out.res);
        if (ids.length) {
          lastBlockId = ids[ids.length - 1];
        }
      };

      const startIdx = firstSegmentConsumed ? 1 : 0;
      for (let i = startIdx; i < segments.length; i++) {
        const seg = segments[i];
        if (seg.type === "markdown") {
          const chunks = splitMarkdownChunks(seg.text);
          for (const chunk of chunks) {
            if (chunk.trim()) await appendBlock("markdown", chunk);
          }
          continue;
        }

        // 图片块：原图二进制解析 → 申请上传凭证 → 按真实 MIME PUT 上传 → 插入带描边 JSONML
        const imgInput = imageMap.get(seg.imageId);
        const parsedImg = imgInput ? decodeImageInput(imgInput) : null;
        if (!parsedImg || !uploadInfoTool) {
          const reason = !uploadInfoTool
            ? "当前钉钉 MCP 未提供图片上传接口"
            : "原图数据不可用";
          warnings.push(`图片「${seg.alt || seg.imageId}」已降级为文字占位（${reason}）`);
          await appendBlock(
            "markdown",
            `> [配图：${seg.alt || seg.imageId}（${reason}，请手动插入）]`
          );
          continue;
        }

        try {
          const uploadProps = uploadInfoTool.inputSchema?.properties ?? {};
          const uploadArgs: Record<string, unknown> = {
            [findMatchingProp(uploadProps, ["nodeId", "node_id", "docId", "dentryUuid"]) || "nodeId"]:
              nodeId,
            [findMatchingProp(uploadProps, ["fileName", "file_name", "name"]) || "fileName"]:
              parsedImg.fileName,
            [findMatchingProp(uploadProps, ["fileSize", "file_size", "size"]) || "fileSize"]:
              parsedImg.buffer.length,
            [findMatchingProp(uploadProps, ["mimeType", "mime_type", "contentType"]) || "mimeType"]:
              parsedImg.mimeType,
          };

          const infoOut = await callToolChecked(uploadInfoTool.name, uploadArgs);
          const infoPayload = infoOut.parsed ?? infoOut.res;
          const uploadUrl = extractStringField(infoPayload, ["uploadUrl", "upload_url", "putUrl"]);
          const resourceUrl = extractStringField(infoPayload, ["resourceUrl", "resource_url", "src"]);
          const resourceId = extractStringField(infoPayload, ["resourceId", "resource_id", "id"]);

          if (!uploadUrl || !resourceUrl || !resourceId) {
            throw new Error("未返回完整的 uploadUrl / resourceUrl / resourceId");
          }

          const putRes = await putBufferToUploadUrl(uploadUrl, parsedImg.buffer, parsedImg.mimeType);
          if (!putRes.ok) {
            throw new Error(`图片上传返回 HTTP ${putRes.statusCode}`);
          }

          const imgJsonml = buildImgBlockJsonml(
            resourceUrl,
            resourceId,
            parsedImg.displayWidth,
            parsedImg.displayHeight
          );
          await appendBlock("jsonml", imgJsonml);
          uploadedImages++;
        } catch (imgErr) {
          const errMsg = imgErr instanceof Error ? imgErr.message : "上传失败";
          warnings.push(`图片「${seg.alt || parsedImg.fileName}」上传失败：${errMsg}`);
          await appendBlock(
            "markdown",
            `> [配图：${seg.alt || parsedImg.fileName}（自动上传失败，请手动插入）]`
          );
        }
      }

      // 3) 插入钉钉原生自动目录（TOC）
      let tocInserted = false;
      let outlineHeadings: ReturnType<typeof extractOutlineHeadings> = [];
      if (getContentTool) {
        try {
          const outlineOut = await callToolChecked(getContentTool.name, {
            nodeId,
            format: "jsonml",
            scope: "outline",
          });
          const outlineJsonml = extractJsonmlPayload(outlineOut.parsed ?? outlineOut.rawText ?? outlineOut.res);
          outlineHeadings = extractOutlineHeadings(outlineJsonml);
          const tocJsonml = buildTocBlockJsonml(outlineHeadings);
          if (tocJsonml && outlineHeadings.length > 0) {
            const tocArgs = buildInsertBlockArgs(insertBlockTool, {
              nodeId,
              format: "jsonml",
              content: tocJsonml,
              referenceBlockId: outlineHeadings[0].uuid,
              where: "before",
            });
            await callToolChecked(insertBlockTool.name, tocArgs);
            tocInserted = true;
          }
        } catch (tocErr) {
          warnings.push(
            `原生自动目录插入已跳过：${tocErr instanceof Error ? tocErr.message : "未知原因"}`
          );
        }
      }

      // 4) 改写文内 `#slug` 锚点为钉钉段落链接
      let anchorsRewritten = 0;
      const docId = extractDocIdFromUrl(url) || nodeId;
      if (
        getContentTool &&
        updateBlockTool &&
        outlineHeadings.length > 0 &&
        /\]\(#[^)]+\)/.test(bodyWithoutLocalLinks)
      ) {
        try {
          const fullOut = await callToolChecked(getContentTool.name, {
            nodeId,
            format: "jsonml",
          });
          const fullJsonml = extractJsonmlPayload(fullOut.parsed ?? fullOut.rawText ?? fullOut.res);
          const updates = collectRewrittenAnchorBlocks(fullJsonml, docId, outlineHeadings);
          const updateProps = updateBlockTool.inputSchema?.properties ?? {};
          const uNodeKey =
            findMatchingProp(updateProps, ["nodeId", "node_id", "docId", "dentryUuid"]) || "nodeId";
          const uBlockKey = findMatchingProp(updateProps, ["blockId", "block_id", "uuid"]) || "blockId";
          const uFormatKey = findMatchingProp(updateProps, ["format", "contentType"]) || "format";
          const uJsonmlKey = findMatchingProp(updateProps, ["jsonml", "content", "data"]) || "jsonml";
          const uJsonmlIsStr = updateProps[uJsonmlKey]?.type === "string";

          for (const upd of updates) {
            await callToolChecked(updateBlockTool.name, {
              [uNodeKey]: nodeId,
              [uBlockKey]: upd.blockId,
              [uFormatKey]: "jsonml",
              [uJsonmlKey]: uJsonmlIsStr ? JSON.stringify(upd.blockJsonml) : upd.blockJsonml,
            });
            anchorsRewritten++;
          }
        } catch (anchorErr) {
          warnings.push(
            `文内锚点改写已跳过：${anchorErr instanceof Error ? anchorErr.message : "未知原因"}`
          );
        }
      }

      const details: string[] = [];
      if (uploadedImages > 0) details.push(`原图 ${uploadedImages} 张`);
      if (tocInserted) details.push("已生成原生目录");
      if (anchorsRewritten > 0) details.push(`已改写 ${anchorsRewritten} 处文内锚点`);
      if (pendingAttachments.length > 0) {
        details.push(`${pendingAttachments.length} 个本地附件待手动拖入`);
      }
      const detailSuffix = details.length ? `（${details.join("，")}）` : "";

      return {
        toolName: `${createTool.name} + ${insertBlockTool.name}`,
        title: finalTitle,
        url,
        uploadedImages,
        tocInserted,
        anchorsRewritten,
        pendingAttachments,
        warnings,
        message: `已按规范新建钉钉文档「${finalTitle}」${detailSuffix}`,
      };
    }

    // 模式 B：兼容回退（MCP 无 insert_document_block 时，走带后缀新建 + 分块追加）
    const fallbackBody = segments
      .map((seg) =>
        seg.type === "markdown"
          ? seg.text
          : `> [配图：${seg.alt || seg.imageId}（当前钉钉 MCP 不支持块级原图写入，请手动插入）]`
      )
      .join("\n\n");

    const chunks =
      createTool.name === "create_document" && hasUpdateDoc && fallbackBody.length > DINGTALK_MAX_CHUNK_CHARS
        ? splitMarkdownChunks(fallbackBody)
        : [fallbackBody];

    const args = buildToolArguments(createTool, {
      title: finalTitle,
      markdown: chunks[0],
      parentId,
    });

    const createOut = await callToolChecked(createTool.name, args);
    const url =
      extractUrlFromUnknown(createOut.parsed) ||
      extractUrlFromUnknown(createOut.rawText) ||
      extractUrlFromUnknown(createOut.res);
    const nodeId =
      extractNodeIdFromUnknown(createOut.parsed) || extractNodeIdFromUnknown(createOut.res);

    if (chunks.length > 1) {
      const targetId = nodeId || url;
      if (!targetId) {
        throw new Error("文档已创建，但未获取到文档标识，无法自动追加剩余内容");
      }
      for (let i = 1; i < chunks.length; i++) {
        await callToolChecked("update_document", {
          nodeId: targetId,
          mode: "append",
          format: "markdown",
          markdown: chunks[i],
        });
      }
    }

    const chunkNote = chunks.length > 1 ? `（长文档已自动分 ${chunks.length} 批写入）` : "";
    return {
      toolName: createTool.name,
      title: finalTitle,
      url,
      uploadedImages: 0,
      tocInserted: false,
      anchorsRewritten: 0,
      pendingAttachments,
      warnings,
      message: url
        ? `已新建钉钉文档「${finalTitle}」${chunkNote}`
        : createOut.rawText
          ? `已新建钉钉文档「${finalTitle}」${chunkNote}：${createOut.rawText.slice(0, 120)}`
          : `已新建钉钉文档「${finalTitle}」${chunkNote}`,
    };
  } finally {
    session.close();
  }
}
