const MAX_IMAGE_DIMENSION = 2400;
const JPEG_QUALITY = 0.88;

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.onload = () => resolve(String(reader.result || ""));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("解析图片失败"));
    img.src = src;
  });
}

/**
 * 读取本地/粘贴的图片文件为 data URL；
 * 仅对超大尺寸非 GIF 位图做等比缩放以控制体积，普通截图保持无损清晰。
 */
export async function readImageFileAsDataUrl(file: File): Promise<string> {
  const rawDataUrl = await readAsDataUrl(file);
  if (
    !rawDataUrl.startsWith("data:image/") ||
    file.type === "image/gif" ||
    file.type === "image/svg+xml"
  ) {
    return rawDataUrl;
  }

  try {
    const img = await loadImage(rawDataUrl);
    const { naturalWidth: w, naturalHeight: h } = img;
    const needsResize = w > MAX_IMAGE_DIMENSION || h > MAX_IMAGE_DIMENSION;
    const needsCompress = file.size > 2 * 1024 * 1024;
    if (!needsResize && !needsCompress) {
      return rawDataUrl;
    }
    const scale = needsResize ? MAX_IMAGE_DIMENSION / Math.max(w, h) : 1;
    const targetW = Math.max(1, Math.round(w * scale));
    const targetH = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return rawDataUrl;
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const outputType = file.type === "image/png" && !needsCompress ? "image/png" : "image/jpeg";
    const compressed = canvas.toDataURL(outputType, JPEG_QUALITY);
    return compressed.length < rawDataUrl.length ? compressed : rawDataUrl;
  } catch {
    return rawDataUrl;
  }
}

export function extractClipboardImageFiles(dataTransfer: DataTransfer | null): File[] {
  if (!dataTransfer) return [];
  const files: File[] = [];
  if (dataTransfer.items && dataTransfer.items.length > 0) {
    for (const item of Array.from(dataTransfer.items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
  }
  if (files.length === 0 && dataTransfer.files && dataTransfer.files.length > 0) {
    for (const f of Array.from(dataTransfer.files)) {
      if (f.type.startsWith("image/")) files.push(f);
    }
  }
  return files;
}
