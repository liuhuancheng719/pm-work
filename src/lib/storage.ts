import fs from "fs/promises";
import path from "path";
import { getWorkbenchDataDir } from "@/lib/data-dir";
import type {
  AgentCliId,
  AgentPreference,
  AgentReasoningEffort,
  WorkbenchConfig,
} from "@/types/workbench";

const VALID_AGENT_IDS = new Set<AgentCliId>([
  "codex",
  "qoderclicn",
  "qodercli",
  "antigravity",
  "codebuddy",
]);

const VALID_EFFORTS = new Set<AgentReasoningEffort>([
  "",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
]);

function normalizeSelectedAgentId(value: unknown): AgentCliId | "" {
  if (typeof value === "string" && VALID_AGENT_IDS.has(value as AgentCliId)) {
    return value as AgentCliId;
  }
  return "";
}

function normalizeEffort(value: unknown): AgentReasoningEffort {
  if (typeof value === "string" && VALID_EFFORTS.has(value as AgentReasoningEffort)) {
    return value as AgentReasoningEffort;
  }
  return "";
}

function normalizeAgentPreferences(
  value: unknown
): Partial<Record<AgentCliId, AgentPreference>> {
  if (!value || typeof value !== "object") return {};
  const result: Partial<Record<AgentCliId, AgentPreference>> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!VALID_AGENT_IDS.has(key as AgentCliId)) continue;
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const model = typeof rec.model === "string" ? rec.model.trim().slice(0, 120) : "";
    const effort = normalizeEffort(rec.effort);
    if (model || effort) {
      result[key as AgentCliId] = { model, effort };
    }
  }
  return result;
}

const DATA_DIR = getWorkbenchDataDir();
const CONFIG_FILE = path.join(DATA_DIR, "config.json");

function createDefaultConfig(): WorkbenchConfig {
  return {
    recentCodeDirs: [],
    knowledgeSpaceId: "",
    knowledgeApiKey: "",
    knowledgeRepoCount: 0,
    localKnowledgeDir: "",
    prdArchiveDir: "",
    selectedAgentId: "",
    agentPreferences: {},
  };
}

export function maskApiKey(key: string): string {
  const clean = key.trim();
  if (!clean) return "";
  if (clean.length <= 10) return `${clean.slice(0, 3)}…`;
  return `${clean.slice(0, 7)}…${clean.slice(-4)}`;
}

function normalizeRecentCodeDirs(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

async function ensureDataDir() {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await ensureDataDir();
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fs.writeFile(tempPath, JSON.stringify(data, null, 2), "utf-8");
    await fs.rename(tempPath, filePath);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => {});
    throw err;
  }
}

export async function readConfig(): Promise<WorkbenchConfig> {
  await ensureDataDir();
  const defaults = createDefaultConfig();
  try {
    const raw = await fs.readFile(CONFIG_FILE, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return defaults;
    }
    const record = parsed as Record<string, unknown>;
    return {
      recentCodeDirs: normalizeRecentCodeDirs(record.recentCodeDirs),
      knowledgeSpaceId:
        typeof record.knowledgeSpaceId === "string" ? record.knowledgeSpaceId.trim() : "",
      knowledgeApiKey:
        typeof record.knowledgeApiKey === "string" ? record.knowledgeApiKey.trim() : "",
      knowledgeRepoCount:
        typeof record.knowledgeRepoCount === "number" &&
        Number.isFinite(record.knowledgeRepoCount)
          ? Math.max(0, Math.floor(record.knowledgeRepoCount))
          : 0,
      localKnowledgeDir:
        typeof record.localKnowledgeDir === "string" ? record.localKnowledgeDir.trim() : "",
      prdArchiveDir:
        typeof record.prdArchiveDir === "string" ? record.prdArchiveDir.trim() : "",
      selectedAgentId: normalizeSelectedAgentId(record.selectedAgentId),
      agentPreferences: normalizeAgentPreferences(record.agentPreferences),
    };
  } catch {
    return defaults;
  }
}

export async function writeConfig(config: WorkbenchConfig): Promise<void> {
  const sanitized: WorkbenchConfig = {
    recentCodeDirs: normalizeRecentCodeDirs(config.recentCodeDirs),
    knowledgeSpaceId:
      typeof config.knowledgeSpaceId === "string" ? config.knowledgeSpaceId.trim() : "",
    knowledgeApiKey:
      typeof config.knowledgeApiKey === "string" ? config.knowledgeApiKey.trim() : "",
    knowledgeRepoCount:
      typeof config.knowledgeRepoCount === "number" &&
      Number.isFinite(config.knowledgeRepoCount)
        ? Math.max(0, Math.floor(config.knowledgeRepoCount))
        : 0,
    localKnowledgeDir:
      typeof config.localKnowledgeDir === "string" ? config.localKnowledgeDir.trim() : "",
    prdArchiveDir:
      typeof config.prdArchiveDir === "string" ? config.prdArchiveDir.trim() : "",
    selectedAgentId: normalizeSelectedAgentId(config.selectedAgentId),
    agentPreferences: normalizeAgentPreferences(config.agentPreferences),
  };
  await writeJsonAtomic(CONFIG_FILE, sanitized);
}
