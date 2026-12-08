import { NextResponse } from "next/server";
import { withApiLogging } from "@/lib/logger";
import {
  ensureInboundMcpConfig,
  generateInboundMcpToken,
  readConfig,
  writeConfig,
} from "@/lib/storage";

export const GET = withApiLogging("mcp/inbound", async () => {
  const config = await ensureInboundMcpConfig();
  return NextResponse.json(config);
});

export const POST = withApiLogging("mcp/inbound", async (req: Request) => {
  try {
    const body = (await req.json()) as {
      enabled?: boolean;
      action?: "rotate";
    };

    const { enabled: currentEnabled, token: currentToken } = await ensureInboundMcpConfig();
    const current = await readConfig();

    const nextEnabled =
      typeof body?.enabled === "boolean" ? body.enabled : currentEnabled;
    const nextToken =
      body?.action === "rotate" ? generateInboundMcpToken() : currentToken;

    await writeConfig({
      ...current,
      inboundMcpEnabled: nextEnabled,
      inboundMcpToken: nextToken,
    });

    return NextResponse.json({
      enabled: nextEnabled,
      token: nextToken,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "更新对外 MCP 配置失败" },
      { status: 400 }
    );
  }
});
