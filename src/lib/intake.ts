import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { after } from "next/server";
import { parseClarificationQuestions } from "@/lib/clarification-questions";
import { generateWithAgent } from "@/lib/codex";
import { getWorkbenchDataDir } from "@/lib/data-dir";
import { parseHelpdeskPythonDicts } from "@/lib/intake-parser";
import { searchKnowledgeMatches } from "@/lib/knowledge-mcp";
import { logWarn } from "@/lib/logger";
import { httpRpcRequest, queryMcpServer } from "@/lib/mcp-client";
import { getRequirementPoolRecord, upsertRequirementPoolRecord } from "@/lib/requirement-pool";
import { readConfig } from "@/lib/storage";
import { createInitialState } from "@/lib/workbench-draft";
import { DEFAULT_HELPDESK_MCP_URL, type IntakePoolData, type IntakePoolStatus, type IntakeTicket } from "@/types/workbench";

type Fields = Record<string, unknown>;
type Clarification = IntakeTicket["clarification"];
const poolFile = getWorkbenchDataDir("intake-pool.json");
const statuses: IntakePoolStatus[] = ["clarifying", "clarified", "in_workbench", "suspended", "rejected", "completed"];
const string = (v: unknown) => typeof v === "string" ? v.trim() : "";
const object = (v: unknown): v is Fields => !!v && typeof v === "object" && !Array.isArray(v);

export class IntakeError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

function blankTicket(id: string): IntakeTicket {
  return {
    id, source_type: "helpdesk", source_label: "Helpdesk", title: "", content: "",
    helpdesk_status: "", pool_status: "clarifying", product: "", module: "", submitter: "",
    dept: "", created_at: "", examiner: "", examiner_at: "", reviewer: "", reviewer_at: "",
    helpdesk_url: "", code_checked: false, code_findings: [],
    clarification: { complete: false, rounds: [] }, pm_note: "", workbench_title: "", prd_file: "",
  };
}

export function parseIntakeClarification(value: unknown): Clarification {
  if (!object(value) || !Array.isArray(value.rounds) || typeof value.complete !== "boolean") {
    throw new IntakeError("澄清记录格式有误");
  }
  const rounds = value.rounds.map((round: unknown) => {
    if (!Array.isArray(round)) throw new IntakeError("澄清轮次格式有误");
    return round.map((q: unknown) => {
      if (!object(q) || !string(q.question)) throw new IntakeError("澄清问题不能为空");
      return {
        question: string(q.question), answer: string(q.answer), skipped: q.skipped === true,
        options: Array.isArray(q.options) ? q.options.filter((s): s is string => typeof s === "string") : [],
      };
    });
  });
  return { complete: value.complete, rounds };
}

async function persist(pool: IntakePoolData) {
  await fs.mkdir(path.dirname(poolFile), { recursive: true });
  const tmp = `${poolFile}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmp, JSON.stringify(pool, null, 2), "utf8");
    await fs.rename(tmp, poolFile);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

async function loadPool(): Promise<IntakePoolData> {
  try {
    const pool = JSON.parse(await fs.readFile(poolFile, "utf8"));
    if (!Array.isArray(pool?.tickets)) throw new Error("接单台工单池格式无效");
    return pool;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const pool: IntakePoolData = { tickets: [], updated_at: "" };
  await persist(pool);
  return pool;
}

// Next route bundles share one transaction queue in this Node process.
const runtime = globalThis as typeof globalThis & { intakePoolQueue?: Promise<void> };
function serial<T>(work: () => Promise<T>): Promise<T> {
  const result = (runtime.intakePoolQueue ?? Promise.resolve()).then(work);
  runtime.intakePoolQueue = result.then(() => {}, () => {});
  return result;
}

export function readIntakePool() { return serial(loadPool); }

export function writeIntakePool<T>(change: (pool: IntakePoolData) => T | Promise<T>) {
  return serial(async () => {
    const pool = await loadPool();
    const result = await change(pool);
    pool.updated_at = new Date().toISOString();
    await persist(pool);
    return { ...result, pool };
  });
}

function findTicket(pool: IntakePoolData, id: unknown) {
  if (!string(id)) throw new IntakeError("请提供工单编号");
  const ticket = pool.tickets.find(t => t.id === id);
  if (!ticket) throw new IntakeError("工单不存在", 404);
  return ticket;
}

export async function submitExternalDemand(args: Fields, clarification?: Clarification) {
  const title = string(args.title);
  const content = string(args.content);
  if (!title || !content) throw new IntakeError("需求标题和内容不能为空");
  const created = await writeIntakePool(pool => {
    const last = pool.tickets.reduce((max, t) => {
      const match = /^EXT-(\d+)$/.exec(t.id);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 1000);
    const source = string(args.source) || "其他";
    const isManual = source === "手动创建";
    const ticket: IntakeTicket = {
      ...blankTicket(`EXT-${last + 1}`), title, content, source_type: "other",
      source_label: source, product: source, module: string(args.module),
      submitter: string(args.submitter), dept: isManual ? "产品手动创建" : `外部 MCP（${source}）`,
      helpdesk_status: isManual ? "手动创建" : "外部入池", created_at: new Date().toISOString(),
      ...(clarification ? { clarification } : {}),
    };
    pool.tickets.unshift(ticket);
    return { ticket };
  });
  try {
    return await runIntakeCodeCheck(created.ticket.id);
  } catch {
    return created;
  }
}

function localDate(date: Date) {
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function extractNumericIds(value: unknown): string[] {
  const raw = value == null ? "" : String(value);
  return raw.match(/\d+/g) ?? [];
}

function inferOwnerIdsByName(records: Fields[], pmName: string): string[] {
  const cleanName = pmName.trim();
  if (!cleanName) return [];
  const inferred = new Set<string>();
  for (const row of records) {
    if (string(row.productManagerNickname) === cleanName) {
      for (const id of extractNumericIds(row.product_manager)) {
        inferred.add(id);
      }
    }
  }
  return Array.from(inferred);
}

export async function syncFromHelpdesk({ ids, days = 30 }: Fields = {}) {
  const cfg = await readConfig();
  if (!cfg.helpdeskApiKey || !cfg.helpdeskPmName) throw new IntakeError("请先在设置的 Helpdesk 页填写我的姓名和 API Key");
  if ((ids !== undefined && typeof ids !== "string") || typeof days !== "number" || !Number.isSafeInteger(days) || days < 0) {
    throw new IntakeError("ids 应为编号字符串，days 应为非负整数");
  }
  const end = new Date(), start = new Date(end);
  start.setDate(start.getDate() - days);
  const manualIds = string(ids);
  const url = cfg.helpdeskMcpUrl || DEFAULT_HELPDESK_MCP_URL;
  const pageSize = 200;
  const maxPages = 10;
  const records: Fields[] = [];
  const seenIds = new Set<string>();
  try {
    const init = await httpRpcRequest(url, undefined, undefined, {
      jsonrpc: "2.0", id: 1, method: "initialize", params: {
        protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "pm-work", version: "0.1" },
      },
    });
    const headers = { "MCP-Protocol-Version": string(init.rpc?.result?.protocolVersion) || "2025-03-26" };
    await httpRpcRequest(url, headers, init.sessionId, { jsonrpc: "2.0", method: "notifications/initialized" }, false);

    const callDemandOrder = async (callId: number, toolArgs: Fields) => {
      const { rpc } = await httpRpcRequest(url, headers, init.sessionId, {
        jsonrpc: "2.0", id: callId, method: "tools/call", params: {
          name: "get_demand_order_info", arguments: { ...toolArgs, api_key: cfg.helpdeskApiKey },
        },
      });
      if (rpc?.result?.isError || !Array.isArray(rpc?.result?.content)) throw new Error();
      const text = rpc.result.content.filter(object).map(block => string(block.text)).join("\n");
      return parseHelpdeskPythonDicts(text).filter(row => row.id != null && String(row.id).trim());
    };

    if (manualIds) {
      for (const row of await callDemandOrder(2, { ids: manualIds })) {
        const id = String(row.id).trim();
        if (!seenIds.has(id)) {
          seenIds.add(id);
          records.push(row);
        }
      }
    } else {
      const startDate = localDate(start);
      const endDate = localDate(end);
      for (let page = 0; page < maxPages; page++) {
        const batch = await callDemandOrder(2 + page, {
          start_date: startDate,
          end_date: endDate,
          max_results: pageSize,
          offset: page * pageSize,
        });
        for (const row of batch) {
          const id = String(row.id).trim();
          if (!seenIds.has(id)) {
            seenIds.add(id);
            records.push(row);
          }
        }
        if (batch.length < pageSize) break;
      }
    }
  } catch {
    // A remote error can echo the API key supplied in tool arguments.
    throw new IntakeError("Helpdesk 请求失败，请检查地址、API Key 和服务状态", 502);
  }
  const statuses = (cfg.helpdeskStatusFilter || "").split(",").map(s => s.trim()).filter(Boolean);
  const pmName = cfg.helpdeskPmName.trim();
  const ownerIds = new Set<string>([
    ...extractNumericIds(cfg.helpdeskPmId),
    ...inferOwnerIdsByName(records, pmName),
  ]);
  const matched = manualIds ? records : records.filter(row => {
    const nameText = [row.productManagerNickname, row.cloud_pm]
      .map(v => String(v ?? "")).join(" ");
    const rowIds = new Set<string>([
      ...extractNumericIds(row.product_manager),
      ...extractNumericIds(row.orther_product_manager),
    ]);
    const ownerMatched =
      (Boolean(pmName) && nameText.includes(pmName)) ||
      Array.from(ownerIds).some(ownerId => rowIds.has(ownerId));
    return (!statuses.length || statuses.includes(string(row.status))) &&
      (string(row.cloudModuleName) + string(row.cloudProductName)).includes(cfg.helpdeskModuleFilter || "") &&
      ownerMatched;
  });
  const addedIds: string[] = [];
  const res = await writeIntakePool(pool => {
    const byId = new Map(pool.tickets.map(t => [t.id, t]));
    let added = 0;
    for (const row of matched) {
      const id = String(row.id);
      const existing = byId.get(id);
      if (existing) {
        if (typeof row.status === "string") existing.helpdesk_status = row.status;
        continue;
      }
      const ticket = {
        ...blankTicket(id), title: string(row.title), content: string(row.content),
        helpdesk_status: string(row.status), product: string(row.cloudProductName),
        module: string(row.cloudModuleName), submitter: string(row.actorNickname), dept: string(row.dept_name),
        created_at: string(row.createdDate), examiner: string(row.cloudExaminer),
        examiner_at: string(row.cloud_gmt_examiner), reviewer: string(row.cloud_reviewer) || string(row.productManagerNickname),
        reviewer_at: string(row.cloud_gmt_reviewer),
        helpdesk_url: `https://helpdesk.tcsl.com.cn/main/demandOrder/detail?id=${encodeURIComponent(id)}`,
      };
      byId.set(id, ticket);
      pool.tickets.unshift(ticket);
      addedIds.push(id);
      added++;
    }
    return { fetched: records.length, matched: matched.length, added };
  });
  if (addedIds.length) {
    after(async () => {
      for (const id of addedIds) {
        try {
          await runIntakeCodeCheck(id);
        } catch {
          // Keep the synced ticket available for a manual code check.
        }
      }
    });
  }
  return res;
}

export function updateIntakeTicket(body: Fields) {
  return writeIntakePool(pool => {
    const ticket = findTicket(pool, body.id);
    if (body.pool_status !== undefined) {
      const status = statuses.find(s => s === body.pool_status);
      if (!status) throw new IntakeError("工单状态无效");
      if (status === "in_workbench" && !ticket.pm_work_id) throw new IntakeError("请先将工单流向工作台");
      ticket.pool_status = status;
    }
    for (const field of ["pm_note", "status_reason", "workbench_title"] as const) {
      if (body[field] === undefined) continue;
      if (typeof body[field] !== "string") throw new IntakeError("工单字段格式无效");
      ticket[field] = body[field].trim();
    }
    return { ticket };
  });
}

export async function runIntakeCodeCheck(id: unknown) {
  const ticket = findTicket(await readIntakePool(), id);
  const cfg = await readConfig();
  const query = [ticket.title, ticket.module, ticket.content].filter(Boolean).join("\n");
  let matches;
  if (cfg.mcpServers?.length) {
    const results = await Promise.allSettled(cfg.mcpServers.map(server => queryMcpServer(server, query)));
    const successful = results.filter(result => result.status === "fulfilled");
    if (!successful.length) throw new IntakeError("代码知识库查询失败，请检查 MCP 连接", 502);
    matches = successful.flatMap(result => result.value);
  } else if (cfg.knowledgeApiKey && cfg.knowledgeSpaceId) {
    matches = await searchKnowledgeMatches(cfg.knowledgeApiKey, cfg.knowledgeSpaceId, query);
  } else {
    throw new IntakeError("请先在设置中配置代码知识库 MCP");
  }
  const findings = matches.slice(0, 8).map(m => `${m.filePath}：${m.snippet.replace(/\s+/g, " ").slice(0, 240)}`);
  return writeIntakePool(pool => {
    const latest = findTicket(pool, id);
    latest.code_checked = true;
    latest.code_findings = findings;
    return { ticket: latest };
  });
}

function setClarification(ticket: IntakeTicket, clarification: Clarification) {
  ticket.clarification = clarification;
  if (ticket.pool_status === "clarifying" || ticket.pool_status === "clarified") {
    ticket.pool_status = clarification.complete ? "clarified" : "clarifying";
  }
}

export function saveIntakeClarification(body: Fields) {
  return writeIntakePool(pool => {
    const ticket = findTicket(pool, body.id);
    const patch = body.clarification;
    if (!object(patch)) throw new IntakeError("请提供澄清记录");
    setClarification(ticket, parseIntakeClarification({ ...ticket.clarification, ...patch }));
    return { ticket };
  });
}

export async function runIntakeClarifyNext(body: Fields) {
  const id = body.id;
  let ticket = body.clarification !== undefined
    ? (await saveIntakeClarification(body)).ticket
    : findTicket(await readIntakePool(), id);
  if (!ticket.code_checked) {
    try {
      ticket = (await runIntakeCodeCheck(id)).ticket;
    } catch {
      logWarn("intake/clarify", "代码匹配未完成，继续生成澄清问题", { id });
    }
  }
  const before = JSON.stringify(ticket.clarification);
  const answered = ticket.clarification.rounds.flat();
  const prompt = [
    "你是天财商龙资深产品经理（熟悉餐饮 POS / 餐饮 8、风行供应链、吾享 CRM8 等业务线）。根据以下业务资料及所属模块语境，每轮只问 3~4 个或更少的未决问题，每题提供 2~3 个简短选项。",
    "考虑触发条件、角色、判断规则、异常和数据兼容。已回答或已跳过的问题无需再次询问。规则清晰时返回 []。",
    '只输出 JSON 数组，例如 [{"question":"如何处理？","options":["人工审核","自动通过"]}]。',
    `需求 #${ticket.id}：${ticket.title}\n来源：${ticket.source_label}｜模块：${ticket.module || ticket.product}\n${ticket.content}`,
    `代码核查：\n${ticket.code_findings.join("\n")}`,
    `已有澄清记录：\n${JSON.stringify(ticket.clarification.rounds)}`,
  ].join("\n\n");
  const result = await generateWithAgent(prompt, [], { timeoutMs: 90_000, useOutputLastMessage: true });
  const questions = parseClarificationQuestions(result, answered);
  return writeIntakePool(pool => {
    const latest = findTicket(pool, id);
    if (JSON.stringify(latest.clarification) !== before) throw new IntakeError("澄清记录已更新，请刷新后重试", 409);
    const complete = !questions.length;
    const rounds = [...latest.clarification.rounds];
    if (!complete) rounds.push(questions.map(q => ({ ...q, answer: "", skipped: false })));
    setClarification(latest, { complete, rounds });
    return { ticket: latest, complete, ai_powered: true };
  });
}

export function pushIntakeTicketToWorkbench(body: Fields) {
  return writeIntakePool(async pool => {
    const ticket = findTicket(pool, body.id);
    const title = string(body.workbench_title ?? ticket.workbench_title);
    if (!title) throw new IntakeError("请先填写工作台需求标题");
    const pmNote = string(body.pm_note ?? ticket.pm_note);
    if (!pmNote) throw new IntakeError("请先填写拍板补充说明");
    ticket.pm_note = pmNote;
    const requirement = [
      `来源：${ticket.source_label}（编号 ${ticket.id}）｜ 模块：${ticket.module || ticket.product || "-"}`,
      `原始标题：${ticket.title}`,
      ticket.content && `\n### 原始需求内容\n${ticket.content}`,
      ticket.pm_note && `\n### 产品经理拍板补充\n${ticket.pm_note}`,
      ticket.code_findings.length && `\n### 代码核查参考\n${ticket.code_findings.map(s => "- " + s).join("\n")}`,
    ].filter(Boolean).join("\n");
    const previous = ticket.pm_work_id && await getRequirementPoolRecord(ticket.pm_work_id);
    // A retry after the workbench commit but before the intake commit recovers the same ID.
    const createId = "pool_intake_" + createHash("sha256")
      .update(JSON.stringify([ticket.id, ticket.pm_work_id || ""])).digest("hex").slice(0, 32);
    const { meta } = await upsertRequirementPoolRecord({
      id: previous ? previous.id : createId, intakeCreateId: createId,
      intakeTicketId: ticket.id,
      title, content: requirement, source: "mcp",
      status: "pending", unlockedSteps: [1],
      snapshot: {
        ...createInitialState(), title, requirement,
        intakeTicketId: ticket.id,
        clarification: { requirement, ...ticket.clarification },
      },
    });
    ticket.workbench_title = title;
    ticket.pm_work_id = meta.id;
    ticket.pool_status = "in_workbench";
    return { ticket, poolMeta: meta };
  });
}

export async function syncIntakeTicketFromWorkbench(opts: {
  poolId?: string;
  intakeTicketId?: string;
  status: "in_workbench" | "suspended" | "completed";
  prdFile?: string;
}): Promise<boolean> {
  const poolId = string(opts.poolId);
  const intakeTicketId = string(opts.intakeTicketId);
  if (!poolId && !intakeTicketId) return false;

  const { matched } = await writeIntakePool(pool => {
    const ticket = pool.tickets.find(
      t =>
        (intakeTicketId && t.id === intakeTicketId) ||
        (poolId && t.pm_work_id === poolId)
    );
    if (!ticket || ticket.pool_status === "rejected") {
      return { matched: false };
    }
    if (poolId && !ticket.pm_work_id) {
      ticket.pm_work_id = poolId;
    }
    ticket.pool_status = opts.status;
    if (opts.prdFile) {
      ticket.prd_file = opts.prdFile;
    }
    return { matched: true };
  });
  return matched;
}
