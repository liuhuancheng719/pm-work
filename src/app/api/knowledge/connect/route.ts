import { NextResponse } from "next/server";
import { isAgentInstalled } from "@/lib/agents";
import { verifyKnowledgeMcpConnection } from "@/lib/knowledge-mcp";
import { withApiLogging } from "@/lib/logger";
import { maskApiKey, readConfig, toPublicDingtalkMcp, toPublicHelpdeskConfig, toPublicMcpServer, writeConfig } from "@/lib/storage";
import type { PublicWorkbenchConfig } from "@/types/workbench";

export const POST = withApiLogging("knowledge/connect", async (req: Request) => {
  try {
    const body = (await req.json()) as { spaceId?: string; apiKey?: string };
    const spaceId = typeof body?.spaceId === "string" ? body.spaceId.trim() : "";
    const apiKey = typeof body?.apiKey === "string" ? body.apiKey.trim() : "";
    if (!spaceId) {
      return NextResponse.json({ error: "请输入 Space-Id" }, { status: 400 });
    }
    if (!apiKey) {
      return NextResponse.json({ error: "请输入 API-Key" }, { status: 400 });
    }

    const current = await readConfig();
    if (!isAgentInstalled(current.selectedAgentId)) {
      return NextResponse.json(
        { error: "请先在设置中绑定已安装的 AI 代理 CLI，再对接代码助手" },
        { status: 400 }
      );
    }

    const { repoCount } = await verifyKnowledgeMcpConnection(apiKey, spaceId);
    await writeConfig({
      ...current,
      knowledgeSpaceId: spaceId,
      knowledgeApiKey: apiKey,
      knowledgeRepoCount: repoCount,
    });

    const selectedAgentId = current.selectedAgentId || "";
    const result: PublicWorkbenchConfig = {
      ...toPublicHelpdeskConfig(current),
      mcpServers: (current.mcpServers ?? []).map(toPublicMcpServer),
      dingtalkMcp: toPublicDingtalkMcp(current.dingtalkMcp),
      knowledgeConnected: true,
      knowledgeSpaceId: spaceId,
      knowledgeApiKeyMasked: maskApiKey(apiKey),
      knowledgeRepoCount: repoCount,
      knowledgeBases: current.knowledgeBases ?? [],
      localKnowledgeDir: current.localKnowledgeDir?.trim() || "",
      prdArchiveDir: current.prdArchiveDir?.trim() || "",
      requirementStorageDir: current.requirementStorageDir?.trim() || "",
      selectedAgentId,
      agentReady: isAgentInstalled(selectedAgentId),
    };
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "知识库对接校验失败" },
      { status: 400 }
    );
  }
});

export const DELETE = withApiLogging("knowledge/disconnect", async () => {
  const current = await readConfig();
  await writeConfig({
    ...current,
    knowledgeSpaceId: "",
    knowledgeApiKey: "",
    knowledgeRepoCount: 0,
  });
  const selectedAgentId = current.selectedAgentId || "";
  const result: PublicWorkbenchConfig = {
    ...toPublicHelpdeskConfig(current),
    mcpServers: (current.mcpServers ?? []).map(toPublicMcpServer),
    dingtalkMcp: toPublicDingtalkMcp(current.dingtalkMcp),
    knowledgeConnected: false,
    knowledgeSpaceId: "",
    knowledgeApiKeyMasked: "",
    knowledgeRepoCount: 0,
    knowledgeBases: current.knowledgeBases ?? [],
    localKnowledgeDir: current.localKnowledgeDir?.trim() || "",
    prdArchiveDir: current.prdArchiveDir?.trim() || "",
    requirementStorageDir: current.requirementStorageDir?.trim() || "",
    selectedAgentId,
    agentReady: isAgentInstalled(selectedAgentId),
  };
  return NextResponse.json(result);
});
