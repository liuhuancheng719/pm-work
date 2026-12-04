import { NextResponse } from "next/server";
import { withApiLogging } from "@/lib/logger";
import { capturePrototypeStates } from "@/lib/prototype-capture";

export const POST = withApiLogging("workflow/prototype-capture", async (req: Request) => {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求必须使用 JSON 格式" }, { status: 415 });
  }

  try {
    const { html } = (await req.json()) as { html?: string };
    if (typeof html !== "string" || !html.trim()) {
      return NextResponse.json({ error: "当前没有可截屏的原型 HTML" }, { status: 400 });
    }
    const { captures, warning } = await capturePrototypeStates(html);
    return NextResponse.json({ captures, captureWarning: warning });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "自动截屏失败" },
      { status: 500 }
    );
  }
});
