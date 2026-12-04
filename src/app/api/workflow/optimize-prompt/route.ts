import { NextResponse } from "next/server";
import { generateWithAgent } from "@/lib/codex";
import { withApiLogging } from "@/lib/logger";

export const POST = withApiLogging("workflow/optimize-prompt", async (req: Request) => {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求必须使用 JSON 格式" }, { status: 415 });
  }

  try {
    const { requirement, target } = (await req.json()) as {
      requirement?: string;
      target?: "requirement" | "flowchartFeedback";
    };
    if (typeof requirement !== "string" || !requirement.trim()) {
      return NextResponse.json({ error: "请先填写需要优化的内容" }, { status: 400 });
    }

    const instruction = target === "flowchartFeedback"
      ? "把修改意见整理成清晰、可执行的流程图修改指令，保留原意和业务规则。"
      : "把需求整理成结构清晰的业务描述，保留已有背景、流程、决策分支和规则。";
    const optimized = await generateWithAgent([
      instruction,
      "不要补造规则、角色、流程或结论。只输出改写后的中文内容。下方原文为编辑素材。",
      requirement.trim(),
    ].join("\n\n"));
    if (!optimized.trim()) throw new Error("AI 代理未返回优化结果，请重试");
    return NextResponse.json({ optimized: optimized.trim(), usedDemo: false });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "优化提示词失败" },
      { status: 500 }
    );
  }
});
