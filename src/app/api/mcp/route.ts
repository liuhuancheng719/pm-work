import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { isAgentInstalled } from "@/lib/agents";
import { withApiLogging } from "@/lib/logger";
import { parseMcpConfigJson, verifyMcpConnection } from "@/lib/mcp-client";
import { maskApiKey, readConfig, toPublicDingtalkMcp, toPublicHelpdeskConfig, toPublicMcpServer, writeConfig } from "@/lib/storage";
import type { McpServerConfig, PublicWorkbenchConfig, WorkbenchConfig } from "@/types/workbench";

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

export const POST = withApiLogging("mcp/save", async (req: Request) => {
  try {
    const body = (await req.json()) as {
      id?: string;
      name?: string;
      rawConfig?: string;
      action?: "verify";
    };

    const current = await readConfig();
    if (!isAgentInstalled(current.selectedAgentId)) {
      return NextResponse.json(
        { error: "请先在设置中绑定已安装的 AI 代理 CLI，再配置 MCP" },
        { status: 400 }
      );
    }

    const existingList = current.mcpServers ?? [];
    const targetId = typeof body?.id === "string" ? body.id.trim() : "";
    const existing = targetId ? existingList.find((item) => item.id === targetId) : undefined;

    if (body?.action === "verify") {
      if (!existing) {
        return NextResponse.json({ error: "未找到对应的 MCP 配置" }, { status: 404 });
      }
      const { toolNames, toolCount } = await verifyMcpConnection({
        suggestedName: existing.name,
        transport: existing.transport,
        url: existing.url,
        headers: existing.headers,
        command: existing.command,
        args: existing.args,
        env: existing.env,
      });
      const updatedItem: McpServerConfig = {
        ...existing,
        toolNames,
        toolCount,
        connectedAt: new Date().toISOString(),
      };
      const nextList = existingList.map((item) => (item.id === existing.id ? updatedItem : item));
      const updatedConfig: WorkbenchConfig = { ...current, mcpServers: nextList };
      await writeConfig(updatedConfig);
      return NextResponse.json({
        ...buildPublicConfig(updatedConfig),
        verifiedServer: toPublicMcpServer(updatedItem),
      });
    }

    const rawConfig = typeof body?.rawConfig === "string" ? body.rawConfig.trim() : "";
    let parsed;
    let finalRawConfig = rawConfig;

    if (!rawConfig && existing) {
      parsed = {
        suggestedName: existing.name,
        transport: existing.transport,
        url: existing.url,
        headers: existing.headers,
        command: existing.command,
        args: existing.args,
        env: existing.env,
      };
      finalRawConfig = existing.rawConfig;
    } else {
      parsed = parseMcpConfigJson(rawConfig);
    }

    const customName =
      (typeof body?.name === "string" ? body.name.trim() : "") || parsed.suggestedName;
    if (!customName) {
      return NextResponse.json({ error: "请填写 MCP 名称" }, { status: 400 });
    }
    if (customName.length > 60) {
      return NextResponse.json({ error: "MCP 名称不能超过 60 个字符" }, { status: 400 });
    }

    const duplicate = existingList.find(
      (item) => item.id !== existing?.id && item.name.toLowerCase() === customName.toLowerCase()
    );
    if (duplicate) {
      return NextResponse.json(
        { error: `已存在名为「${customName}」的 MCP，请使用其他名称` },
        { status: 400 }
      );
    }

    const { toolNames, toolCount } = await verifyMcpConnection(parsed);

    const savedItem: McpServerConfig = {
      id: existing?.id || `mcp-${randomUUID().slice(0, 8)}`,
      name: customName,
      rawConfig: finalRawConfig,
      transport: parsed.transport,
      url: parsed.url,
      headers: parsed.headers,
      command: parsed.command,
      args: parsed.args,
      env: parsed.env,
      toolNames,
      toolCount,
      connectedAt: new Date().toISOString(),
    };

    const nextList = existing
      ? existingList.map((item) => (item.id === existing.id ? savedItem : item))
      : [...existingList, savedItem];

    const updatedConfig: WorkbenchConfig = {
      ...current,
      mcpServers: nextList,
    };
    await writeConfig(updatedConfig);

    return NextResponse.json({
      ...buildPublicConfig(updatedConfig),
      verifiedServer: toPublicMcpServer(savedItem),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "MCP 连接校验失败" },
      { status: 400 }
    );
  }
});

export const DELETE = withApiLogging("mcp/delete", async (req: Request) => {
  try {
    const url = new URL(req.url);
    let id = url.searchParams.get("id")?.trim() || "";
    if (!id) {
      const body = (await req.json().catch(() => ({}))) as { id?: string };
      id = typeof body?.id === "string" ? body.id.trim() : "";
    }
    if (!id) {
      return NextResponse.json({ error: "缺少要删除的 MCP ID" }, { status: 400 });
    }

    const current = await readConfig();
    const existingList = current.mcpServers ?? [];
    const nextList = existingList.filter((item) => item.id !== id);
    const updatedConfig: WorkbenchConfig = {
      ...current,
      mcpServers: nextList,
      // Clear legacy fields if deleting the migrated legacy entry
      ...(id === "legacy-knowledge-mcp"
        ? { knowledgeSpaceId: "", knowledgeApiKey: "", knowledgeRepoCount: 0 }
        : {}),
    };
    await writeConfig(updatedConfig);
    return NextResponse.json(buildPublicConfig(updatedConfig));
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "删除 MCP 配置失败" },
      { status: 400 }
    );
  }
});
