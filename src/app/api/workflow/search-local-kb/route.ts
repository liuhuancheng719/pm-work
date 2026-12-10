import { NextResponse } from "next/server";
import { searchMultipleKnowledgeBases } from "@/lib/local-knowledge";
import { withApiLogging } from "@/lib/logger";
import { readConfig } from "@/lib/storage";

export const POST = withApiLogging("workflow/search-local-kb", async (req: Request) => {
  try {
    const body = (await req.json()) as {
      title?: string;
      requirement?: string;
      knowledgeBaseIds?: string[];
    };

    const query = [body.title?.trim(), body.requirement?.trim()].filter(Boolean).join("\n");
    if (!query) {
      return NextResponse.json({ error: "请先输入需求内容" }, { status: 400 });
    }

    const config = await readConfig();
    const allKbs = config.knowledgeBases ?? [];
    const requestedIds = Array.isArray(body.knowledgeBaseIds)
      ? body.knowledgeBaseIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      : null;

    const selectedKbs = requestedIds
      ? allKbs.filter((kb) => requestedIds.includes(kb.id))
      : allKbs;

    if (!selectedKbs.length) {
      return NextResponse.json(
        {
          error: requestedIds
            ? "请先勾选要启用的知识库"
            : "请先在「设置 → 知识库」中添加本地或 Git 知识库",
        },
        { status: 400 }
      );
    }

    const matches = await searchMultipleKnowledgeBases(selectedKbs, query);
    const kbKey = `kb:${selectedKbs
      .map((kb) => kb.id)
      .sort()
      .join(",")}`;
    return NextResponse.json({ matches, dir: kbKey });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "知识库检索失败" },
      { status: 500 }
    );
  }
});
