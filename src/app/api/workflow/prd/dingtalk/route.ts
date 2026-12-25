import { NextResponse } from "next/server";
import { importMarkdownToDingtalk } from "@/lib/dingtalk-mcp";
import type { DingtalkImportImageInput } from "@/lib/dingtalk-skill";
import { withApiLogging } from "@/lib/logger";
import { readConfig } from "@/lib/storage";

export const maxDuration = 180;

export const POST = withApiLogging("workflow/prd/dingtalk", async (req: Request) => {
  try {
    const body = (await req.json()) as {
      title?: string;
      markdown?: string;
      parentId?: string;
      titleSuffix?: string;
      images?: DingtalkImportImageInput[];
    };

    const markdown = typeof body?.markdown === "string" ? body.markdown : "";
    const title = typeof body?.title === "string" ? body.title : "";
    const parentId = typeof body?.parentId === "string" ? body.parentId : undefined;
    const titleSuffix = typeof body?.titleSuffix === "string" ? body.titleSuffix : undefined;
    const images = Array.isArray(body?.images) ? body.images : [];

    if (!markdown.trim()) {
      return NextResponse.json({ error: "当前没有可导入的 PRD 内容" }, { status: 400 });
    }

    const config = await readConfig();
    if (!config.dingtalkMcp) {
      return NextResponse.json(
        { error: "尚未配置钉钉文档 MCP，请先在「设置 → 工作台 → 钉钉文档」中完成配置" },
        { status: 400 }
      );
    }

    const result = await importMarkdownToDingtalk(config.dingtalkMcp, {
      title,
      markdown,
      parentId,
      titleSuffix,
      images,
    });

    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "导入钉钉文档失败" },
      { status: 400 }
    );
  }
});
