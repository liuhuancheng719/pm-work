import fs from "node:fs/promises";
import { NextResponse } from "next/server";
import { getWorkbenchDataDir } from "@/lib/data-dir";
import { createGlobalSerialQueue, writeJsonAtomic } from "@/lib/json-store";
import { withApiLogging } from "@/lib/logger";

const DRAFT_FILE = getWorkbenchDataDir("workbench-draft.json");
const MAX_DRAFT_BYTES = 30 * 1024 * 1024;
const serializeDraftWrite = createGlobalSerialQueue("workbench-draft");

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
    await serializeDraftWrite(() => writeJsonAtomic(DRAFT_FILE, body.draft, false));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "保存草稿失败" },
      { status: 400 }
    );
  }
});

export const DELETE = withApiLogging("draft/delete", async () => {
  await serializeDraftWrite(() => fs.unlink(DRAFT_FILE).catch(() => {}));
  return NextResponse.json({ ok: true });
});
