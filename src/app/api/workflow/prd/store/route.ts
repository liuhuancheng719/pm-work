import { NextResponse } from "next/server";
import { withApiLogging } from "@/lib/logger";
import { getPrdHistoryRecord } from "@/lib/prd-history";
import { storeCompletedRequirement } from "@/lib/requirement-storage";
import { readConfig } from "@/lib/storage";

export const POST = withApiLogging("workflow/prd/store", async (req: Request) => {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求必须使用 JSON 格式" }, { status: 415 });
  }

  try {
    const { requirementStorageDir } = await readConfig();
    if (!requirementStorageDir) {
      return NextResponse.json(
        { error: "请先在「设置 → 知识库」中配置需求本地存放目录" },
        { status: 400 }
      );
    }

    const body = (await req.json()) as { historyId?: string };
    const record = await getPrdHistoryRecord(body?.historyId ?? "");
    if (!record) {
      return NextResponse.json({ error: "找不到要保存的历史 PRD" }, { status: 404 });
    }
    const saved = await storeCompletedRequirement(
      requirementStorageDir,
      record.id,
      record.prdMarkdown,
      record.title
    );
    return NextResponse.json(saved);
  } catch (err) {
    const message = err instanceof Error ? err.message : "请检查目录是否可写";
    return NextResponse.json({ error: `保存至「已完结」失败：${message}` }, { status: 500 });
  }
});
