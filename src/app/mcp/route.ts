import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { readIntakePool, submitExternalDemand } from "@/lib/intake";
import { withApiLogging } from "@/lib/logger";
import { upsertRequirementPoolRecord } from "@/lib/requirement-pool";
import { createInitialState } from "@/lib/workbench-draft";
import { ensureInboundMcpConfig } from "@/lib/storage";
import type { ClarificationAnswer, WorkflowState } from "@/types/workbench";

const SERVER_INFO = {
  name: "pm-workspace",
  version: "0.1.1",
};

const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

const INTAKE_TOOLS = [
  {
    name: "submit_demand",
    description: "将外部需求提交至接单台第一级（自动触发代码知识库初筛）。",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "需求标题" },
        content: { type: "string", description: "需求全文" },
        source: { type: "string", description: "来源渠道" },
        submitter: { type: "string", description: "提报人" },
        module: { type: "string", description: "所属模块" },
      },
      required: ["title", "content"],
    },
  },
  {
    name: "create_requirement",
    description:
      "创建需求并推入 PM Work（默认进入接单台；设置 directToWorkbench=true 时直接进入工作台需求池，支持附带 clarification 澄清问答记录）。",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "需求标题" },
        content: { type: "string", description: "需求正文内容" },
        source: { type: "string", description: "来源渠道（可选）" },
        submitter: { type: "string", description: "提报人（可选）" },
        module: { type: "string", description: "所属模块（可选）" },
        directToWorkbench: {
          type: "boolean",
          description: "为 true 时跳过接单台直接进入工作台需求池",
        },
        clarification: {
          type: "object",
          description: "可选的已完成澄清问答记录 { complete: boolean, rounds: ClarificationAnswer[][] }",
        },
      },
      required: ["title", "content"],
    },
  },
  {
    name: "list_demands",
    description: "查询接单台工单及全流程状态进度。",
    inputSchema: {
      type: "object",
      properties: { source_type: { type: "string", enum: ["helpdesk", "other"] } },
    },
  },
];

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function jsonRpcOk(id: string | number | null | undefined, result: unknown) {
  return NextResponse.json({
    jsonrpc: "2.0",
    id: id ?? null,
    result,
  });
}

function jsonRpcError(
  id: string | number | null | undefined,
  code: number,
  message: string,
  status = 200
) {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code, message },
    },
    { status }
  );
}

function extractToken(req: Request): string {
  const auth = req.headers.get("authorization")?.trim() || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const apiKey = req.headers.get("x-api-key")?.trim() || "";
  if (apiKey) return apiKey;
  return "";
}

function verifyTokenConstantTime(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf-8");
  const b = Buffer.from(expected, "utf-8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      Allow: "POST, OPTIONS",
    },
  });
}

export async function GET() {
  return NextResponse.json(
    { error: "请使用 HTTP POST 发送 MCP JSON-RPC 2.0 请求" },
    { status: 405, headers: { Allow: "POST, OPTIONS" } }
  );
}

export const POST = withApiLogging("mcp-server", async (req: Request) => {
  const { enabled, token } = await ensureInboundMcpConfig();

  if (!enabled) {
    return jsonRpcError(
      null,
      -32001,
      "对外 MCP 服务已关闭，请在 PM Workspace 设置中开启",
      403
    );
  }

  const providedToken = extractToken(req);
  if (!verifyTokenConstantTime(providedToken, token)) {
    return jsonRpcError(
      null,
      -32001,
      "鉴权失败：请提供有效的 Bearer Token 或 X-API-Key",
      401
    );
  }

  let rpc: JsonRpcRequest;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonRpcError(null, -32600, "无效的 JSON-RPC 请求体", 400);
    }
    rpc = parsed as JsonRpcRequest;
  } catch {
    return jsonRpcError(null, -32700, "请求体不是合法的 JSON", 400);
  }

  const method = typeof rpc.method === "string" ? rpc.method : "";
  const id = rpc.id;

  // Notifications have no id and expect 202 Accepted with empty body
  if (method.startsWith("notifications/") || (method && id === undefined)) {
    return new NextResponse(null, { status: 202 });
  }

  if (method === "initialize") {
    const clientVersion =
      typeof rpc.params?.protocolVersion === "string" && rpc.params.protocolVersion.trim()
        ? rpc.params.protocolVersion.trim()
        : DEFAULT_PROTOCOL_VERSION;
    return jsonRpcOk(id, {
      protocolVersion: clientVersion,
      capabilities: {
        tools: {},
      },
      serverInfo: SERVER_INFO,
    });
  }

  if (method === "ping") {
    return jsonRpcOk(id, {});
  }

  if (method === "tools/list") {
    return jsonRpcOk(id, {
      tools: INTAKE_TOOLS,
    });
  }

  if (method === "tools/call") {
    const toolName = typeof rpc.params?.name === "string" ? rpc.params.name : "";
    const args =
      rpc.params?.arguments &&
      typeof rpc.params.arguments === "object" &&
      !Array.isArray(rpc.params.arguments)
        ? (rpc.params.arguments as Record<string, unknown>)
        : {};

    if (toolName === "list_demands") {
      const source = args.source_type;
      if (source !== undefined && source !== "helpdesk" && source !== "other") {
        return jsonRpcError(id, -32602, "source_type 必须为 helpdesk 或 other");
      }
      const pool = await readIntakePool();
      const items = pool.tickets.filter(t => !source || t.source_type === source)
        .map(({ id, source_type, source_label, title, pool_status, workbench_title }) =>
          ({ id, source_type, source_label, title, pool_status, workbench_title }));
      return jsonRpcOk(id, { content: [{ type: "text", text: JSON.stringify(items) }] });
    }

    if (toolName !== "create_requirement" && toolName !== "submit_demand") {
      return jsonRpcError(id, -32602, `未知工具：${toolName || "(空)"}`);
    }

    const title = typeof args.title === "string" ? args.title.trim() : "";
    const content = typeof args.content === "string" ? args.content.trim() : "";

    if (!title) {
      return jsonRpcOk(id, {
        isError: true,
        content: [{ type: "text", text: "参数错误：title（需求标题）不能为空" }],
      });
    }
    if (!content) {
      return jsonRpcOk(id, {
        isError: true,
        content: [{ type: "text", text: "参数错误：content（需求内容）不能为空" }],
      });
    }

    let clarification: WorkflowState["clarification"] = null;
    const rawClar = args.clarification;
    if (toolName === "create_requirement" && rawClar && typeof rawClar === "object" && !Array.isArray(rawClar)) {
      const clarObj = rawClar as { complete?: unknown; rounds?: unknown };
      const rawRounds = Array.isArray(clarObj.rounds) ? clarObj.rounds : [];
      const rounds: ClarificationAnswer[][] = [];
      for (const r of rawRounds) {
        if (!Array.isArray(r)) continue;
        const items: ClarificationAnswer[] = [];
        for (const q of r) {
          if (!q || typeof q !== "object" || typeof (q as { question?: unknown }).question !== "string") continue;
          const qq = q as { question: string; answer?: unknown; options?: unknown; skipped?: unknown };
          const question = qq.question.trim();
          if (!question) continue;
          const options = Array.isArray(qq.options)
            ? qq.options.filter((o): o is string => typeof o === "string" && o.trim().length > 0).map((o) => o.trim())
            : undefined;
          items.push({
            question,
            answer: typeof qq.answer === "string" ? qq.answer : "",
            ...(options?.length ? { options } : {}),
            ...(qq.skipped === true ? { skipped: true } : {}),
          });
        }
        if (items.length) rounds.push(items);
      }
      clarification = { requirement: content, complete: Boolean(clarObj.complete), rounds };
    }

    if (toolName === "submit_demand" || args.directToWorkbench !== true) {
      const { ticket } = await submitExternalDemand(args, clarification
        ? { complete: clarification.complete, rounds: clarification.rounds } : undefined);
      return jsonRpcOk(id, { content: [{ type: "text", text: JSON.stringify({
        ok: true, id: ticket.id, title: ticket.title, status: ticket.pool_status,
        createdAt: ticket.created_at, message: "需求已进入接单台第一级",
      }) }] });
    }

    const snapshot = { ...createInitialState(), title, requirement: content, clarification };
    const { meta } = await upsertRequirementPoolRecord({
      title,
      content,
      status: "pending",
      source: "mcp",
      snapshot,
    });

    return jsonRpcOk(id, {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              ok: true,
              id: meta.id,
              title: meta.title,
              status: meta.status,
              createdAt: meta.createdAt,
              message: `需求「${meta.title}」已创建并进入需求池`,
            },
            null,
            2
          ),
        },
      ],
    });
  }

  return jsonRpcError(id, -32601, `不支持的方法：${method || "(空)"}`);
});
