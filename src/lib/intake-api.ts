import { NextResponse } from "next/server";
import { IntakeError } from "@/lib/intake";
import { withApiLogging } from "@/lib/logger";

export function intakePost(scope: string, action: (body: Record<string, unknown>) => Promise<object>) {
  return withApiLogging(`intake/${scope}`, async (req: Request) => {
    try {
      const body = await req.json().catch(() => null);
      if (!body || Array.isArray(body) || typeof body !== "object") throw new IntakeError("请提供 JSON 对象");
      return NextResponse.json({ ok: true, ...await action(body) });
    } catch (err) {
      return NextResponse.json(
        { ok: false, error: err instanceof Error ? err.message : "工单操作失败" },
        { status: err instanceof IntakeError ? err.status : 500 }
      );
    }
  });
}
