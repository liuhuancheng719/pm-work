import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { getWorkbenchDataDir } from "@/lib/data-dir";
import { withApiLogging } from "@/lib/logger";

const DRAFT_FILE = getWorkbenchDataDir("workbench-draft.json");
const MAX_DRAFT_BYTES = 30 * 1024 * 1024;

async function writeJsonAtomic(filePath: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random()
    .toString(36)
    .slice(2, 8)}.tmp`;
  try {
    await fs.writeFile(tempPath, content, "utf-8");
    await fs.rename(tempPath, filePath);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => {});
    throw err;
  }
}

export const GET = withApiLogging("draft/get", async () => {
  try {
    const raw = await fs.readFile(DRAFT_FILE, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ draft: null });
    }
    return NextResponse.json({ draft: parsed });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return NextResponse.json({ draft: null });
    }
    return NextResponse.json({ draft: null });
  }
});

export const PUT = withApiLogging("draft/save", async (req: Request) => {
  try {
    const rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf-8") > MAX_DRAFT_BYTES) {
      return NextResponse.json({ error: "草稿体积过大，无法保存" }, { status: 413 });
    }
    const body = JSON.parse(rawText) as { draft?: unknown };
    if (!body?.draft || typeof body.draft !== "object" || Array.isArray(body.draft)) {
      return NextResponse.json({ error: "无效的草稿数据" }, { status: 400 });
    }
    await writeJsonAtomic(DRAFT_FILE, JSON.stringify(body.draft));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "保存草稿失败" },
      { status: 400 }
    );
  }
});

export const DELETE = withApiLogging("draft/delete", async () => {
  await fs.unlink(DRAFT_FILE).catch(() => {});
  return NextResponse.json({ ok: true });
});
