import { NextResponse } from "next/server";
import { withApiLogging } from "@/lib/logger";
import {
  deleteRequirementPoolRecord,
  getRequirementPoolRecord,
  isValidPoolId,
} from "@/lib/requirement-pool";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(req: Request, context: RouteContext) {
  return withApiLogging("pool/detail", async () => {
    const { id } = await context.params;
    if (!isValidPoolId(id)) {
      return NextResponse.json({ error: "无效的需求池记录 ID" }, { status: 400 });
    }
    const record = await getRequirementPoolRecord(id);
    if (!record) {
      return NextResponse.json({ error: "未找到该需求池记录" }, { status: 404 });
    }
    return NextResponse.json({ record });
  })(req);
}

export async function DELETE(req: Request, context: RouteContext) {
  return withApiLogging("pool/delete", async () => {
    const { id } = await context.params;
    if (!isValidPoolId(id)) {
      return NextResponse.json({ error: "无效的需求池记录 ID" }, { status: 400 });
    }
    const deleted = await deleteRequirementPoolRecord(id);
    if (!deleted) {
      return NextResponse.json({ error: "未找到该需求池记录" }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id });
  })(req);
}
