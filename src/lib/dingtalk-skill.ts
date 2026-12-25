import crypto from "node:crypto";
import http from "node:http";
import https from "node:https";

export interface DingtalkImportImageInput {
  id: string;
  label: string;
  fileName?: string;
  mimeType?: string;
  dataUrl: string;
}

export interface DingtalkPendingAttachment {
  label: string;
  path: string;
  location: string;
}

export interface ParsedImageBinary {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  origWidth: number | null;
  origHeight: number | null;
  displayWidth: number;
  displayHeight: number;
}

export type DingtalkContentSegment =
  | { type: "markdown"; text: string }
  | { type: "image"; imageId: string; alt: string };

export interface OutlineHeadingNode {
  uuid: string;
  level: 2 | 3;
  text: string;
}

const MIME_TO_EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/bmp": ".bmp",
  "image/svg+xml": ".svg",
};

export function genDingtalkUuid(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.randomBytes(16);
  let out = "mwk";
  for (let i = 0; i < 16; i++) out += chars[bytes[i] % chars.length];
  return out;
}

/** Skill 规范 8：文档名加后缀按新文档上传（默认 _YYYYMMDD_HHmm） */
export function buildSuffixedDocTitle(baseTitle: string, customSuffix?: string): string {
  const clean = baseTitle.trim() || "未命名 PRD";
  const suffix = customSuffix?.trim();
  if (suffix) return `${clean}${suffix}`;
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const ts = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `${clean}_${ts}`;
}

/** Skill 规范 2 & 3：提取 H1 作基础标题，正文去掉 H1 与手动目录段 */
export function extractTitleAndCleanMarkdown(
  rawMarkdown: string,
  fallbackTitle?: string
): { baseTitle: string; body: string } {
  const normalized = rawMarkdown.replace(/\r\n/g, "\n");
  const h1Match = normalized.match(/^(?:[ \t]*\n)* {0,3}# +([^\n]+)(?:\n|$)/);
  const extractedTitle = h1Match ? h1Match[1].trim() : "";
  const baseTitle = fallbackTitle?.trim() || extractedTitle || "未命名 PRD";

  let body = normalized.replace(/^(?:[ \t]*\n)* {0,3}# [^\n]*(?:\n(?:[ \t]*\n)*)?/, "");

  // 去除独立的 Markdown 手动目录段（例如 `## 目录` 后紧跟纯 `#slug` 锚点列表）
  body = body.replace(
    /(?:^|\n)#{2,3}\s*(?:目录|文档目录|Table of Contents|TOC)\s*\n(?:[ \t]*(?:[-*+]|\d+\.)\s+\[[^\]]+\]\(#[^)]+\)[ \t]*\n?)+(?:\n*---\s*\n)?/gi,
    "\n"
  );

  return { baseTitle, body: body.replace(/\n{3,}/g, "\n\n").trim() };
}

/** Skill 规范 7：检测并剥离本地相对路径附件链接，转为纯文本 + 承接空段，返回待手动拖入清单 */
export function rewriteLocalAttachmentLinks(markdown: string): {
  markdown: string;
  pendingAttachments: DingtalkPendingAttachment[];
} {
  const pendingAttachments: DingtalkPendingAttachment[] = [];
  const localFilePattern = /(?<!!)\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

  const lines = markdown.split("\n");
  let currentSection = "文档开头";
  const outLines: string[] = [];

  for (const line of lines) {
    const headingMatch = line.match(/^#{2,4}\s+(.+)$/);
    if (headingMatch) currentSection = headingMatch[1].trim();

    let foundInLine = false;
    const replacedLine = line.replace(localFilePattern, (full, label: string, href: string) => {
      const cleanHref = href.replace(/^<|>$/g, "").trim();
      if (
        !cleanHref ||
        /^https?:\/\//i.test(cleanHref) ||
        /^mailto:/i.test(cleanHref) ||
        cleanHref.startsWith("#") ||
        cleanHref.startsWith("data:")
      ) {
        return full;
      }
      foundInLine = true;
      pendingAttachments.push({
        label: label.trim() || cleanHref,
        path: cleanHref,
        location: currentSection,
      });
      return label;
    });

    outLines.push(replacedLine);
    // 仅在非表格行下方预留承接空段（表格行保持结构完整）
    if (foundInLine && !/^\s*\|/.test(line)) {
      outLines.push("");
    }
  }

  return {
    markdown: outLines.join("\n").replace(/\n{3,}/g, "\n\n"),
    pendingAttachments,
  };
}

/** 零依赖解析常见图片二进制头宽高（与 dingtalk-helper.mjs 保持一致） */
export function parseImageDimensions(buf: Buffer): { w: number; h: number } | null {
  if (buf.length >= 24 && buf.toString("ascii", 1, 4) === "PNG") {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  if (buf.length >= 10 && buf.toString("ascii", 0, 3) === "GIF") {
    return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
  }
  if (buf.length >= 26 && buf.toString("ascii", 0, 2) === "BM") {
    return { w: buf.readInt32LE(18), h: Math.abs(buf.readInt32LE(22)) };
  }
  if (buf.length >= 30 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const chunk = buf.toString("ascii", 12, 16);
    if (chunk === "VP8X") return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    if (chunk === "VP8L") {
      const b = buf.readUInt32LE(21);
      return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8 ") return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = buf.readUInt16BE(i + 2);
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      }
      if (len < 2) break;
      i += 2 + len;
    }
  }
  return null;
}

/** Skill 规范 4：竖图目标宽 300（≤330 用原宽），横图目标宽 500（≤550 用原宽） */
export function calcDingtalkDisplaySize(origW: number, origH: number): { width: number; height: number } {
  const isPortrait = origH > origW;
  const targetW = isPortrait ? 300 : 500;
  const maxDirectW = isPortrait ? 330 : 550;
  const width = origW <= maxDirectW ? origW : targetW;
  const height = Math.max(1, Math.round((width * origH) / origW));
  return { width, height };
}

export function decodeImageInput(img: DingtalkImportImageInput): ParsedImageBinary | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(img.dataUrl.trim());
  if (!match) return null;
  const mimeType = (img.mimeType || match[1]).toLowerCase();
  const buffer = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  if (!buffer.length) return null;

  const dim = parseImageDimensions(buffer);
  const display = dim ? calcDingtalkDisplaySize(dim.w, dim.h) : { width: 500, height: 320 };
  const ext = MIME_TO_EXT[mimeType] || ".png";
  const safeBase = (img.fileName || img.label || img.id)
    .replace(/[^\w\u4e00-\u9fa5.-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48) || "image";
  const fileName = safeBase.toLowerCase().endsWith(ext) ? safeBase : `${safeBase}${ext}`;

  return {
    buffer,
    mimeType,
    fileName,
    origWidth: dim?.w ?? null,
    origHeight: dim?.h ?? null,
    displayWidth: display.width,
    displayHeight: display.height,
  };
}

/** 按真实 MIME 执行 PUT 上传至钉钉预签名地址并校验 HTTP 200 */
export function putBufferToUploadUrl(
  uploadUrl: string,
  buffer: Buffer,
  mimeType: string
): Promise<{ ok: boolean; statusCode: number }> {
  return new Promise((resolve, reject) => {
    const url = new URL(uploadUrl);
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      url,
      {
        method: "PUT",
        headers: {
          "Content-Type": mimeType,
          "Content-Length": buffer.length,
        },
        timeout: 30_000,
      },
      (res) => {
        res.resume();
        res.on("end", () => {
          const code = res.statusCode ?? 0;
          resolve({ ok: code >= 200 && code < 300, statusCode: code });
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error("图片上传超时")));
    req.on("error", reject);
    req.write(buffer);
    req.end();
  });
}

/** Skill 规范 5 & 6：图片块 JSONML（带描边、圆角、相对路径 src、resourceId） */
export function buildImgBlockJsonml(
  resourceUrl: string,
  resourceId: string,
  width: number,
  height: number
): unknown[] {
  return [
    "p",
    { uuid: genDingtalkUuid() },
    ["span", { "data-type": "text" }, ["span", { "data-type": "leaf" }, ""]],
    [
      "img",
      {
        uuid: genDingtalkUuid(),
        src: resourceUrl,
        width: Number(width),
        height: Number(height),
        extraData: { resourceId },
        outline: {
          width: 1,
          type: "solid",
          color: "var(--we_line_light_color, rgba(23, 26, 29, 0.08))",
        },
        radius: 2,
        shadow: "",
      },
      ["span", { "data-type": "text" }, ["span", { "data-type": "leaf" }, ""]],
    ],
    ["span", { "data-type": "text" }, ["span", { "data-type": "leaf" }, ""]],
  ];
}

/** 从钉钉 JSONML 节点递归提取纯文本 */
export function extractJsonmlPlainText(node: unknown): string {
  if (typeof node === "string") return node;
  if (!Array.isArray(node)) return "";
  let out = "";
  for (let i = 2; i < node.length; i++) {
    out += extractJsonmlPlainText(node[i]);
  }
  return out.trim();
}

/** 解析 get_document_content(format=jsonml, scope=outline) 返回的 h2/h3 标题列表 */
export function extractOutlineHeadings(jsonmlRoot: unknown): OutlineHeadingNode[] {
  const headings: OutlineHeadingNode[] = [];
  const walk = (node: unknown) => {
    if (!Array.isArray(node) || node.length < 2) return;
    const tag = node[0];
    const attrs = node[1] && typeof node[1] === "object" ? (node[1] as Record<string, unknown>) : null;
    if ((tag === "h2" || tag === "h3") && attrs && typeof attrs.uuid === "string") {
      const text = extractJsonmlPlainText(node);
      if (text) {
        headings.push({
          uuid: attrs.uuid,
          level: tag === "h2" ? 2 : 3,
          text,
        });
      }
      return;
    }
    for (let i = 1; i < node.length; i++) {
      if (Array.isArray(node[i])) walk(node[i]);
    }
  };
  walk(jsonmlRoot);
  return headings;
}

/** Skill 规范 3：钉钉原生自动目录 TOC JSONML（mode=outline，H2/H3 嵌套） */
export function buildTocBlockJsonml(headings: OutlineHeadingNode[]): unknown[] | null {
  if (!headings.length) return null;
  interface TocEntry {
    uuid: string;
    anchorId: string;
    contents: Array<{ type: "text"; data: string }>;
    text: string;
    level: number;
    children: TocEntry[];
  }

  const content: TocEntry[] = [];
  let hasH3 = false;

  for (const h of headings) {
    const entry: TocEntry = {
      uuid: genDingtalkUuid(),
      anchorId: h.uuid,
      contents: [{ type: "text", data: h.text }],
      text: h.text,
      level: h.level === 2 ? 0 : 1,
      children: [],
    };
    if (h.level === 3 && content.length > 0) {
      hasH3 = true;
      content[content.length - 1].children.push(entry);
    } else {
      entry.level = 0;
      content.push(entry);
    }
  }

  return [
    "toc",
    {
      uuid: genDingtalkUuid(),
      mode: "outline",
      title: "目录",
      styles: {
        title: {
          font: "DingTalk JinBuTi",
          color: "rgb(23, 24, 28)",
          numbering: false,
          css: { fontWeight: "normal" },
        },
        item: { symbol: "disc", css: {} },
        global: {
          maxLevel: hasH3 ? 2 : 1,
          bgColor: "rgba(166, 166, 166, 0.1)",
          css: {},
        },
      },
      content,
    },
  ];
}

/** 按 `{{DINGTALK_IMG:id}}` 占位符将 Markdown 切分为有序的文本块与图片块 */
export function splitMarkdownWithImageTokens(markdown: string): DingtalkContentSegment[] {
  const segments: DingtalkContentSegment[] = [];
  const tokenRe = /\{\{\s*DINGTALK_IMG\s*:\s*([^\s{}|]+)(?:\s*\|\s*([^}]*))?\s*\}\}/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(markdown))) {
    const before = markdown.slice(lastIndex, match.index).trim();
    if (before) segments.push({ type: "markdown", text: before });
    segments.push({
      type: "image",
      imageId: match[1].trim(),
      alt: (match[2] || "").trim(),
    });
    lastIndex = match.index + match[0].length;
  }

  const tail = markdown.slice(lastIndex).trim();
  if (tail) segments.push({ type: "markdown", text: tail });
  return segments;
}

function normalizeAnchorKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s`*_~()（）【】[\].,。，、:：;；/\\-]+/g, "")
    .trim();
}

function matchHeadingUuidForSlug(slug: string, headings: OutlineHeadingNode[]): string | null {
  const decoded = (() => {
    try {
      return decodeURIComponent(slug.replace(/^#/, ""));
    } catch {
      return slug.replace(/^#/, "");
    }
  })();

  const slugNorm = normalizeAnchorKey(decoded);
  if (!slugNorm) return null;

  // 1) 精确或包含匹配规范化文本
  for (const h of headings) {
    const hNorm = normalizeAnchorKey(h.text);
    if (hNorm === slugNorm || hNorm.includes(slugNorm) || slugNorm.includes(hNorm)) {
      return h.uuid;
    }
  }

  // 2) 数字前缀匹配（如 #323-xxx → 3.2.3）
  const numPrefix = decoded.match(/^(\d+(?:[.-]\d+)*)/)?.[1]?.replace(/[.-]/g, "");
  if (numPrefix) {
    for (const h of headings) {
      const hNum = h.text.match(/^(\d+(?:\.\d+)*)/)?.[1]?.replace(/\./g, "");
      if (hNum && hNum === numPrefix) return h.uuid;
    }
  }

  return null;
}

/** 查找含 `#slug` 链接的段落块，改写为钉钉段落链接并收集需要更新的块 */
export function collectRewrittenAnchorBlocks(
  jsonmlRoot: unknown,
  docId: string,
  headings: OutlineHeadingNode[]
): Array<{ blockId: string; blockJsonml: unknown[] }> {
  const updates: Array<{ blockId: string; blockJsonml: unknown[] }> = [];
  if (!docId || !headings.length) return updates;

  const rewriteAnchorsInNode = (node: unknown): { changed: boolean; next: unknown } => {
    if (!Array.isArray(node) || node.length < 2) return { changed: false, next: node };
    const tag = node[0];
    const attrs =
      node[1] && typeof node[1] === "object" && !Array.isArray(node[1])
        ? { ...(node[1] as Record<string, unknown>) }
        : node[1];

    let changed = false;
    if (tag === "a" && attrs && typeof attrs === "object" && typeof (attrs as Record<string, unknown>).href === "string") {
      const href = String((attrs as Record<string, unknown>).href);
      if (href.startsWith("#")) {
        const targetUuid = matchHeadingUuidForSlug(href, headings);
        if (targetUuid) {
          (attrs as Record<string, unknown>).href =
            `https://alidocs.dingtalk.com/i/nodes/${docId}?utm_scene=team_space&anchorId=uu_${targetUuid}`;
          changed = true;
        }
      }
    }

    const nextChildren: unknown[] = [];
    for (let i = 2; i < node.length; i++) {
      const res = rewriteAnchorsInNode(node[i]);
      if (res.changed) changed = true;
      nextChildren.push(res.next);
    }

    return changed ? { changed: true, next: [tag, attrs, ...nextChildren] } : { changed: false, next: node };
  };

  const scanTopBlocks = (node: unknown) => {
    if (!Array.isArray(node) || node.length < 2) return;
    const tag = node[0];
    const attrs = node[1] && typeof node[1] === "object" ? (node[1] as Record<string, unknown>) : null;
    if (tag === "p" && attrs && typeof attrs.uuid === "string") {
      const res = rewriteAnchorsInNode(node);
      if (res.changed && Array.isArray(res.next)) {
        updates.push({ blockId: attrs.uuid, blockJsonml: res.next });
      }
      return;
    }
    for (let i = 1; i < node.length; i++) {
      if (Array.isArray(node[i])) scanTopBlocks(node[i]);
    }
  };

  scanTopBlocks(jsonmlRoot);
  return updates;
}
