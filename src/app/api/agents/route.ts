import { NextResponse } from "next/server";
import {
  detectAllAgents,
  getAgentDefinition,
  getCurrentAgentGuidePlatform,
  isAgentInstalled,
  isValidAgentId,
  isValidReasoningEffort,
  launchAgentTerminal,
  normalizeAgentPreference,
} from "@/lib/agents";
import { generateWithAgent } from "@/lib/codex";
import { withApiLogging } from "@/lib/logger";
import { readConfig, writeConfig } from "@/lib/storage";
import type { AgentCliId, AgentPreference } from "@/types/workbench";

async function buildAgentPayload(forceRefresh = false) {
  const config = await readConfig();
  const agents = await detectAllAgents(config.agentPreferences, forceRefresh);
  const selectedAgentId = config.selectedAgentId || "";
  const selected = agents.find((item) => item.id === selectedAgentId);
  const agentReady = Boolean(selected?.installed);
  return {
    platform: getCurrentAgentGuidePlatform(),
    selectedAgentId,
    agentReady,
    agents,
  };
}

export const GET = withApiLogging("agents", async (req: Request) => {
  const { searchParams } = new URL(req.url);
  const forceRefresh = searchParams.get("refresh") === "1";
  const payload = await buildAgentPayload(forceRefresh);
  return NextResponse.json(payload);
});

export const POST = withApiLogging("agents", async (req: Request) => {
  try {
    const body = (await req.json()) as {
      action?: "select" | "configure" | "test" | "login";
      agentId?: string;
      model?: string;
      effort?: string;
    };

    if (body?.action === "select") {
      const rawId = typeof body.agentId === "string" ? body.agentId.trim() : "";
      const current = await readConfig();

      if (!rawId) {
        await writeConfig({ ...current, selectedAgentId: "" });
        return NextResponse.json(await buildAgentPayload());
      }

      if (!isValidAgentId(rawId)) {
        return NextResponse.json({ error: "不支持的 AI 代理类型" }, { status: 400 });
      }

      if (!isAgentInstalled(rawId)) {
        const def = getAgentDefinition(rawId);
        return NextResponse.json(
          { error: `本机尚未安装 ${def?.name || rawId}，请先安装后再选择` },
          { status: 400 }
        );
      }

      await writeConfig({ ...current, selectedAgentId: rawId });
      return NextResponse.json(await buildAgentPayload());
    }

    if (body?.action === "configure") {
      const rawId = typeof body.agentId === "string" ? body.agentId.trim() : "";
      if (!isValidAgentId(rawId)) {
        return NextResponse.json({ error: "不支持的 AI 代理类型" }, { status: 400 });
      }
      const def = getAgentDefinition(rawId)!;
      const model = typeof body.model === "string" ? body.model.trim().slice(0, 120) : "";
      const rawEffort = typeof body.effort === "string" ? body.effort.trim() : "";
      if (!isValidReasoningEffort(rawEffort)) {
        return NextResponse.json({ error: "不支持的思考强度档位" }, { status: 400 });
      }
      const normalized = normalizeAgentPreference(def, {
        model,
        effort: rawEffort as AgentPreference["effort"],
      });

      const current = await readConfig();
      const nextPrefs: Partial<Record<AgentCliId, AgentPreference>> = {
        ...(current.agentPreferences || {}),
      };
      if (normalized.model || normalized.effort) {
        nextPrefs[rawId] = normalized;
      } else {
        delete nextPrefs[rawId];
      }

      await writeConfig({
        ...current,
        agentPreferences: nextPrefs,
      });
      return NextResponse.json(await buildAgentPayload());
    }

    if (body?.action === "test") {
      const rawId = typeof body.agentId === "string" ? body.agentId.trim() : "";
      if (!isValidAgentId(rawId)) {
        return NextResponse.json({ error: "不支持的 AI 代理类型" }, { status: 400 });
      }
      if (!isAgentInstalled(rawId)) {
        return NextResponse.json({ error: "本机尚未安装该代理 CLI" }, { status: 400 });
      }

      const startedAt = Date.now();
      const reply = (
        await generateWithAgent("请只回复 OK，不要输出任何额外说明。", [], {
          agentId: rawId as AgentCliId,
          timeoutMs: 45_000,
        })
      ).trim();

      return NextResponse.json({
        ok: true,
        reply: reply.slice(0, 80) || "OK",
        durationMs: Date.now() - startedAt,
      });
    }

    if (body?.action === "login") {
      const rawId = typeof body.agentId === "string" ? body.agentId.trim() : "";
      if (!isValidAgentId(rawId)) {
        return NextResponse.json({ error: "不支持的 AI 代理类型" }, { status: 400 });
      }
      const launched = await launchAgentTerminal(rawId);
      return NextResponse.json(launched);
    }

    return NextResponse.json({ error: "无效的操作类型" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "代理操作失败" },
      { status: 400 }
    );
  }
});
