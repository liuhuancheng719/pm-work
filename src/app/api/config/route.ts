import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { isAgentInstalled } from "@/lib/agents";
import { withApiLogging } from "@/lib/logger";
import { getPrdHistoryRecord, listPrdHistory } from "@/lib/prd-history";
import { syncSuspendedRequirements } from "@/lib/requirement-pool";
import { storeCompletedRequirement } from "@/lib/requirement-storage";
import { maskApiKey, readConfig, toPublicDingtalkMcp, toPublicHelpdeskConfig, toPublicMcpServer, updateConfig } from "@/lib/storage";
import type { PublicWorkbenchConfig, RequirementStorageSyncResult, WorkbenchConfig } from "@/types/workbench";

function toPublicConfig(config: WorkbenchConfig): PublicWorkbenchConfig {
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

async function validateOptionalDir(rawPath: unknown, label: string): Promise<string | undefined> {
  if (rawPath === undefined) return undefined;
  if (typeof rawPath !== "string") {
    throw new Error(`${label}格式无效`);
  }
  const trimmed = rawPath.trim();
  if (!trimmed) return "";
  const resolved = path.resolve(trimmed);
  try {
    const stat = await fs.stat(resolved);
    if (!stat.isDirectory()) {
      throw new Error(`${label}不是有效的文件夹`);
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("不是有效的文件夹")) {
      throw err;
    }
    throw new Error(`${label}不存在或无法访问`);
  }
  return resolved;
}

export const GET = withApiLogging("config", async () => {
  const config = await readConfig();
  return NextResponse.json(toPublicConfig(config));
});

async function syncRequirementStorage(rootDir: string): Promise<RequirementStorageSyncResult> {
  const result: RequirementStorageSyncResult = { suspended: 0, completed: 0, failures: [] };
  const reportFailure = (title: string, err: unknown, id?: string) => {
    result.failures.push({ id, title, error: err instanceof Error ? err.message : String(err) });
  };

  try {
    const suspended = await syncSuspendedRequirements(rootDir);
    result.suspended = suspended.suspended;
    result.failures.push(...suspended.failures);
  } catch (err) {
    reportFailure("读取需求池", err);
  }

  try {
    for (const item of await listPrdHistory(true)) {
      if (item.completed !== true) continue;
      try {
        const record = await getPrdHistoryRecord(item.id);
        if (!record || record.id !== item.id) throw new Error("无法读取历史 PRD");
        if (record.completed !== true) continue;
        await storeCompletedRequirement(
          rootDir,
          item.id,
          record.prdMarkdown,
          record.title
        );
        result.completed++;
      } catch (err) {
        reportFailure(item.title, err, item.id);
      }
    }
  } catch (err) {
    reportFailure("读取历史 PRD 列表", err);
  }

  return result;
}

export const POST = withApiLogging("config", async (req: Request) => {
  try {
    const body = (await req.json()) as Partial<WorkbenchConfig> & { clearHelpdeskApiKey?: boolean };
    const nextLocalKnowledgeDir = await validateOptionalDir(
      body?.localKnowledgeDir,
      "本地知识库目录"
    );
    const nextPrdArchiveDir = await validateOptionalDir(
      body?.prdArchiveDir,
      "PRD 沉淀目录"
    );
    const nextRequirementStorageDir = await validateOptionalDir(
      body?.requirementStorageDir,
      "需求本地存放目录"
    );
    const helpdeskPatch: Partial<WorkbenchConfig> = {};
    for (const field of [
      "helpdeskPmName", "helpdeskPmId", "helpdeskStatusFilter",
      "helpdeskModuleFilter", "helpdeskMcpUrl",
    ] as const) {
      const value = body?.[field];
      if (value === undefined) continue;
      if (typeof value !== "string") throw new Error(`${field} 格式无效`);
      helpdeskPatch[field] = value.trim();
    }
    if (body?.clearHelpdeskApiKey === true) {
      helpdeskPatch.helpdeskApiKey = "";
    } else if (typeof body?.helpdeskApiKey === "string" && body.helpdeskApiKey.trim()) {
      helpdeskPatch.helpdeskApiKey = body.helpdeskApiKey.trim();
    }
    const updated = await updateConfig((current) => ({
      ...current,
      ...helpdeskPatch,
      ...(typeof body?.intakeEnabled === "boolean"
        ? { intakeEnabled: body.intakeEnabled }
        : {}),
      ...(typeof body?.lastSeenAppVersion === "string"
        ? { lastSeenAppVersion: body.lastSeenAppVersion.trim().slice(0, 40) }
        : {}),
      recentCodeDirs: Array.isArray(body?.recentCodeDirs)
        ? body.recentCodeDirs.filter((dir): dir is string => typeof dir === "string")
        : current.recentCodeDirs,
      localKnowledgeDir: nextLocalKnowledgeDir ?? current.localKnowledgeDir,
      prdArchiveDir: nextPrdArchiveDir ?? current.prdArchiveDir,
      requirementStorageDir: nextRequirementStorageDir ?? current.requirementStorageDir,
    }));
    const publicConfig = toPublicConfig(updated);
    if (nextRequirementStorageDir) {
      const requirementStorageSync = await syncRequirementStorage(nextRequirementStorageDir);
      return NextResponse.json({ ...publicConfig, requirementStorageSync });
    }
    return NextResponse.json(publicConfig);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "保存配置失败" },
      { status: 400 }
    );
  }
});
