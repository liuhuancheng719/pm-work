import { NextResponse } from "next/server";
import { searchKnowledgeMatches } from "@/lib/knowledge-mcp";
import { withApiLogging } from "@/lib/logger";
import { readConfig } from "@/lib/storage";

export const POST = withApiLogging("workflow/analyze-code", async (req: Request) => {
  try {
    const body = (await req.json()) as {
      requirement?: string;
    };

    if (!body.requirement?.trim()) {
      return NextResponse.json({ error: "请先输入需求内容" }, { status: 400 });
    }

    const config = await readConfig();
    const spaceId = config.knowledgeSpaceId?.trim() || "";
    const apiKey = config.knowledgeApiKey?.trim() || "";
    if (!spaceId || !apiKey) {
      return NextResponse.json(
        { error: "请先在设置中填写 Space-Id 与 API-Key 并完成代码助手对接" },
        { status: 400 }
      );
    }

    const matches = await searchKnowledgeMatches(apiKey, spaceId, body.requirement);
    return NextResponse.json({ matches });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "知识库代码检索失败" },
      { status: 500 }
    );
  }
});
