import { NextResponse } from "next/server";
import { syncIntakeTicketFromWorkbench } from "@/lib/intake";
import { withApiLogging } from "@/lib/logger";
import { listPrdHistory, upsertPrdHistoryRecord } from "@/lib/prd-history";
import type { AvailableMarker, WorkflowState, WorkflowStep } from "@/types/workbench";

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
      snapshot?: WorkflowState | null;
      unlockedSteps?: WorkflowStep[];
      poolId?: string;
      intakeTicketId?: string;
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
      snapshot:
        body.snapshot && typeof body.snapshot === "object" && !Array.isArray(body.snapshot)
          ? body.snapshot
          : undefined,
      unlockedSteps: Array.isArray(body.unlockedSteps) ? body.unlockedSteps : undefined,
      intakeTicketId:
        typeof body.intakeTicketId === "string"
          ? body.intakeTicketId
          : typeof body.snapshot?.intakeTicketId === "string"
            ? body.snapshot.intakeTicketId
            : undefined,
    });

    if (body.completed === true) {
      await syncIntakeTicketFromWorkbench({
        poolId:
          typeof body.poolId === "string"
            ? body.poolId
            : typeof body.snapshot?.poolId === "string"
              ? body.snapshot.poolId
              : undefined,
        intakeTicketId: result.meta.intakeTicketId,
        status: "completed",
      }).catch(() => false);
    }

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "保存历史记录失败" },
      { status: 400 }
    );
  }
});
