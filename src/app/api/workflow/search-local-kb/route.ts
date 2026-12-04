import { NextResponse } from "next/server";
import { searchLocalKnowledgeBase } from "@/lib/local-knowledge";
import { withApiLogging } from "@/lib/logger";
import { readConfig } from "@/lib/storage";

export const POST = withApiLogging("workflow/search-local-kb", async (req: Request) => {
  try {
    const body = (await req.json()) as {
      title?: string;
      requirement?: string;
    };

    const query = [body.title?.trim(), body.requirement?.trim()].filter(Boolean).join("\n");
    if (!query) {
      return NextResponse.json({ error: "请先输入需求内容" }, { status: 400 });
    }

    const config = await readConfig();
    const localKnowledgeDir = config.localKnowledgeDir?.trim() || "";
    if (!localKnowledgeDir) {
      return NextResponse.json(
        { error: "请先在「设置 → 知识库」中选择本地知识库目录" },
        { status: 400 }
      );
    }

    const matches = await searchLocalKnowledgeBase(localKnowledgeDir, query);
    return NextResponse.json({ matches, dir: localKnowledgeDir });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "本地知识库检索失败" },
      { status: 500 }
    );
  }
});
