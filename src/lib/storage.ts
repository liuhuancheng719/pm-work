import crypto from "node:crypto";
import fs from "fs/promises";
import path from "path";
import { getWorkbenchDataDir } from "@/lib/data-dir";
import {
  DEFAULT_HELPDESK_MCP_URL,
  DEFAULT_HELPDESK_STATUS_FILTER,
  LEGACY_LOCAL_KNOWLEDGE_BASE_ID,
} from "@/types/workbench";
import type {
  AgentCliId,
  AgentPreference,
  AgentReasoningEffort,
  DingtalkMcpConfig,
  KnowledgeBaseItem,
  McpServerConfig,
  PublicDingtalkMcpConfig,
  PublicMcpServerConfig,
  WorkbenchConfig,
} from "@/types/workbench";

const VALID_AGENT_IDS = new Set<AgentCliId>([
  "codex",
  "qoderclicn",
  "qodercli",
  "antigravity",
  "codebuddy",
  "gemini",
  "grok",
  "minimax",
  "deepseek",
  "glm",
  "trae",
  "hermes",
  "claude",
  "cursor",
  "opencode",
  "copilot",
  "qwen",
  "kimi",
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

function normalizeStringRecord(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const key = k.trim();
    if (!key || v === undefined || v === null) continue;
    out[key] = typeof v === "string" ? v : String(v);
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizeMcpServers(value: unknown): McpServerConfig[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: McpServerConfig[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id.trim().slice(0, 80) : "";
    const name = typeof rec.name === "string" ? rec.name.trim().slice(0, 60) : "";
    const transport = rec.transport === "stdio" ? "stdio" : rec.transport === "http" ? "http" : null;
    if (!id || !name || !transport || seen.has(id)) continue;
    seen.add(id);

    const url = typeof rec.url === "string" ? rec.url.trim() : undefined;
    const command = typeof rec.command === "string" ? rec.command.trim() : undefined;
    if (transport === "http" && !url) continue;
    if (transport === "stdio" && !command) continue;

    const args = Array.isArray(rec.args)
      ? rec.args.filter((a): a is string => typeof a === "string")
      : undefined;
    const toolNames = Array.isArray(rec.toolNames)
      ? rec.toolNames.filter((t): t is string => typeof t === "string").slice(0, 200)
      : [];
    const toolCount =
      typeof rec.toolCount === "number" && Number.isFinite(rec.toolCount)
        ? Math.max(0, Math.floor(rec.toolCount))
        : toolNames.length;

    result.push({
      id,
      name,
      rawConfig: typeof rec.rawConfig === "string" ? rec.rawConfig : "",
      transport,
      url: transport === "http" ? url : undefined,
      headers: transport === "http" ? normalizeStringRecord(rec.headers) : undefined,
      command: transport === "stdio" ? command : undefined,
      args: transport === "stdio" ? args : undefined,
      env: transport === "stdio" ? normalizeStringRecord(rec.env) : undefined,
      toolNames,
      toolCount,
      connectedAt: typeof rec.connectedAt === "string" ? rec.connectedAt : "",
    });
  }
  return result;
}

export function toPublicMcpServer(server: McpServerConfig): PublicMcpServerConfig {
  const endpointSummary =
    server.transport === "http"
      ? server.url || ""
      : [server.command, ...(server.args ?? [])].filter(Boolean).join(" ");
  return {
    id: server.id,
    name: server.name,
    transport: server.transport,
    endpointSummary,
    toolNames: server.toolNames ?? [],
    toolCount: server.toolCount ?? server.toolNames?.length ?? 0,
    connectedAt: server.connectedAt || "",
  };
}

function maskEndpointUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const key of [...parsed.searchParams.keys()]) {
      if (/key|token|secret|auth|sign|password/i.test(key)) {
        parsed.searchParams.set(key, "***");
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function normalizeDingtalkMcp(value: unknown): DingtalkMcpConfig | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const rec = value as Record<string, unknown>;
  const transport =
    rec.transport === "stdio" ? "stdio" : rec.transport === "http" ? "http" : null;
  if (!transport) return null;

  const url = typeof rec.url === "string" ? rec.url.trim() : undefined;
  const command = typeof rec.command === "string" ? rec.command.trim() : undefined;
  if (transport === "http" && !url) return null;
  if (transport === "stdio" && !command) return null;

  const args = Array.isArray(rec.args)
    ? rec.args.filter((a): a is string => typeof a === "string")
    : undefined;
  const toolNames = Array.isArray(rec.toolNames)
    ? rec.toolNames.filter((t): t is string => typeof t === "string").slice(0, 200)
    : [];
  const toolCount =
    typeof rec.toolCount === "number" && Number.isFinite(rec.toolCount)
      ? Math.max(0, Math.floor(rec.toolCount))
      : toolNames.length;
  const toolName =
    typeof rec.toolName === "string" ? rec.toolName.trim().slice(0, 120) : "";
  const targetParentId =
    typeof rec.targetParentId === "string" ? rec.targetParentId.trim().slice(0, 200) : "";

  return {
    rawConfig: typeof rec.rawConfig === "string" ? rec.rawConfig : "",
    transport,
    url: transport === "http" ? url : undefined,
    headers: transport === "http" ? normalizeStringRecord(rec.headers) : undefined,
    command: transport === "stdio" ? command : undefined,
    args: transport === "stdio" ? args : undefined,
    env: transport === "stdio" ? normalizeStringRecord(rec.env) : undefined,
    toolName,
    toolNames,
    toolCount,
    targetParentId,
    connectedAt: typeof rec.connectedAt === "string" ? rec.connectedAt : "",
  };
}

export function toPublicDingtalkMcp(
  config: DingtalkMcpConfig | null | undefined
): PublicDingtalkMcpConfig | null {
  const normalized = normalizeDingtalkMcp(config);
  if (!normalized) return null;
  const endpointSummary =
    normalized.transport === "http"
      ? maskEndpointUrl(normalized.url || "")
      : [normalized.command, ...(normalized.args ?? [])].filter(Boolean).join(" ");
  return {
    configured: true,
    transport: normalized.transport,
    endpointSummary,
    toolName: normalized.toolName || "",
    toolNames: normalized.toolNames ?? [],
    toolCount: normalized.toolCount ?? normalized.toolNames?.length ?? 0,
    targetParentId: normalized.targetParentId || "",
    connectedAt: normalized.connectedAt || "",
  };
}

const DATA_DIR = getWorkbenchDataDir();
const CONFIG_FILE = path.join(DATA_DIR, "config.json");

function normalizeHelpdeskConfig(config: WorkbenchConfig | Record<string, unknown>) {
  const trim = (value: unknown, fallback = "") =>
    typeof value === "string" ? value.trim() : fallback;
  return {
    intakeEnabled: typeof config.intakeEnabled === "boolean" ? config.intakeEnabled : true,
    lastSeenAppVersion: trim(config.lastSeenAppVersion),
    helpdeskApiKey: trim(config.helpdeskApiKey),
    helpdeskPmName: trim(config.helpdeskPmName),
    helpdeskPmId: trim(config.helpdeskPmId),
    helpdeskStatusFilter: trim(config.helpdeskStatusFilter, DEFAULT_HELPDESK_STATUS_FILTER),
    helpdeskModuleFilter: trim(config.helpdeskModuleFilter),
    helpdeskMcpUrl: trim(config.helpdeskMcpUrl) || DEFAULT_HELPDESK_MCP_URL,
  };
}

export function toPublicHelpdeskConfig(config: WorkbenchConfig) {
  const { helpdeskApiKey, ...fields } = normalizeHelpdeskConfig(config);
  return {
    ...fields,
    helpdeskConfigured: Boolean(helpdeskApiKey && fields.helpdeskPmName),
    helpdeskApiKeyMasked: maskApiKey(helpdeskApiKey),
  };
}

function normalizeKnowledgeBases(value: unknown): KnowledgeBaseItem[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: KnowledgeBaseItem[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id.trim().slice(0, 80) : "";
    const name = typeof rec.name === "string" ? rec.name.trim().slice(0, 80) : "";
    const type = rec.type === "git" ? "git" : rec.type === "local" ? "local" : null;
    const location = typeof rec.location === "string" ? rec.location.trim() : "";
    if (!id || !name || !type || !location || seen.has(id)) continue;
    seen.add(id);
    const branch = typeof rec.branch === "string" ? rec.branch.trim().slice(0, 120) : "";
    const lastSyncedAt =
      typeof rec.lastSyncedAt === "string" ? rec.lastSyncedAt.trim() : "";
    const syncError = typeof rec.syncError === "string" ? rec.syncError.trim().slice(0, 500) : "";
    result.push({
      id,
      name,
      type,
      location,
      ...(branch ? { branch } : {}),
      ...(lastSyncedAt ? { lastSyncedAt } : {}),
      ...(syncError ? { syncError } : {}),
    });
  }
  return result;
}

function createDefaultConfig(): WorkbenchConfig {
  return {
    ...normalizeHelpdeskConfig({}),
    recentCodeDirs: [],
    mcpServers: [],
    dingtalkMcp: null,
    inboundMcpEnabled: true,
    inboundMcpToken: "",
    knowledgeSpaceId: "",
    knowledgeApiKey: "",
    knowledgeRepoCount: 0,
    knowledgeBases: [],
    localKnowledgeDir: "",
    prdArchiveDir: "",
    requirementStorageDir: "",
    selectedAgentId: "",
    agentPreferences: {},
  };
}

export function generateInboundMcpToken(): string {
  return `pmw_${crypto.randomBytes(24).toString("hex")}`;
}

export async function ensureInboundMcpConfig(): Promise<{
  enabled: boolean;
  token: string;
}> {
  const current = await readConfig();
  const enabled = current.inboundMcpEnabled !== false;
  let token = current.inboundMcpToken?.trim() || "";
  if (!token) {
    token = generateInboundMcpToken();
    await writeConfig({
      ...current,
      inboundMcpEnabled: enabled,
      inboundMcpToken: token,
    });
  }
  return { enabled, token };
}

export function maskApiKey(key: string): string {
  const clean = key.trim();
  if (!clean) return "";
  if (clean.length <= 3) return "•••";
  if (clean.length <= 10) return `${clean.slice(0, 3)}…`;
  return `${clean.slice(0, Math.min(7, clean.length - 5))}…${clean.slice(-4)}`;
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
    const legacySpaceId =
      typeof record.knowledgeSpaceId === "string" ? record.knowledgeSpaceId.trim() : "";
    const legacyApiKey =
      typeof record.knowledgeApiKey === "string" ? record.knowledgeApiKey.trim() : "";
    let mcpServers = normalizeMcpServers(record.mcpServers);
    // Migrate legacy code-assistant config into mcpServers if mcpServers is not yet set
    if (record.mcpServers === undefined && legacySpaceId && legacyApiKey) {
      const legacyUrl =
        process.env.KNOWLEDGE_MCP_URL?.trim() || "http://192.168.222.51/mcp/";
      mcpServers = [
        {
          id: "legacy-knowledge-mcp",
          name: "代码助手",
          rawConfig: JSON.stringify(
            {
              mcpServers: {
                "knowledge-mcp": {
                  url: legacyUrl,
                  headers: {
                    "X-API-Key": legacyApiKey,
                    "X-Space-Id": legacySpaceId,
                  },
                },
              },
            },
            null,
            2
          ),
          transport: "http",
          url: legacyUrl,
          headers: {
            "X-API-Key": legacyApiKey,
            "X-Space-Id": legacySpaceId,
          },
          toolNames: ["list_knowledge_bases", "search_codes", "search_experiences"],
          toolCount: 3,
          connectedAt: "",
        },
      ];
    }
    const legacyLocalDir =
      typeof record.localKnowledgeDir === "string" ? record.localKnowledgeDir.trim() : "";
    let knowledgeBases = normalizeKnowledgeBases(record.knowledgeBases);
    if (!knowledgeBases.length && legacyLocalDir) {
      knowledgeBases = [
        {
          id: LEGACY_LOCAL_KNOWLEDGE_BASE_ID,
          name: path.basename(legacyLocalDir) || "本地知识库",
          type: "local",
          location: legacyLocalDir,
        },
      ];
    }
    return {
      ...normalizeHelpdeskConfig(record),
      recentCodeDirs: normalizeRecentCodeDirs(record.recentCodeDirs),
      mcpServers,
      dingtalkMcp: normalizeDingtalkMcp(record.dingtalkMcp),
      inboundMcpEnabled:
        typeof record.inboundMcpEnabled === "boolean" ? record.inboundMcpEnabled : true,
      inboundMcpToken:
        typeof record.inboundMcpToken === "string" ? record.inboundMcpToken.trim() : "",
      knowledgeSpaceId: legacySpaceId,
      knowledgeApiKey: legacyApiKey,
      knowledgeRepoCount:
        typeof record.knowledgeRepoCount === "number" &&
        Number.isFinite(record.knowledgeRepoCount)
          ? Math.max(0, Math.floor(record.knowledgeRepoCount))
          : 0,
      knowledgeBases,
      localKnowledgeDir:
        legacyLocalDir ||
        knowledgeBases.find((kb) => kb.type === "local")?.location ||
        "",
      prdArchiveDir:
        typeof record.prdArchiveDir === "string" ? record.prdArchiveDir.trim() : "",
      requirementStorageDir:
        typeof record.requirementStorageDir === "string" ? record.requirementStorageDir.trim() : "",
      selectedAgentId: normalizeSelectedAgentId(record.selectedAgentId),
      agentPreferences: normalizeAgentPreferences(record.agentPreferences),
    };
  } catch {
    return defaults;
  }
}

export async function writeConfig(config: WorkbenchConfig): Promise<void> {
  const knowledgeBases = normalizeKnowledgeBases(config.knowledgeBases);
  const firstLocalKb = knowledgeBases.find((kb) => kb.type === "local")?.location || "";
  const sanitized: WorkbenchConfig = {
    ...normalizeHelpdeskConfig(config),
    recentCodeDirs: normalizeRecentCodeDirs(config.recentCodeDirs),
    mcpServers: normalizeMcpServers(config.mcpServers),
    dingtalkMcp: normalizeDingtalkMcp(config.dingtalkMcp),
    inboundMcpEnabled:
      typeof config.inboundMcpEnabled === "boolean" ? config.inboundMcpEnabled : true,
    inboundMcpToken:
      typeof config.inboundMcpToken === "string" ? config.inboundMcpToken.trim() : "",
    knowledgeSpaceId:
      typeof config.knowledgeSpaceId === "string" ? config.knowledgeSpaceId.trim() : "",
    knowledgeApiKey:
      typeof config.knowledgeApiKey === "string" ? config.knowledgeApiKey.trim() : "",
    knowledgeRepoCount:
      typeof config.knowledgeRepoCount === "number" &&
      Number.isFinite(config.knowledgeRepoCount)
        ? Math.max(0, Math.floor(config.knowledgeRepoCount))
        : 0,
    knowledgeBases,
    localKnowledgeDir:
      firstLocalKb ||
      (typeof config.localKnowledgeDir === "string" ? config.localKnowledgeDir.trim() : ""),
    prdArchiveDir:
      typeof config.prdArchiveDir === "string" ? config.prdArchiveDir.trim() : "",
    requirementStorageDir:
      typeof config.requirementStorageDir === "string" ? config.requirementStorageDir.trim() : "",
    selectedAgentId: normalizeSelectedAgentId(config.selectedAgentId),
    agentPreferences: normalizeAgentPreferences(config.agentPreferences),
  };
  await writeJsonAtomic(CONFIG_FILE, sanitized);
}

let configUpdates = Promise.resolve();

export function updateConfig(apply: (current: WorkbenchConfig) => WorkbenchConfig) {
  const update = configUpdates.then(async () => {
    const updated = apply(await readConfig());
    await writeConfig(updated);
    return updated;
  });
  configUpdates = update.then(() => {}, () => {});
  return update;
}
