import { NextResponse } from "next/server";
import { syncIntakeTicketFromWorkbench } from "@/lib/intake";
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
    if (new URL(req.url).searchParams.get("activate") === "1") {
      await syncIntakeTicketFromWorkbench({
        poolId: record.id,
        intakeTicketId: record.intakeTicketId,
        status: "in_workbench",
      }).catch(() => false);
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
    const searchParams = new URL(req.url).searchParams;
    const isComplete = searchParams.get("reason") === "complete";
    const record = isComplete ? await getRequirementPoolRecord(id) : null;
    const deleted = await deleteRequirementPoolRecord(id);
    if (isComplete) {
      await syncIntakeTicketFromWorkbench({
        poolId: id,
        intakeTicketId:
          record?.intakeTicketId || searchParams.get("intakeTicketId") || undefined,
        status: "completed",
      }).catch(() => false);
    }
    if (!deleted) {
      return NextResponse.json({ error: "未找到该需求池记录" }, { status: 404 });
    }
    return NextResponse.json({ deleted: true, id });
  })(req);
}
