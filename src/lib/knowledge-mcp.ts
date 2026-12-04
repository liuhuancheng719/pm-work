import type { CodeMatchItem } from "@/types/workbench";

const DEFAULT_MCP_URL =
  process.env.KNOWLEDGE_MCP_URL?.trim() || "http://192.168.222.51/mcp/";
const MCP_TIMEOUT_MS = 12_000;
const MAX_QUERY_CHARS = 3_000;

interface McpToolResponse {
  status?: string;
  data?: Record<string, unknown>;
  error?: { code?: string; message?: string };
}

interface RawCodeHit {
  file_path?: string;
  project?: string;
  class_name?: string;
  method_name?: string;
  field_name?: string;
  chunk_type?: string;
  line?: number;
  content?: string;
  similarity?: number;
}

interface RawExperienceHit {
  title?: string;
  summary?: string;
  content?: string;
  insight_type?: string;
  similarity?: number;
}

async function callKnowledgeMcpTool(
  apiKey: string,
  spaceId: string,
  toolName: string,
  args: Record<string, unknown>
): Promise<McpToolResponse> {
  const cleanKey = apiKey.trim();
  const cleanSpaceId = spaceId.trim();
  if (!cleanSpaceId) {
    throw new Error("请先填写 Space-Id");
  }
  if (!cleanKey) {
    throw new Error("请先填写 API-Key");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MCP_TIMEOUT_MS);

  try {
    const res = await fetch(DEFAULT_MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "X-API-Key": cleanKey,
        "X-Space-Id": cleanSpaceId,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method: "tools/call",
        params: {
          name: toolName,
          arguments: args,
        },
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`知识库服务返回异常状态 (${res.status})`);
    }

    const rpc = (await res.json()) as {
      error?: { message?: string };
      result?: { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
    };

    if (rpc.error?.message) {
      throw new Error(rpc.error.message);
    }

    const text = rpc.result?.content?.[0]?.text;
    if (!text) {
      throw new Error("知识库服务返回内容为空");
    }

    let payload: McpToolResponse;
    try {
      payload = JSON.parse(text) as McpToolResponse;
    } catch {
      throw new Error(text.slice(0, 200));
    }

    if (payload.status === "error") {
      const errMsg = payload.error?.message || payload.error?.code || "知识库调用失败";
      throw new Error(errMsg);
    }

    return payload;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("连接知识库服务超时，请检查内网连通性");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyKnowledgeMcpConnection(
  apiKey: string,
  spaceId: string
): Promise<{ repoCount: number }> {
  const payload = await callKnowledgeMcpTool(apiKey, spaceId, "list_knowledge_bases", {});
  const codeData = payload.data?.code as { repos?: unknown[] } | undefined;
  const repoCount = Array.isArray(codeData?.repos) ? codeData.repos.length : 0;
  return { repoCount };
}

function cleanRemoteFilePath(rawPath: string, project?: string): string {
  const normalized = rawPath.replace(/^\/opt\/[^/]+\/repos\/[^/]+\//, "");
  if (normalized !== rawPath) return normalized;
  return project && !rawPath.startsWith(project) ? `${project}/${rawPath}` : rawPath;
}

export async function searchKnowledgeMatches(
  apiKey: string,
  spaceId: string,
  requirement: string
): Promise<CodeMatchItem[]> {
  const query = requirement.trim().slice(0, MAX_QUERY_CHARS);
  if (!query) return [];

  const [codeRes, expRes] = await Promise.allSettled([
    callKnowledgeMcpTool(apiKey, spaceId, "search_codes", { query, top_k: 8 }),
    callKnowledgeMcpTool(apiKey, spaceId, "search_experiences", { query, top_k: 3 }),
  ]);

  if (codeRes.status === "rejected") {
    throw codeRes.reason instanceof Error
      ? codeRes.reason
      : new Error("知识库代码检索失败");
  }

  const matches: CodeMatchItem[] = [];
  const seenPaths = new Set<string>();

  const codeHits = (codeRes.value.data?.hits as RawCodeHit[] | undefined) ?? [];
  for (const hit of codeHits) {
    const basePath = cleanRemoteFilePath(hit.file_path || hit.project || "未知文件", hit.project);
    const displayPath =
      typeof hit.line === "number" && hit.line > 0 ? `${basePath}:${hit.line}` : basePath;
    if (seenPaths.has(displayPath)) continue;
    seenPaths.add(displayPath);

    const symbolParts = [hit.class_name, hit.method_name, hit.field_name]
      .filter((v): v is string => Boolean(v && v.trim()))
      .join(".");
    const header = [
      hit.project ? `仓库：${hit.project}` : "",
      symbolParts ? `符号：${symbolParts}` : "",
    ]
      .filter(Boolean)
      .join(" | ");
    const content = (hit.content || "").trim();
    const snippet = [header, content].filter(Boolean).join("\n").slice(0, 1200);

    matches.push({
      filePath: displayPath,
      snippet,
      score: typeof hit.similarity === "number" && Number.isFinite(hit.similarity)
        ? hit.similarity
        : 0,
    });
  }

  if (expRes.status === "fulfilled") {
    const expHits = (expRes.value.data?.hits as RawExperienceHit[] | undefined) ?? [];
    for (const hit of expHits) {
      const title = (hit.title || hit.insight_type || "团队经验").trim();
      const body = (hit.content || hit.summary || "").trim();
      if (!body) continue;
      const label = `[经验] ${title}`;
      if (seenPaths.has(label)) continue;
      seenPaths.add(label);
      matches.push({
        filePath: label,
        snippet: body.slice(0, 1000),
        score: typeof hit.similarity === "number" && Number.isFinite(hit.similarity)
          ? hit.similarity
          : 0,
      });
    }
  }

  return matches;
}
