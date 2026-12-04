import { NextResponse } from "next/server";
import { archivePrdToDirectory } from "@/lib/local-knowledge";
import { withApiLogging } from "@/lib/logger";
import { readConfig } from "@/lib/storage";

export const POST = withApiLogging("workflow/prd/archive", async (req: Request) => {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求必须使用 JSON 格式" }, { status: 415 });
  }

  try {
    const body = (await req.json()) as {
      title?: string;
      prdMarkdown?: string;
    };

    const prdMarkdown = typeof body.prdMarkdown === "string" ? body.prdMarkdown.trim() : "";
    if (!prdMarkdown) {
      return NextResponse.json({ error: "当前没有可沉淀的 PRD 内容" }, { status: 400 });
    }

    const config = await readConfig();
    const prdArchiveDir = config.prdArchiveDir?.trim() || "";
    if (!prdArchiveDir) {
      return NextResponse.json(
        { error: "请先在「设置 → 知识库」中配置 PRD 沉淀目录" },
        { status: 400 }
      );
    }

    const saved = await archivePrdToDirectory(
      prdArchiveDir,
      typeof body.title === "string" ? body.title : "",
      prdMarkdown
    );
    return NextResponse.json(saved);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "PRD 沉淀失败" },
      { status: 500 }
    );
  }
});
