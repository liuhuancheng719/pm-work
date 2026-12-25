import { NextResponse } from "next/server";
import { isAgentInstalled } from "@/lib/agents";
import {
  parseDingtalkMcpInput,
  verifyDingtalkMcpConnection,
} from "@/lib/dingtalk-mcp";
import { withApiLogging } from "@/lib/logger";
import {
  maskApiKey,
  readConfig,
  toPublicDingtalkMcp,
  toPublicHelpdeskConfig,
  toPublicMcpServer,
  writeConfig,
} from "@/lib/storage";
import type {
  DingtalkMcpConfig,
  PublicWorkbenchConfig,
  WorkbenchConfig,
} from "@/types/workbench";

function buildPublicConfig(config: WorkbenchConfig): PublicWorkbenchConfig {
  const mcpServers = (config.mcpServers ?? []).map(toPublicMcpServer);
  const spaceId = config.knowledgeSpaceId?.trim() || "";
  const key = config.knowledgeApiKey?.trim() || "";
  const connected = mcpServers.length > 0 || Boolean(spaceId && key);
  const selectedAgentId = config.selectedAgentId || "";
  return {
    ...toPublicHelpdeskConfig(config),
    mcpServers,
    dingtalkMcp: toPublicDingtalkMcp(config.dingtalkMcp),
    knowledgeConnected: connected,
    knowledgeSpaceId: spaceId,
    knowledgeApiKeyMasked: key ? maskApiKey(key) : "",
    knowledgeRepoCount: config.knowledgeRepoCount ?? 0,
    knowledgeBases: config.knowledgeBases ?? [],
    localKnowledgeDir: config.localKnowledgeDir?.trim() || "",
    prdArchiveDir: config.prdArchiveDir?.trim() || "",
    requirementStorageDir: config.requirementStorageDir?.trim() || "",
    selectedAgentId,
    agentReady: isAgentInstalled(selectedAgentId),
  };
}

export const POST = withApiLogging("dingtalk-mcp/save", async (req: Request) => {
  try {
    const body = (await req.json()) as {
      rawConfig?: string;
      toolName?: string;
      targetParentId?: string;
      action?: "verify" | "update-options";
    };

    const current = await readConfig();
    const existing = current.dingtalkMcp ?? null;

    if (body?.action === "verify") {
      if (!existing) {
        return NextResponse.json({ error: "尚未配置钉钉文档 MCP" }, { status: 404 });
      }
      const { toolNames, toolCount, recommendedToolName } = await verifyDingtalkMcpConnection({
        suggestedName: "钉钉文档",
        transport: existing.transport,
        url: existing.url,
        headers: existing.headers,
        command: existing.command,
        args: existing.args,
        env: existing.env,
      });
      const nextToolName =
        existing.toolName && toolNames.includes(existing.toolName)
          ? existing.toolName
          : recommendedToolName;
      const updatedItem: DingtalkMcpConfig = {
        ...existing,
        toolName: nextToolName,
        toolNames,
        toolCount,
        connectedAt: new Date().toISOString(),
      };
      const updatedConfig: WorkbenchConfig = { ...current, dingtalkMcp: updatedItem };
      await writeConfig(updatedConfig);
      return NextResponse.json(buildPublicConfig(updatedConfig));
    }

    if (body?.action === "update-options") {
      if (!existing) {
        return NextResponse.json({ error: "尚未配置钉钉文档 MCP" }, { status: 404 });
      }
      const toolName =
        typeof body.toolName === "string" ? body.toolName.trim().slice(0, 120) : existing.toolName || "";
      const targetParentId =
        typeof body.targetParentId === "string"
          ? body.targetParentId.trim().slice(0, 200)
          : existing.targetParentId || "";
      const updatedItem: DingtalkMcpConfig = {
        ...existing,
        toolName,
        targetParentId,
      };
      const updatedConfig: WorkbenchConfig = { ...current, dingtalkMcp: updatedItem };
      await writeConfig(updatedConfig);
      return NextResponse.json(buildPublicConfig(updatedConfig));
    }

    const rawConfig = typeof body?.rawConfig === "string" ? body.rawConfig.trim() : "";
    if (!rawConfig) {
      return NextResponse.json(
        { error: "请粘贴钉钉 MCP 地址（URL）或 JSON 配置" },
        { status: 400 }
      );
    }

    const parsed = parseDingtalkMcpInput(rawConfig);
    const { toolNames, toolCount, recommendedToolName } = await verifyDingtalkMcpConnection(parsed);

    const requestedTool =
      typeof body?.toolName === "string" && body.toolName.trim()
        ? body.toolName.trim()
        : existing?.toolName && toolNames.includes(existing.toolName)
          ? existing.toolName
          : recommendedToolName;

    const targetParentId =
      typeof body?.targetParentId === "string"
        ? body.targetParentId.trim().slice(0, 200)
        : existing?.targetParentId || "";

    const savedItem: DingtalkMcpConfig = {
      rawConfig,
      transport: parsed.transport,
      url: parsed.url,
      headers: parsed.headers,
      command: parsed.command,
      args: parsed.args,
      env: parsed.env,
      toolName: requestedTool,
      toolNames,
      toolCount,
      targetParentId,
      connectedAt: new Date().toISOString(),
    };

    const updatedConfig: WorkbenchConfig = {
      ...current,
      dingtalkMcp: savedItem,
    };
    await writeConfig(updatedConfig);
    return NextResponse.json(buildPublicConfig(updatedConfig));
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "钉钉 MCP 连接校验失败" },
      { status: 400 }
    );
  }
});

export const DELETE = withApiLogging("dingtalk-mcp/delete", async () => {
  try {
    const current = await readConfig();
    const updatedConfig: WorkbenchConfig = {
      ...current,
      dingtalkMcp: null,
    };
    await writeConfig(updatedConfig);
    return NextResponse.json(buildPublicConfig(updatedConfig));
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "清除钉钉 MCP 配置失败" },
      { status: 400 }
    );
  }
});
