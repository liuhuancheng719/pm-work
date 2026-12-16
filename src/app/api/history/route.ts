import { NextResponse } from "next/server";
import { withApiLogging } from "@/lib/logger";
import { listPrdHistory, upsertPrdHistoryRecord } from "@/lib/prd-history";
import type { AvailableMarker } from "@/types/workbench";

export const GET = withApiLogging("history", async () => {
  const items = await listPrdHistory();
  return NextResponse.json({ items });
});

export const POST = withApiLogging("history", async (req: Request) => {
  try {
    const body = (await req.json()) as {
      id?: string;
      title?: string;
      prdMarkdown?: string;
      markers?: AvailableMarker[];
      completed?: boolean;
    };

    if (typeof body?.prdMarkdown !== "string" || !body.prdMarkdown.trim()) {
      return NextResponse.json({ error: "PRD 文档内容不能为空" }, { status: 400 });
    }

    const result = await upsertPrdHistoryRecord({
      id: typeof body.id === "string" ? body.id : undefined,
      title: typeof body.title === "string" ? body.title : "",
      prdMarkdown: body.prdMarkdown,
      markers: Array.isArray(body.markers) ? body.markers : [],
      completed: typeof body.completed === "boolean" ? body.completed : undefined,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "保存历史记录失败" },
      { status: 400 }
    );
  }
});
