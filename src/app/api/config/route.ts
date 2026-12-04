import fs from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { isAgentInstalled } from "@/lib/agents";
import { withApiLogging } from "@/lib/logger";
import { maskApiKey, readConfig, writeConfig } from "@/lib/storage";
import type { PublicWorkbenchConfig, WorkbenchConfig } from "@/types/workbench";

function toPublicConfig(config: WorkbenchConfig): PublicWorkbenchConfig {
  const spaceId = config.knowledgeSpaceId?.trim() || "";
  const key = config.knowledgeApiKey?.trim() || "";
  const connected = Boolean(spaceId && key);
  const selectedAgentId = config.selectedAgentId || "";
  return {
    knowledgeConnected: connected,
    knowledgeSpaceId: connected ? spaceId : "",
    knowledgeApiKeyMasked: connected ? maskApiKey(key) : "",
    knowledgeRepoCount: connected ? config.knowledgeRepoCount ?? 0 : 0,
    localKnowledgeDir: config.localKnowledgeDir?.trim() || "",
    prdArchiveDir: config.prdArchiveDir?.trim() || "",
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

export const POST = withApiLogging("config", async (req: Request) => {
  try {
    const body = (await req.json()) as Partial<WorkbenchConfig>;
    const current = await readConfig();
    const nextLocalKnowledgeDir = await validateOptionalDir(
      body?.localKnowledgeDir,
      "本地知识库目录"
    );
    const nextPrdArchiveDir = await validateOptionalDir(
      body?.prdArchiveDir,
      "PRD 沉淀目录"
    );
    const updated: WorkbenchConfig = {
      ...current,
      recentCodeDirs: Array.isArray(body?.recentCodeDirs)
        ? body.recentCodeDirs.filter((dir): dir is string => typeof dir === "string")
        : current.recentCodeDirs,
      localKnowledgeDir:
        nextLocalKnowledgeDir !== undefined ? nextLocalKnowledgeDir : current.localKnowledgeDir,
      prdArchiveDir:
        nextPrdArchiveDir !== undefined ? nextPrdArchiveDir : current.prdArchiveDir,
    };
    await writeConfig(updated);
    return NextResponse.json(toPublicConfig(updated));
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "保存配置失败" },
      { status: 400 }
    );
  }
});
