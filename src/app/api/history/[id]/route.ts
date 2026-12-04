import { NextResponse } from "next/server";
import { withApiLogging } from "@/lib/logger";
import {
  deletePrdHistoryRecord,
  getPrdHistoryRecord,
  isValidHistoryId,
} from "@/lib/prd-history";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: Request, context: RouteContext) {
  return withApiLogging("history/detail", async () => {
    const { id } = await context.params;
    if (!isValidHistoryId(id)) {
      return NextResponse.json({ error: "无效的历史记录 ID" }, { status: 400 });
    }
    const record = await getPrdHistoryRecord(id);
    if (!record) {
      return NextResponse.json({ error: "未找到该历史文档" }, { status: 404 });
    }
    return NextResponse.json({ record });
  })(req);
}

export async function DELETE(req: Request, context: RouteContext) {
  return withApiLogging("history/delete", async () => {
    const { id } = await context.params;
    if (!isValidHistoryId(id)) {
      return NextResponse.json({ error: "无效的历史记录 ID" }, { status: 400 });
    }
    const deleted = await deletePrdHistoryRecord(id);
    if (!deleted) {
      return NextResponse.json({ error: "未找到该历史文档" }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id });
  })(req);
}
