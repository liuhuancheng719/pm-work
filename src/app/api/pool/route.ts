import { NextResponse } from "next/server";
import { syncIntakeTicketFromWorkbench } from "@/lib/intake";
import { withApiLogging } from "@/lib/logger";
import {
  listRequirementPool,
  upsertRequirementPoolRecord,
} from "@/lib/requirement-pool";
import type {
  RequirementPoolStatus,
  WorkflowState,
  WorkflowStep,
} from "@/types/workbench";

export const GET = withApiLogging("pool", async () => {
  const items = await listRequirementPool();
  return NextResponse.json({ items });
});

export const POST = withApiLogging("pool", async (req: Request) => {
  try {
    const body = (await req.json()) as {
      id?: string;
      title?: string;
      status?: RequirementPoolStatus;
      snapshot?: WorkflowState | null;
      unlockedSteps?: WorkflowStep[];
    };

    const status: RequirementPoolStatus =
      body?.status === "suspended" ? "suspended" : "pending";
    const title = typeof body?.title === "string" ? body.title.trim() : "";

    if (status === "pending" && !title) {
      return NextResponse.json({ error: "请输入需求标题" }, { status: 400 });
    }
    if (status === "suspended" && (!body?.snapshot || typeof body.snapshot !== "object")) {
      return NextResponse.json({ error: "缺少要挂起的需求进度数据" }, { status: 400 });
    }

    const result = await upsertRequirementPoolRecord({
      id: typeof body.id === "string" ? body.id : undefined,
      intakeTicketId:
        typeof body.snapshot?.intakeTicketId === "string"
          ? body.snapshot.intakeTicketId
          : undefined,
      title,
      status,
      snapshot: status === "suspended" ? body.snapshot : null,
      unlockedSteps: Array.isArray(body.unlockedSteps) ? body.unlockedSteps : undefined,
    });

    if (status === "suspended") {
      await syncIntakeTicketFromWorkbench({
        poolId: result.meta.id,
        intakeTicketId: result.meta.intakeTicketId,
        status: "suspended",
      }).catch(() => false);
    }

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "保存需求池失败" },
      { status: 400 }
    );
  }
});
