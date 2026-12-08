import { NextResponse } from "next/server";
import { withApiLogging } from "@/lib/logger";
import { queryMcpServer } from "@/lib/mcp-client";
import { readConfig } from "@/lib/storage";
import type { CodeMatchItem } from "@/types/workbench";

export const POST = withApiLogging("workflow/analyze-code", async (req: Request) => {
  try {
    const body = (await req.json()) as {
      requirement?: string;
      mcpIds?: string[];
    };

    if (!body.requirement?.trim()) {
      return NextResponse.json({ error: "请先输入需求内容" }, { status: 400 });
    }

    const config = await readConfig();
    const allServers = config.mcpServers ?? [];
    const requestedIds = Array.isArray(body.mcpIds)
      ? body.mcpIds.filter((id): id is string => typeof id === "string" && Boolean(id.trim()))
      : null;

    const targetServers = requestedIds
      ? allServers.filter((s) => requestedIds.includes(s.id))
      : allServers;

    if (targetServers.length === 0) {
      return NextResponse.json(
        { error: "请先在「设置 → MCP」中添加并校验至少一个 MCP 服务" },
        { status: 400 }
      );
    }

    const settled = await Promise.allSettled(
      targetServers.map((server) => queryMcpServer(server, body.requirement!))
    );

    const matches: CodeMatchItem[] = [];
    const errors: string[] = [];
    settled.forEach((res, idx) => {
      if (res.status === "fulfilled") {
        matches.push(...res.value);
      } else {
        const name = targetServers[idx]?.name || "MCP";
        const msg = res.reason instanceof Error ? res.reason.message : "检索失败";
        errors.push(`${name}：${msg}`);
      }
    });

    if (matches.length === 0 && errors.length === targetServers.length) {
      return NextResponse.json({ error: errors.join("；") }, { status: 500 });
    }

    return NextResponse.json({ matches, warnings: errors });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "MCP 检索失败" },
      { status: 500 }
    );
  }
});
