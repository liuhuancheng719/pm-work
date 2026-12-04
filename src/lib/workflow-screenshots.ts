import {
  MAX_PROTOTYPE_IMAGE_BYTES,
  MAX_PROTOTYPE_IMAGES,
  MAX_PROTOTYPE_TOTAL_BYTES,
  PROTOTYPE_IMAGE_TYPES,
} from "@/lib/prototype-images";

type Screenshot = { figure: number; name: string; dataUrl: string };
const MAX_BASE64_LEN = Math.ceil(MAX_PROTOTYPE_IMAGE_BYTES / 3) * 4;

export function decodeSingleDataUrlImage(
  dataUrl: string,
  label = "图片"
): { image?: { extension: string; content: Buffer }; error?: string } {
  if (typeof dataUrl !== "string") {
    return { error: `${label}内容无效` };
  }
  if (dataUrl.length > MAX_BASE64_LEN + 64) {
    return { error: `${label}超过 8 MB` };
  }
  const data = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!data) {
    return { error: `${label}需要是 PNG、JPG 或 WebP 图片` };
  }
  if (data[2].length > MAX_BASE64_LEN) {
    return { error: `${label}超过 8 MB` };
  }
  const content = Buffer.from(data[2], "base64");
  if (!content.length || content.length > MAX_PROTOTYPE_IMAGE_BYTES) {
    return { error: `${label}大小无效（单张最多 8 MB）` };
  }
  return {
    image: {
      extension: PROTOTYPE_IMAGE_TYPES[data[1] as keyof typeof PROTOTYPE_IMAGE_TYPES],
      content,
    },
  };
}

export function decodeWorkflowScreenshots(screenshots: Screenshot[]) {
  if (!Array.isArray(screenshots) || screenshots.length > MAX_PROTOTYPE_IMAGES) {
    return { error: `最多可添加 ${MAX_PROTOTYPE_IMAGES} 张截图` };
  }

  const figures = new Set<number>();
  const images: { figure: number; name: string; extension: string; content: Buffer }[] = [];
  let imageBytes = 0;
  for (const screenshot of screenshots) {
    if (!screenshot || !Number.isSafeInteger(screenshot.figure) || screenshot.figure < 1 ||
        figures.has(screenshot.figure) || typeof screenshot.name !== "string" ||
        typeof screenshot.dataUrl !== "string") {
      return { error: "截图编号或内容无效，请重新添加" };
    }
    const { image, error } = decodeSingleDataUrlImage(
      screenshot.dataUrl,
      `图 ${screenshot.figure}`
    );
    if (error || !image) {
      return { error: error || `图 ${screenshot.figure} 内容无效` };
    }
    imageBytes += image.content.length;
    if (imageBytes > MAX_PROTOTYPE_TOTAL_BYTES) {
      return { error: "单张截图最多 8 MB，总大小最多 24 MB" };
    }
    figures.add(screenshot.figure);
    images.push({
      figure: screenshot.figure,
      name: screenshot.name,
      extension: image.extension,
      content: image.content,
    });
  }

  return { images };
}
