import type { AvailableMarker } from "@/types/workbench";

function cleanAlt(value: string): string {
  return value.replace(/[\r\n\[\]()\\]/g, " ").replace(/\s+/g, " ").trim();
}

function markdownImage(alt: string, src: string): string {
  return `![${cleanAlt(alt)}](${src})`;
}

function inlineDataUrl(value: string): string | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]*)$/i.exec(value.trim());
  if (!match) return null;
  const base64 = match[2].replace(/\s+/g, "");
  if (!base64 || !/^[a-z0-9+/]*={0,2}$/i.test(base64)) return null;
  return `data:${match[1].toLowerCase()};base64,${base64}`;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(inlineDataUrl(String(reader.result)) ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

const COMPRESS_TRIGGER_BYTES = 350 * 1024;
const TARGET_MAX_BYTES = 450 * 1024;
const MAX_IMAGE_WIDTH = 1600;
const MAX_IMAGE_HEIGHT = 8000;

function estimateDataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(",");
  if (comma === -1) return dataUrl.length;
  const base64 = dataUrl.slice(comma + 1);
  return Math.floor((base64.length * 3) / 4);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image decode failed"));
    img.src = src;
  });
}

function canvasToDataUrl(
  img: HTMLImageElement,
  width: number,
  height: number,
  quality: number,
): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  // Fill white background so transparent PNGs (e.g. flowcharts) don't turn black in JPEG.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL("image/jpeg", quality);
}

/**
 * Compresses oversized raster images while preserving text/UI sharpness:
 * - Skips SVG/GIF and small images under threshold
 * - Caps width at 1600px (preserves tall screenshots without squashing)
 * - Uses high-quality JPEG steps (0.88 -> 0.80 -> 0.72) and keeps original if smaller
 */
async function compressDataUrlIfOversized(dataUrl: string): Promise<string> {
  if (typeof document === "undefined" || typeof Image === "undefined") {
    return dataUrl;
  }
  const mimeMatch = /^data:(image\/[a-z0-9.+-]+);base64,/i.exec(dataUrl);
  const mime = mimeMatch?.[1]?.toLowerCase() ?? "";
  if (!mime || mime === "image/svg+xml" || mime === "image/gif") {
    return dataUrl;
  }

  const originalBytes = estimateDataUrlBytes(dataUrl);
  try {
    const img = await loadImage(dataUrl);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) return dataUrl;

    const needsResize = natW > MAX_IMAGE_WIDTH || natH > MAX_IMAGE_HEIGHT;
    if (originalBytes <= COMPRESS_TRIGGER_BYTES && !needsResize) {
      return dataUrl;
    }

    const scale = Math.min(
      1,
      MAX_IMAGE_WIDTH / natW,
      MAX_IMAGE_HEIGHT / natH,
    );
    const targetW = Math.max(1, Math.round(natW * scale));
    const targetH = Math.max(1, Math.round(natH * scale));

    let best = dataUrl;
    let bestBytes = originalBytes;

    for (const quality of [0.88, 0.8, 0.72]) {
      const candidate = canvasToDataUrl(img, targetW, targetH, quality);
      if (!candidate) break;
      const candidateBytes = estimateDataUrlBytes(candidate);
      if (candidateBytes < bestBytes) {
        best = candidate;
        bestBytes = candidateBytes;
      }
      if (bestBytes <= TARGET_MAX_BYTES) break;
    }

    return best;
  } catch {
    return dataUrl;
  }
}

async function resolveImageSource(source: string): Promise<string | null> {
  const cleaned = inlineDataUrl(source);
  if (cleaned) return compressDataUrlIfOversized(cleaned);

  let url: URL;
  try {
    url = new URL(source, window.location.href);
  } catch {
    return null;
  }
  if (url.protocol === "data:") {
    if (!/^data:image\//i.test(source)) return null;
  } else if (url.protocol !== "blob:" && url.origin !== window.location.origin) {
    return null;
  } else if (url.protocol !== "blob:" && !["http:", "https:"].includes(url.protocol)) {
    return null;
  }

  try {
    const response = await fetch(url.href, { credentials: "same-origin" });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.toLowerCase().startsWith("image/")) return null;
    const dataUrl = await blobToDataUrl(blob);
    return dataUrl ? compressDataUrlIfOversized(dataUrl) : null;
  } catch {
    return null;
  }
}

function markerRegex() {
  return /\{\{\s*IMAGE\s*:\s*([^\s{}]+)\s*\}\}/gi;
}

function removeOpeningTitle(markdown: string): string {
  return markdown.replace(/^(?:[ \t]*\r?\n)* {0,3}# [^\r\n]*(?:\r?\n(?:[ \t]*\r?\n)*)?/, "");
}

/** Makes an exported Markdown file self-contained for DingTalk Docs import. */
export async function exportPrdMarkdownWithInlineImages(
  markdown: string,
  markers: AvailableMarker[],
): Promise<string> {
  const markerMap = new Map(markers.map((marker) => [marker.id, marker]));
  let output = "";
  let lastIndex = 0;
  for (const match of markdown.matchAll(markerRegex())) {
    const index = match.index ?? 0;
    output += markdown.slice(lastIndex, index);
    const marker = markerMap.get(match[1]);
    const src = marker?.src ? await resolveImageSource(marker.src) : null;
    output += src
      ? `\n\n${markdownImage(marker?.label ?? match[1], src)}\n\n`
      : `【图片缺失：${cleanAlt(marker?.label ?? match[1])}】`;
    lastIndex = index + match[0].length;
  }
  output += markdown.slice(lastIndex);

  const markdownImagePattern = /!\[([^\]]*)\]\(\s*(<[^>]*>|data:image\/[a-z0-9.+-]+;base64,[^)]*|(?:\\.|[^)\s])+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/gi;
  const images = [...output.matchAll(markdownImagePattern)];
  for (const match of images.reverse()) {
    const source = match[2].startsWith("<") && match[2].endsWith(">")
      ? match[2].slice(1, -1)
      : match[2].replace(/\\(.)/g, "$1");
    if (/^data:image\//i.test(source)) {
      const dataUrl = await resolveImageSource(source);
      const replacement = dataUrl ? markdownImage(match[1], dataUrl) : `【图片无法内嵌：${cleanAlt(match[1] || "图片")}】`;
      output = output.slice(0, match.index) + replacement + output.slice((match.index ?? 0) + match[0].length);
      continue;
    }
    const url = (() => { try { return new URL(source, window.location.href); } catch { return null; } })();
    if (!url || (url.protocol !== "blob:" && url.origin !== window.location.origin)) continue;
    const dataUrl = await resolveImageSource(source);
    const replacement = dataUrl ? markdownImage(match[1], dataUrl) : `【图片无法内嵌：${cleanAlt(match[1] || source)}】`;
    output = output.slice(0, match.index) + replacement + output.slice((match.index ?? 0) + match[0].length);
  }

  const htmlImagePattern = /<img\b[^>]*>/gi;
  const tags = [...output.matchAll(htmlImagePattern)];
  for (const match of tags.reverse()) {
    const tag = match[0];
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    if (!srcMatch) continue;
    const source = srcMatch[1] ?? srcMatch[2] ?? srcMatch[3];
    const alt = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const label = alt?.[1] ?? alt?.[2] ?? alt?.[3] ?? "图片";
    const dataUrl = await resolveImageSource(source);
    const replacement = dataUrl ? markdownImage(label, dataUrl) : `【图片无法内嵌：${cleanAlt(label)}】`;
    output = output.slice(0, match.index) + replacement + output.slice((match.index ?? 0) + tag.length);
  }
  return removeOpeningTitle(output.replace(/\n{3,}/g, "\n\n"));
}

export interface DingtalkPreparedImage {
  id: string;
  label: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
}

async function resolveOriginalImageDataUrl(src: string): Promise<string | null> {
  const inline = inlineDataUrl(src);
  if (inline) return inline;

  let url: URL;
  try {
    url = new URL(src, window.location.href);
  } catch {
    return null;
  }

  if (url.protocol !== "blob:" && url.origin !== window.location.origin) {
    return null;
  }

  try {
    const response = await fetch(url.href, { credentials: "same-origin" });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.toLowerCase().startsWith("image/")) return null;
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

function inferImageMeta(dataUrl: string, label: string, index: number): { mimeType: string; fileName: string } {
  const m = /^data:(image\/[a-z0-9.+-]+);base64,/i.exec(dataUrl);
  const mimeType = (m?.[1] || "image/png").toLowerCase();
  const extMap: Record<string, string> = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/bmp": ".bmp",
    "image/svg+xml": ".svg",
  };
  const ext = extMap[mimeType] || ".png";
  const base = cleanAlt(label)
    .replace(/[^\w\u4e00-\u9fa5.-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40) || `image_${index}`;
  return {
    mimeType,
    fileName: base.toLowerCase().endsWith(ext) ? base : `${base}${ext}`,
  };
}

/**
 * Prepares Markdown + uncompressed original images for fill-dingtalk-doc import.
 * Replaces image markers / inline base64 / local img tags with `{{DINGTALK_IMG:id|alt}}`
 * placeholders and collects original high-res image data URLs separately.
 */
export async function preparePrdForDingtalkImport(
  markdown: string,
  markers: AvailableMarker[],
): Promise<{ markdown: string; images: DingtalkPreparedImage[] }> {
  const markerMap = new Map(markers.map((marker) => [marker.id, marker]));
  const images: DingtalkPreparedImage[] = [];

  const registerImage = (label: string, dataUrl: string): string => {
    const idx = images.length + 1;
    const id = `img_${idx}`;
    const safeLabel = cleanAlt(label || id);
    const { mimeType, fileName } = inferImageMeta(dataUrl, safeLabel, idx);
    images.push({ id, label: safeLabel, fileName, mimeType, dataUrl });
    return `\n\n{{DINGTALK_IMG:${id}|${safeLabel}}}\n\n`;
  };

  let output = "";
  let lastIndex = 0;
  for (const match of markdown.matchAll(markerRegex())) {
    const index = match.index ?? 0;
    output += markdown.slice(lastIndex, index);
    const marker = markerMap.get(match[1]);
    const label = marker?.label ?? match[1];
    const dataUrl = marker?.src ? await resolveOriginalImageDataUrl(marker.src) : null;
    output += dataUrl
      ? registerImage(label, dataUrl)
      : `\n\n> [配图：${cleanAlt(label)}（原图缺失，请手动插入）]\n\n`;
    lastIndex = index + match[0].length;
  }
  output += markdown.slice(lastIndex);

  const markdownImagePattern =
    /!\[([^\]]*)\]\(\s*(<[^>]*>|data:image\/[a-z0-9.+-]+;base64,[^)]*|(?:\\.|[^)\s])+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/gi;
  const mdImages = [...output.matchAll(markdownImagePattern)];
  for (const match of mdImages.reverse()) {
    const source =
      match[2].startsWith("<") && match[2].endsWith(">")
        ? match[2].slice(1, -1)
        : match[2].replace(/\\(.)/g, "$1");
    const dataUrl = await resolveOriginalImageDataUrl(source);
    if (!dataUrl) continue;
    const replacement = registerImage(match[1] || "配图", dataUrl);
    output =
      output.slice(0, match.index) +
      replacement +
      output.slice((match.index ?? 0) + match[0].length);
  }

  const htmlImagePattern = /<img\b[^>]*>/gi;
  const htmlTags = [...output.matchAll(htmlImagePattern)];
  for (const match of htmlTags.reverse()) {
    const tag = match[0];
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    if (!srcMatch) continue;
    const source = srcMatch[1] ?? srcMatch[2] ?? srcMatch[3];
    const dataUrl = await resolveOriginalImageDataUrl(source);
    if (!dataUrl) continue;
    const alt = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const label = alt?.[1] ?? alt?.[2] ?? alt?.[3] ?? "配图";
    const replacement = registerImage(label, dataUrl);
    output =
      output.slice(0, match.index) +
      replacement +
      output.slice((match.index ?? 0) + tag.length);
  }

  return {
    markdown: output.replace(/\n{3,}/g, "\n\n").trim(),
    images,
  };
}

/**
 * Prepares Markdown for DingTalk MCP import (avoids huge base64 data URLs in RPC payload).
 */
export function exportPrdMarkdownForDingtalkMcp(
  markdown: string,
  markers: AvailableMarker[],
): string {
  const markerMap = new Map(markers.map((marker) => [marker.id, marker]));
  const replaced = markdown
    .replace(markerRegex(), (_, id: string) => {
      const marker = markerMap.get(id);
      const label = cleanAlt(marker?.label ?? id);
      return `\n\n> [配图：${label}（如需原图可在本地导出 .md 后手动插入）]\n\n`;
    })
    .replace(
      /!\[([^\]]*)\]\(\s*<?data:image\/[a-z0-9.+-]+;base64,[^)\s>]+>?(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/gi,
      (_, alt: string) =>
        `\n\n> [配图：${cleanAlt(alt || "内嵌图片")}（如需原图可在本地导出 .md 后手动插入）]\n\n`
    )
    .replace(
      /<img\b[^>]*\bsrc\s*=\s*(?:"data:image\/[^"]*"|'data:image\/[^']*'|data:image\/[^\s>]+)[^>]*>/gi,
      (tag: string) => {
        const altMatch = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
        const label = cleanAlt(altMatch?.[1] ?? altMatch?.[2] ?? altMatch?.[3] ?? "内嵌图片");
        return `\n\n> [配图：${label}（如需原图可在本地导出 .md 后手动插入）]\n\n`;
      }
    );
  return removeOpeningTitle(replaced.replace(/\n{3,}/g, "\n\n")).trim();
}
