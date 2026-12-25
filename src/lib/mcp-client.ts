import { spawn } from "node:child_process";
import type { CodeMatchItem, McpServerConfig, McpTransportType } from "@/types/workbench";

const MCP_TIMEOUT_MS = 12_000;
const MAX_QUERY_CHARS = 3_000;

export interface ParsedMcpConfig {
  suggestedName: string;
  transport: McpTransportType;
  url?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema?: {
    type?: string;
    properties?: Record<string, { type?: string; description?: string }>;
    required?: string[];
  };
}

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number | string | null;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
}

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json|jsonc)?\s*\n([\s\S]*?)\n```$/i);
  return match ? match[1].trim() : trimmed;
}

function toStringRecord(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const key = k.trim();
    if (!key || v === undefined || v === null) continue;
    out[key] = typeof v === "string" ? v : String(v);
  }
  return Object.keys(out).length ? out : undefined;
}

function isDirectServerObject(obj: Record<string, unknown>): boolean {
  return (
    typeof obj.url === "string" ||
    typeof obj.serverUrl === "string" ||
    typeof obj.httpUrl === "string" ||
    typeof obj.endpoint === "string" ||
    typeof obj.command === "string"
  );
}

export function parseMcpConfigJson(raw: string): ParsedMcpConfig {
  const cleaned = stripCodeFences(raw);
  if (!cleaned) {
    throw new Error("请粘贴 MCP 配置代码（JSON 格式）");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error("配置不是合法的 JSON 格式，请检查括号、引号与逗号");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("MCP 配置必须是 JSON 对象");
  }

  const root = parsed as Record<string, unknown>;
  let suggestedName = "";
  let serverObj: Record<string, unknown> | null = null;

  const wrapper =
    (root.mcpServers && typeof root.mcpServers === "object" && !Array.isArray(root.mcpServers)
      ? (root.mcpServers as Record<string, unknown>)
      : null) ||
    (root.servers && typeof root.servers === "object" && !Array.isArray(root.servers)
      ? (root.servers as Record<string, unknown>)
      : null);

  if (wrapper) {
    const entries = Object.entries(wrapper).filter(
      ([, v]) => v && typeof v === "object" && !Array.isArray(v)
    );
    if (entries.length === 0) {
      throw new Error("mcpServers 中未找到有效的服务配置");
    }
    if (entries.length > 1) {
      throw new Error(`每次请粘贴单个 MCP 的配置（当前检测到 ${entries.length} 个服务条目）`);
    }
    suggestedName = entries[0][0].trim();
    serverObj = entries[0][1] as Record<string, unknown>;
  } else if (isDirectServerObject(root)) {
    serverObj = root;
  } else {
    const entries = Object.entries(root).filter(
      ([, v]) => v && typeof v === "object" && !Array.isArray(v)
    );
    if (entries.length === 1 && isDirectServerObject(entries[0][1] as Record<string, unknown>)) {
      suggestedName = entries[0][0].trim();
      serverObj = entries[0][1] as Record<string, unknown>;
    }
  }

  if (!serverObj) {
    throw new Error("未识别到有效的 MCP 配置，需包含 url（HTTP）或 command（Stdio）");
  }

  const rawUrl =
    (typeof serverObj.url === "string" && serverObj.url.trim()) ||
    (typeof serverObj.serverUrl === "string" && serverObj.serverUrl.trim()) ||
    (typeof serverObj.httpUrl === "string" && serverObj.httpUrl.trim()) ||
    (typeof serverObj.endpoint === "string" && serverObj.endpoint.trim()) ||
    "";

  if (rawUrl) {
    if (!/^https?:\/\//i.test(rawUrl)) {
      throw new Error("MCP URL 必须以 http:// 或 https:// 开头");
    }
    return {
      suggestedName,
      transport: "http",
      url: rawUrl,
      headers: toStringRecord(serverObj.headers),
    };
  }

  const command = typeof serverObj.command === "string" ? serverObj.command.trim() : "";
  if (command) {
    const args = Array.isArray(serverObj.args)
      ? serverObj.args.filter((a): a is string => typeof a === "string")
      : [];
    return {
      suggestedName,
      transport: "stdio",
      command,
      args,
      env: toStringRecord(serverObj.env),
    };
  }

  throw new Error("未识别到有效的 MCP 配置，需包含 url（HTTP）或 command（Stdio）");
}

function parseSseOrJson(rawText: string, contentType: string): JsonRpcResponse {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error("MCP 服务返回内容为空");
  }
  if (contentType.includes("text/event-stream") || trimmed.startsWith("event:") || trimmed.startsWith("data:")) {
    const lines = trimmed.split(/\r?\n/);
    let lastJson: JsonRpcResponse | null = null;
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === "[DONE]") continue;
      try {
        const obj = JSON.parse(dataStr) as JsonRpcResponse;
        if (obj && typeof obj === "object" && ("result" in obj || "error" in obj)) {
          lastJson = obj;
        }
      } catch {
        // ignore non-json SSE data frames
      }
    }
    if (lastJson) return lastJson;
    throw new Error("无法解析 MCP SSE 响应内容");
  }

  try {
    return JSON.parse(trimmed) as JsonRpcResponse;
  } catch {
    throw new Error(`MCP 返回非 JSON 内容：${trimmed.slice(0, 160)}`);
  }
}

export async function httpRpcRequest(
  url: string,
  headers: Record<string, string> | undefined,
  sessionId: string | undefined,
  payload: Record<string, unknown>,
  expectResponse = true
): Promise<{ rpc: JsonRpcResponse | null; sessionId?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MCP_TIMEOUT_MS);
  try {
    const reqHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(headers ?? {}),
    };
    if (sessionId) {
      reqHeaders["Mcp-Session-Id"] = sessionId;
    }

    const res = await fetch(url, {
      method: "POST",
      headers: reqHeaders,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const nextSessionId = res.headers.get("mcp-session-id") || sessionId;
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(
        `MCP 服务返回异常状态 (${res.status})${errText ? `：${errText.slice(0, 140)}` : ""}`
      );
    }

    if (!expectResponse || res.status === 202 || res.status === 204) {
      return { rpc: null, sessionId: nextSessionId };
    }

    const text = await res.text();
    const contentType = res.headers.get("content-type") || "";
    const rpc = parseSseOrJson(text, contentType);
    if (rpc.error?.message) {
      throw new Error(rpc.error.message);
    }
    return { rpc, sessionId: nextSessionId };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("连接 MCP 服务超时，请检查地址与网络连通性");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export interface McpSessionHandle {
  listTools: () => Promise<McpToolInfo[]>;
  callTool: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  close: () => void;
}

async function openHttpSession(
  url: string,
  headers?: Record<string, string>
): Promise<McpSessionHandle> {
  let sessionId: string | undefined;
  let seq = 1;

  // Best-effort MCP initialize handshake (some stateless servers accept tools/list directly)
  try {
    const initRes = await httpRpcRequest(url, headers, undefined, {
      jsonrpc: "2.0",
      id: seq++,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "pm-work", version: "0.1.0" },
      },
    });
    sessionId = initRes.sessionId;
    await httpRpcRequest(
      url,
      headers,
      sessionId,
      { jsonrpc: "2.0", method: "notifications/initialized" },
      false
    ).catch(() => {});
  } catch {
    // Fallback: proceed to tools/list so stateless servers still work
  }

  return {
    async listTools() {
      const { rpc, sessionId: sid } = await httpRpcRequest(url, headers, sessionId, {
        jsonrpc: "2.0",
        id: seq++,
        method: "tools/list",
        params: {},
      });
      sessionId = sid;
      const tools = rpc?.result?.tools;
      return Array.isArray(tools) ? (tools as McpToolInfo[]) : [];
    },
    async callTool(name: string, args: Record<string, unknown>) {
      const { rpc, sessionId: sid } = await httpRpcRequest(url, headers, sessionId, {
        jsonrpc: "2.0",
        id: seq++,
        method: "tools/call",
        params: { name, arguments: args },
      });
      sessionId = sid;
      return rpc?.result;
    },
    close() {},
  };
}

async function openStdioSession(
  command: string,
  args: string[] = [],
  env?: Record<string, string>
): Promise<McpSessionHandle> {
  const child = spawn(command, args, {
    env: { ...process.env, ...(env ?? {}) },
    stdio: ["pipe", "pipe", "pipe"],
  });

  let seq = 1;
  let buffer = "";
  let stderrTail = "";
  const pending = new Map<
    number,
    { resolve: (val: JsonRpcResponse) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }
  >();

  const rejectAll = (err: Error) => {
    for (const [id, item] of pending.entries()) {
      clearTimeout(item.timer);
      item.reject(err);
      pending.delete(id);
    }
  };

  child.stderr.on("data", (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString("utf-8")).slice(-400);
  });

  child.on("error", (err) => {
    rejectAll(new Error(`启动本地 MCP 进程失败：${err.message}`));
  });

  child.on("exit", (code) => {
    if (pending.size > 0) {
      rejectAll(
        new Error(
          `本地 MCP 进程提前退出 (code ${code ?? "unknown"})${stderrTail ? `：${stderrTail.trim()}` : ""}`
        )
      );
    }
  });

  child.stdout.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("utf-8");
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const msg = JSON.parse(trimmed) as JsonRpcResponse;
        if (typeof msg.id === "number" && pending.has(msg.id)) {
          const item = pending.get(msg.id)!;
          clearTimeout(item.timer);
          pending.delete(msg.id);
          if (msg.error?.message) {
            item.reject(new Error(msg.error.message));
          } else {
            item.resolve(msg);
          }
        }
      } catch {
        // ignore non-JSON stdout logs
      }
    }
  });

  const sendRequest = (method: string, params: Record<string, unknown>) =>
    new Promise<JsonRpcResponse>((resolve, reject) => {
      const id = seq++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`本地 MCP 调用 ${method} 超时`));
      }, MCP_TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });

  try {
    await sendRequest("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "pm-work", version: "0.1.0" },
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  } catch (err) {
    child.kill("SIGTERM");
    throw err;
  }

  return {
    async listTools() {
      const res = await sendRequest("tools/list", {});
      const tools = res.result?.tools;
      return Array.isArray(tools) ? (tools as McpToolInfo[]) : [];
    },
    async callTool(name: string, toolArgs: Record<string, unknown>) {
      const res = await sendRequest("tools/call", { name, arguments: toolArgs });
      return res.result;
    },
    close() {
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
    },
  };
}

export async function openMcpSession(config: {
  transport: McpTransportType;
  url?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
}): Promise<McpSessionHandle> {
  if (config.transport === "http") {
    if (!config.url) throw new Error("缺少 MCP URL");
    return openHttpSession(config.url, config.headers);
  }
  if (!config.command) throw new Error("缺少本地 MCP 启动命令");
  return openStdioSession(config.command, config.args, config.env);
}

export async function verifyMcpConnection(parsed: ParsedMcpConfig): Promise<{
  toolNames: string[];
  toolCount: number;
}> {
  const session = await openMcpSession(parsed);
  try {
    const tools = await session.listTools();
    const toolNames = tools
      .map((t) => (typeof t?.name === "string" ? t.name.trim() : ""))
      .filter(Boolean);
    return { toolNames, toolCount: toolNames.length };
  } finally {
    session.close();
  }
}

export function extractToolResultText(result: unknown): string {
  if (!result || typeof result !== "object") return "";
  const rec = result as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
  if (Array.isArray(rec.content)) {
    return rec.content
      .map((item) => (typeof item?.text === "string" ? item.text : ""))
      .filter(Boolean)
      .join("\n")
      .trim();
  }
  return JSON.stringify(result);
}

function cleanRemoteFilePath(rawPath: string, project?: string): string {
  const normalized = rawPath.replace(/^\/opt\/[^/]+\/repos\/[^/]+\//, "");
  if (normalized !== rawPath) return normalized;
  return project && !rawPath.startsWith(project) ? `${project}/${rawPath}` : rawPath;
}

function parseKnowledgeHits(serverName: string, rawText: string, isExperience = false): CodeMatchItem[] {
  let payload: { status?: string; data?: { hits?: Array<Record<string, unknown>> } };
  try {
    payload = JSON.parse(rawText) as typeof payload;
  } catch {
    return [];
  }
  const hits = payload?.data?.hits;
  if (!Array.isArray(hits)) return [];

  const matches: CodeMatchItem[] = [];
  const seen = new Set<string>();

  for (const hit of hits) {
    if (isExperience) {
      const title = String(hit.title || hit.insight_type || "团队经验").trim();
      const body = String(hit.content || hit.summary || "").trim();
      if (!body) continue;
      const label = `[${serverName} · 经验] ${title}`;
      if (seen.has(label)) continue;
      seen.add(label);
      matches.push({
        filePath: label,
        snippet: body.slice(0, 1000),
        score: typeof hit.similarity === "number" && Number.isFinite(hit.similarity) ? hit.similarity : 0,
      });
    } else {
      const project = typeof hit.project === "string" ? hit.project : undefined;
      const basePath = cleanRemoteFilePath(String(hit.file_path || project || "未知文件"), project);
      const line = typeof hit.line === "number" && hit.line > 0 ? `:${hit.line}` : "";
      const displayPath = `[${serverName}] ${basePath}${line}`;
      if (seen.has(displayPath)) continue;
      seen.add(displayPath);

      const symbolParts = [hit.class_name, hit.method_name, hit.field_name]
        .filter((v): v is string => typeof v === "string" && Boolean(v.trim()))
        .join(".");
      const header = [
        project ? `仓库：${project}` : "",
        symbolParts ? `符号：${symbolParts}` : "",
      ]
        .filter(Boolean)
        .join(" | ");
      const content = String(hit.content || "").trim();
      matches.push({
        filePath: displayPath,
        snippet: [header, content].filter(Boolean).join("\n").slice(0, 1200),
        score: typeof hit.similarity === "number" && Number.isFinite(hit.similarity) ? hit.similarity : 0,
      });
    }
  }
  return matches;
}

const QUERY_PARAM_CANDIDATES = [
  "query",
  "q",
  "keyword",
  "keywords",
  "search",
  "text",
  "prompt",
  "question",
  "input",
  "content",
];

function findQueryParam(tool: McpToolInfo): string | null {
  const props = tool.inputSchema?.properties;
  if (!props || typeof props !== "object") return null;
  for (const candidate of QUERY_PARAM_CANDIDATES) {
    if (candidate in props) return candidate;
  }
  const required = tool.inputSchema?.required ?? [];
  if (required.length === 1 && props[required[0]]?.type === "string") {
    return required[0];
  }
  return null;
}

export async function queryMcpServer(
  server: McpServerConfig,
  requirement: string
): Promise<CodeMatchItem[]> {
  const query = requirement.trim().slice(0, MAX_QUERY_CHARS);
  if (!query) return [];

  const session = await openMcpSession(server);
  try {
    const tools = await session.listTools();
    const toolMap = new Map(tools.map((t) => [t.name, t]));

    // Rich path for Knowledge MCP servers exposing search_codes / search_experiences
    if (toolMap.has("search_codes")) {
      const [codeRes, expRes] = await Promise.allSettled([
        session.callTool("search_codes", { query, top_k: 8 }),
        toolMap.has("search_experiences")
          ? session.callTool("search_experiences", { query, top_k: 3 })
          : Promise.resolve(null),
      ]);
      const matches: CodeMatchItem[] = [];
      if (codeRes.status === "fulfilled" && codeRes.value) {
        matches.push(...parseKnowledgeHits(server.name, extractToolResultText(codeRes.value), false));
      }
      if (expRes.status === "fulfilled" && expRes.value) {
        matches.push(...parseKnowledgeHits(server.name, extractToolResultText(expRes.value), true));
      }
      return matches;
    }

    // Generic path: discover query/search tools from tools/list
    const searchableTools = tools
      .map((tool) => ({ tool, param: findQueryParam(tool) }))
      .filter((item): item is { tool: McpToolInfo; param: string } => Boolean(item.param))
      .sort((a, b) => {
        const aScore = /search|query|find|retrieve|lookup|rag|ask/i.test(a.tool.name) ? 0 : 1;
        const bScore = /search|query|find|retrieve|lookup|rag|ask/i.test(b.tool.name) ? 0 : 1;
        return aScore - bScore;
      })
      .slice(0, 2);

    const matches: CodeMatchItem[] = [];
    for (const { tool, param } of searchableTools) {
      try {
        const result = await session.callTool(tool.name, { [param]: query });
        const text = extractToolResultText(result);
        if (!text) continue;
        matches.push({
          filePath: `[${server.name}] ${tool.name}`,
          snippet: text.slice(0, 2000),
          score: 1,
        });
      } catch {
        // continue with other tools
      }
    }
    return matches;
  } finally {
    session.close();
  }
}
