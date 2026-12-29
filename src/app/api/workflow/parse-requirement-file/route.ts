import mammoth from "mammoth";
import { NextResponse } from "next/server";
import { extractText } from "unpdf";

export const runtime = "nodejs";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTS = new Set([".md", ".markdown", ".txt", ".docx", ".pdf"]);

function getExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot >= 0 ? fileName.slice(dot).toLowerCase() : "";
}

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const entry = form.get("file");
    if (!(entry instanceof File)) {
      return NextResponse.json({ error: "请选择要上传的文件" }, { status: 400 });
    }

    const fileName = entry.name || "未命名文件";
    const ext = getExtension(fileName);
    if (!ALLOWED_EXTS.has(ext)) {
      return NextResponse.json(
        { error: "仅支持 .md、.txt、.docx、.pdf 格式文件" },
        { status: 400 }
      );
    }

    if (entry.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: "单文件大小不能超过 10 MB" },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await entry.arrayBuffer());
    let text = "";
    if (ext === ".docx") {
      const result = await mammoth.extractRawText({ buffer });
      text = (result.value || "").replace(/\r\n/g, "\n").trim();
    } else if (ext === ".pdf") {
      const result = await extractText(new Uint8Array(buffer), { mergePages: true });
      const rawText = Array.isArray(result.text)
        ? result.text.join("\n\n")
        : result.text || "";
      text = rawText.replace(/\r\n/g, "\n").trim();
    } else {
      text = buffer.toString("utf-8").replace(/\r\n/g, "\n").trim();
    }

    if (!text) {
      return NextResponse.json(
        { error: ext === ".pdf" ? "该 PDF 未检测到可提取文字（可能是纯扫描件）" : "文件内容为空或无法提取文字" },
        { status: 400 }
      );
    }

    return NextResponse.json({ fileName, text });
  } catch (err) {
    const message = err instanceof Error ? err.message : "解析文件失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
