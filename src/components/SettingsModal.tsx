"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AppWindow,
  ArrowLeft,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  SlidersHorizontal,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { AgentLogo } from "@/components/AgentLogos";
import { AppUpdatePanel, useAppUpdateBadge } from "@/components/AppUpdatePanel";
import { FolderPickerModal } from "@/components/FolderPickerModal";
import type {
  AgentCliId,
  AgentCliStatus,
  AgentReasoningEffort,
} from "@/types/workbench";

const EFFORT_LABELS: Record<AgentReasoningEffort, string> = {
  "": "默认",
  low: "低",
  medium: "中",
  high: "高",
  xhigh: "超高",
  max: "最高",
  ultra: "极限",
};

export type SettingsTab = "agents" | "knowledge" | "local-kb" | "app";

export interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  knowledgeConnected: boolean;
  knowledgeSpaceId: string;
  knowledgeApiKeyMasked: string;
  knowledgeRepoCount: number;
  localKnowledgeDir: string;
  prdArchiveDir: string;
  onClose: () => void;
  onAgentChange: (selectedAgentId: AgentCliId | "", agentReady: boolean) => void;
  onConnectKnowledge: (spaceId: string, apiKey: string) => Promise<void>;
  onDisconnectKnowledge: () => Promise<void>;
  onSaveLocalDirs: (patch: {
    localKnowledgeDir?: string;
    prdArchiveDir?: string;
  }) => Promise<void>;
}

interface AgentsApiResponse {
  selectedAgentId: AgentCliId | "";
  agentReady: boolean;
  agents: AgentCliStatus[];
  error?: string;
}

type TestResult =
  | { state: "idle" }
  | { state: "testing" }
  | { state: "ok"; durationMs: number }
  | { state: "error"; message: string };

export function SettingsModal({
  open,
  initialTab = "agents",
  knowledgeConnected,
  knowledgeSpaceId,
  knowledgeApiKeyMasked,
  knowledgeRepoCount,
  localKnowledgeDir,
  prdArchiveDir,
  onClose,
  onAgentChange,
  onConnectKnowledge,
  onDisconnectKnowledge,
  onSaveLocalDirs,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [agents, setAgents] = useState<AgentCliStatus[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState<AgentCliId | "">("");
  const [agentReady, setAgentReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<AgentCliId | "none" | null>(null);
  const [savingConfigId, setSavingConfigId] = useState<AgentCliId | null>(null);
  const [savedConfigId, setSavedConfigId] = useState<AgentCliId | null>(null);
  const [expandedConfigId, setExpandedConfigId] = useState<AgentCliId | null>(null);
  const [customModelMode, setCustomModelMode] = useState<Record<string, boolean>>({});
  const [customModelDrafts, setCustomModelDrafts] = useState<Record<string, string>>({});
  const [expandedInstallId, setExpandedInstallId] = useState<AgentCliId | null>(null);
  const [copiedKey, setCopiedKey] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});

  // Code Assistant (Knowledge MCP) states
  const [spaceIdInput, setSpaceIdInput] = useState("");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [editingKey, setEditingKey] = useState(false);
  const [connectingKey, setConnectingKey] = useState(false);
  const [knowledgeError, setKnowledgeError] = useState("");
  const [knowledgeSuccess, setKnowledgeSuccess] = useState("");

  // Local Knowledge Base & PRD Archive states
  const [folderPickerTarget, setFolderPickerTarget] = useState<
    "localKnowledgeDir" | "prdArchiveDir" | null
  >(null);
  const [savingDirTarget, setSavingDirTarget] = useState<
    "localKnowledgeDir" | "prdArchiveDir" | null
  >(null);
  const [localKbError, setLocalKbError] = useState("");
  const [localKbSuccess, setLocalKbSuccess] = useState("");
  const hasAppUpdate = useAppUpdateBadge();

  const onAgentChangeRef = useRef(onAgentChange);
  onAgentChangeRef.current = onAgentChange;

  const fetchAgents = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError("");
    try {
      const url = forceRefresh ? "/api/agents?refresh=1" : "/api/agents";
      const res = await fetch(url, { cache: "no-store" });
      const data = (await res.json()) as AgentsApiResponse;
      if (!res.ok) throw new Error(data.error || "检测代理 CLI 失败");
      const ready = Boolean(data.agentReady);
      setAgents(data.agents || []);
      setSelectedAgentId(data.selectedAgentId || "");
      setAgentReady(ready);
      onAgentChangeRef.current(data.selectedAgentId || "", ready);
    } catch (err) {
      setError(err instanceof Error ? err.message : "检测代理 CLI 失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setExpandedInstallId(null);
      setExpandedConfigId(null);
      setSavedConfigId(null);
      setError("");
      setSpaceIdInput("");
      setApiKeyInput("");
      setEditingKey(false);
      setKnowledgeError("");
      setKnowledgeSuccess("");
      setFolderPickerTarget(null);
      setLocalKbError("");
      setLocalKbSuccess("");
      return;
    }
    setActiveTab(initialTab);
    setSpaceIdInput(knowledgeSpaceId);
    void fetchAgents(false);
  }, [open, initialTab, knowledgeSpaceId, fetchAgents]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !folderPickerTarget) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, folderPickerTarget]);

  async function handleSelectAgent(targetId: AgentCliId | "") {
    setSavingId(targetId || "none");
    setError("");
    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "select", agentId: targetId }),
      });
      const data = (await res.json()) as AgentsApiResponse;
      if (!res.ok) throw new Error(data.error || "保存代理配置失败");
      const ready = Boolean(data.agentReady);
      setAgents(data.agents || []);
      setSelectedAgentId(data.selectedAgentId || "");
      setAgentReady(ready);
      onAgentChangeRef.current(data.selectedAgentId || "", ready);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存代理配置失败");
    } finally {
      setSavingId(null);
    }
  }

  async function handleSaveAgentConfig(
    agentId: AgentCliId,
    model: string,
    effort: AgentReasoningEffort
  ) {
    setSavingConfigId(agentId);
    setError("");
    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "configure",
          agentId,
          model: model.trim(),
          effort,
        }),
      });
      const data = (await res.json()) as AgentsApiResponse;
      if (!res.ok) throw new Error(data.error || "保存模型配置失败");
      setAgents(data.agents || []);
      setSavedConfigId(agentId);
      setTimeout(() => {
        setSavedConfigId((prev) => (prev === agentId ? null : prev));
      }, 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存模型配置失败");
    } finally {
      setSavingConfigId(null);
    }
  }

  async function handleTestAgent(agentId: AgentCliId) {
    setTestResults((prev) => ({ ...prev, [agentId]: { state: "testing" } }));
    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", agentId }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        durationMs?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "测试未通过");
      }
      setTestResults((prev) => ({
        ...prev,
        [agentId]: { state: "ok", durationMs: data.durationMs ?? 0 },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [agentId]: {
          state: "error",
          message: err instanceof Error ? err.message : "测试失败",
        },
      }));
    }
  }

  async function handleSubmitApiKey(e?: React.FormEvent) {
    e?.preventDefault();
    const cleanSpaceId = spaceIdInput.trim();
    const cleanKey = apiKeyInput.trim();
    if (!cleanSpaceId || !cleanKey || connectingKey || !agentReady) return;
    setConnectingKey(true);
    setKnowledgeError("");
    setKnowledgeSuccess("");
    try {
      await onConnectKnowledge(cleanSpaceId, cleanKey);
      setApiKeyInput("");
      setEditingKey(false);
      setKnowledgeSuccess("代码助手已完成校验并对接成功");
    } catch (err) {
      setKnowledgeError(
        err instanceof Error ? err.message : "对接失败，请检查 Space-Id 与 API-Key"
      );
    } finally {
      setConnectingKey(false);
    }
  }

  async function handleDisconnect() {
    if (connectingKey) return;
    setConnectingKey(true);
    setKnowledgeError("");
    setKnowledgeSuccess("");
    try {
      await onDisconnectKnowledge();
      setSpaceIdInput("");
      setApiKeyInput("");
      setEditingKey(false);
      setKnowledgeSuccess("已断开代码助手连接");
    } catch (err) {
      setKnowledgeError(err instanceof Error ? err.message : "断开连接失败");
    } finally {
      setConnectingKey(false);
    }
  }

  async function handleSaveDir(
    target: "localKnowledgeDir" | "prdArchiveDir",
    dirPath: string
  ) {
    setSavingDirTarget(target);
    setLocalKbError("");
    setLocalKbSuccess("");
    try {
      await onSaveLocalDirs({ [target]: dirPath });
      const label = target === "localKnowledgeDir" ? "本地知识库目录" : "PRD 沉淀目录";
      setLocalKbSuccess(dirPath ? `${label}已保存` : `已清除${label}`);
    } catch (err) {
      setLocalKbError(err instanceof Error ? err.message : "保存目录失败");
    } finally {
      setSavingDirTarget(null);
    }
  }

  async function handleCopy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? "" : prev));
      }, 1800);
    } catch {
      // Ignore clipboard failure
    }
  }

  if (!open) return null;

  const installedAgents = agents.filter((item) => item.installed);
  const uninstalledAgents = agents.filter((item) => !item.installed);
  const activeAgent = installedAgents.find((item) => item.id === selectedAgentId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="系统设置"
        className="flex h-[min(760px,88vh)] w-full max-w-4xl overflow-hidden rounded-[20px] border border-white/80 bg-[#fafafa] text-[#18181b] shadow-[0_24px_80px_rgba(15,23,42,0.22)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Sidebar (Orca-inspired) */}
        <aside className="hidden w-52 shrink-0 flex-col border-r border-black/[0.07] bg-[#f4f4f5]/90 p-3.5 sm:flex">
          <button
            type="button"
            onClick={onClose}
            className="mb-4 flex items-center gap-2 rounded-[10px] px-2.5 py-2 text-xs font-medium text-[#52525b] transition hover:bg-black/[0.05] hover:text-[#18181b]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>返回工作台</span>
          </button>

          <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[#a1a1aa]">
            AI 能力
          </div>
          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => setActiveTab("agents")}
              className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-xs transition ${
                activeTab === "agents"
                  ? "bg-black/[0.07] font-semibold text-[#18181b]"
                  : "font-medium text-[#52525b] hover:bg-black/[0.04] hover:text-[#18181b]"
              }`}
            >
              <Bot className="h-4 w-4 shrink-0" />
              <span>代理</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setKnowledgeError("");
                setKnowledgeSuccess("");
                setActiveTab("knowledge");
              }}
              className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-xs transition ${
                activeTab === "knowledge"
                  ? "bg-black/[0.07] font-semibold text-[#18181b]"
                  : "font-medium text-[#52525b] hover:bg-black/[0.04] hover:text-[#18181b]"
              }`}
            >
              <Code2 className="h-4 w-4 shrink-0" />
              <span className="flex-1">代码助手</span>
              {!agentReady && !loading ? (
                <Lock className="h-3 w-3 shrink-0 text-[#a1a1aa]" />
              ) : knowledgeConnected ? (
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => {
                setLocalKbError("");
                setLocalKbSuccess("");
                setActiveTab("local-kb");
              }}
              className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-xs transition ${
                activeTab === "local-kb"
                  ? "bg-black/[0.07] font-semibold text-[#18181b]"
                  : "font-medium text-[#52525b] hover:bg-black/[0.04] hover:text-[#18181b]"
              }`}
            >
              <BookOpen className="h-4 w-4 shrink-0" />
              <span className="flex-1">知识库</span>
              {localKnowledgeDir || prdArchiveDir ? (
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
              ) : null}
            </button>
          </nav>

          <div className="mt-4 px-2.5 pb-1.5 text-[11px] font-medium text-[#a1a1aa]">
            通用
          </div>
          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => setActiveTab("app")}
              className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-xs transition ${
                activeTab === "app"
                  ? "bg-black/[0.07] font-semibold text-[#18181b]"
                  : "font-medium text-[#52525b] hover:bg-black/[0.04] hover:text-[#18181b]"
              }`}
            >
              <AppWindow className="h-4 w-4 shrink-0" />
              <span className="flex-1">应用</span>
              {hasAppUpdate ? (
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500" />
              ) : null}
            </button>
          </nav>

          <div className="mt-auto rounded-[12px] border border-black/[0.06] bg-white/80 p-3 text-[11px] leading-relaxed text-[#71717a]">
            {activeTab === "agents" ? (
              <>
                工作台同一时间只需绑定{" "}
                <strong className="font-semibold text-[#18181b]">1 个</strong>{" "}
                本地代理 CLI，所有流程步骤均自动调用它。
              </>
            ) : activeTab === "knowledge" ? (
              <>
                代码助手为可选项，完成绑定后可在第一步按需开启代码检索；需先绑定本地代理 CLI 后再配置。
              </>
            ) : activeTab === "local-kb" ? (
              <>
                可分别配置本地业务文档目录（辅助澄清、流程图与 PRD 编写）以及 PRD 沉淀目录（一键导出沉淀为 Markdown）。
              </>
            ) : (
              <>
                打开 PM Work 时会自动检测新版本；检测到新版后可在窗口右上角或此处一键下载更新。
              </>
            )}
          </div>
        </aside>

        {/* Right Main Panel */}
        <div className="flex min-w-0 flex-1 flex-col bg-white">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-black/[0.07] px-6 py-4">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-[#71717a]">设置</span>
              <span className="text-[#d4d4d8]">/</span>
              <span className="font-semibold text-[#18181b]">
                {activeTab === "agents"
                  ? "代理"
                  : activeTab === "knowledge"
                    ? "代码助手"
                    : activeTab === "local-kb"
                      ? "知识库"
                      : "应用"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {/* Mobile tab switcher */}
              <div className="flex items-center gap-1 rounded-lg bg-[#f4f4f5] p-0.5 sm:hidden">
                <button
                  type="button"
                  onClick={() => setActiveTab("agents")}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                    activeTab === "agents"
                      ? "bg-white text-[#18181b] shadow-xs"
                      : "text-[#71717a]"
                  }`}
                >
                  代理
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("knowledge")}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                    activeTab === "knowledge"
                      ? "bg-white text-[#18181b] shadow-xs"
                      : "text-[#71717a]"
                  }`}
                >
                  代码助手
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("local-kb")}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                    activeTab === "local-kb"
                      ? "bg-white text-[#18181b] shadow-xs"
                      : "text-[#71717a]"
                  }`}
                >
                  知识库
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("app")}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                    activeTab === "app"
                      ? "bg-white text-[#18181b] shadow-xs"
                      : "text-[#71717a]"
                  }`}
                >
                  应用
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭设置"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#71717a] transition hover:bg-black/[0.05] hover:text-[#18181b]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-6 py-5">
            {activeTab === "agents" ? (
              <>
                {error && (
                  <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
                    {error}
                  </div>
                )}

                {!loading && !activeAgent && (
                  <div className="mb-5 rounded-xl border border-amber-200/90 bg-amber-50/80 px-4 py-3 text-xs leading-relaxed text-amber-900">
                    {installedAgents.length > 0
                      ? "当前尚未绑定代理 CLI。请在下方「已安装」列表中开启 1 个代理，工作台功能与代码助手配置即刻解锁。"
                      : "本机暂未检测到可用的代理 CLI。请先在下方「可安装」中选择任意一款完成安装与登录，再点击「刷新」检测。"}
                  </div>
                )}

                {/* Section 1: Installed */}
                <div className="mb-6">
                  <div className="mb-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#18181b]">已安装</h3>
                      <span className="rounded-full bg-[#f4f4f5] px-2.5 py-0.5 text-[11px] font-medium text-[#71717a]">
                        {loading && agents.length === 0
                          ? "检测中..."
                          : `${installedAgents.length} 已检测`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void fetchAgents(true)}
                      disabled={loading}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-[#52525b] transition hover:bg-black/[0.05] hover:text-[#18181b] disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                      <span>刷新</span>
                    </button>
                  </div>

                  <div className="overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
                    {loading && agents.length === 0 ? (
                      <div className="flex items-center justify-center gap-2 py-10 text-xs text-[#71717a]">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>正在扫描本机已安装的代理 CLI...</span>
                      </div>
                    ) : installedAgents.length === 0 ? (
                      <div className="px-5 py-8 text-center text-xs text-[#71717a]">
                        暂未检测到已安装的代理 CLI，请先在下方安装任意代理后点击「刷新」。
                      </div>
                    ) : (
                      <div className="divide-y divide-black/[0.06]">
                        {installedAgents.map((agent) => {
                          const isSelected = selectedAgentId === agent.id;
                          const isSaving = savingId === agent.id;
                          const isConfigOpen = expandedConfigId === agent.id;
                          const isSavingConfig = savingConfigId === agent.id;
                          const testResult = testResults[agent.id] || { state: "idle" };
                          const matchedModel = agent.availableModels.find(
                            (m) => m.id === agent.preference.model
                          );
                          const isCustomModel =
                            Boolean(customModelMode[agent.id]) ||
                            (Boolean(agent.preference.model) &&
                              agent.availableModels.length > 0 &&
                              !matchedModel);
                          const modelEfforts =
                            matchedModel && Array.isArray(matchedModel.efforts)
                              ? matchedModel.efforts
                              : agent.supportedEfforts;
                          const showEffortSelector =
                            agent.supportsEffort && modelEfforts.length > 0;
                          const effortChoices: AgentReasoningEffort[] = [
                            "",
                            ...modelEfforts,
                          ];
                          const draftModel =
                            customModelDrafts[agent.id] ?? agent.preference.model;

                          return (
                            <div
                              key={agent.id}
                              className="px-4 py-3.5 transition hover:bg-[#fafafa]"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <div className="flex min-w-0 items-center gap-3">
                                  <AgentLogo agentId={agent.id} className="h-9 w-9" />
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-sm font-semibold text-[#18181b]">
                                        {agent.name}
                                      </span>
                                      {isSelected && (
                                        <span className="rounded-md bg-[#18181b] px-1.5 py-0.5 text-[10px] font-medium text-white">
                                          当前使用
                                        </span>
                                      )}
                                      {agent.version && (
                                        <span className="rounded-md bg-[#f4f4f5] px-1.5 py-0.5 font-mono text-[10px] text-[#71717a]">
                                          {agent.version}
                                        </span>
                                      )}
                                      {(agent.preference.model || agent.preference.effort) && (
                                        <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                                          {[
                                            matchedModel?.label || agent.preference.model,
                                            agent.preference.effort
                                              ? EFFORT_LABELS[agent.preference.effort]
                                              : "",
                                          ]
                                            .filter(Boolean)
                                            .join(" · ")}
                                        </span>
                                      )}
                                    </div>
                                    <div className="mt-0.5 truncate font-mono text-xs text-[#71717a]">
                                      {agent.commandPreview}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setExpandedConfigId(isConfigOpen ? null : agent.id);
                                      setCustomModelDrafts((prev) => ({
                                        ...prev,
                                        [agent.id]: agent.preference.model,
                                      }));
                                    }}
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                                      isConfigOpen
                                        ? "border-[#18181b] bg-[#18181b] text-white"
                                        : "border-black/[0.1] bg-white text-[#3f3f46] hover:bg-[#f4f4f5]"
                                    }`}
                                  >
                                    <SlidersHorizontal className="h-3 w-3" />
                                    <span>模型</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => void handleTestAgent(agent.id)}
                                    disabled={testResult.state === "testing"}
                                    className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1 text-xs font-medium text-[#3f3f46] transition hover:bg-[#f4f4f5] disabled:opacity-50"
                                  >
                                    {testResult.state === "testing" ? (
                                      <>
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                        <span>测试中</span>
                                      </>
                                    ) : (
                                      <span>测试</span>
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={isSelected}
                                    aria-label={
                                      isSelected
                                        ? `取消绑定 ${agent.name}`
                                        : `绑定 ${agent.name}`
                                    }
                                    disabled={Boolean(savingId)}
                                    onClick={() =>
                                      void handleSelectAgent(isSelected ? "" : agent.id)
                                    }
                                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-50 ${
                                      isSelected ? "bg-[#18181b]" : "bg-[#e4e4e7]"
                                    }`}
                                  >
                                    <span
                                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full bg-white shadow-sm transition-transform duration-200 ${
                                        isSelected ? "translate-x-[22px]" : "translate-x-[2px]"
                                      }`}
                                    >
                                      {isSaving && (
                                        <Loader2 className="h-3 w-3 animate-spin text-[#18181b]" />
                                      )}
                                    </span>
                                  </button>
                                </div>
                              </div>

                              {/* Expandable Model & Speed/Effort Config Drawer */}
                              {isConfigOpen && (
                                <div className="mt-3 ml-12 space-y-3 rounded-xl border border-black/[0.08] bg-[#fafafa] p-3.5 text-xs">
                                  <div className="flex items-center justify-between">
                                    <span className="font-medium text-[#27272a]">
                                      模型与思考强度配置
                                    </span>
                                    {isSavingConfig ? (
                                      <span className="inline-flex items-center gap-1 text-[11px] text-[#71717a]">
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                        保存中…
                                      </span>
                                    ) : savedConfigId === agent.id ? (
                                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
                                        <Check className="h-3 w-3" />
                                        已保存
                                      </span>
                                    ) : null}
                                  </div>

                                  {/* Model selector */}
                                  <div>
                                    <label className="mb-1 block text-[11px] text-[#71717a]">
                                      模型
                                    </label>
                                    {agent.availableModels.length > 0 ? (
                                      <div className="space-y-2">
                                        <select
                                          value={
                                            isCustomModel ? "__custom__" : agent.preference.model
                                          }
                                          disabled={isSavingConfig}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            if (val === "__custom__") {
                                              setCustomModelMode((prev) => ({
                                                ...prev,
                                                [agent.id]: true,
                                              }));
                                              setCustomModelDrafts((prev) => ({
                                                ...prev,
                                                [agent.id]: agent.preference.model,
                                              }));
                                            } else {
                                              setCustomModelMode((prev) => ({
                                                ...prev,
                                                [agent.id]: false,
                                              }));
                                              const nextModel = agent.availableModels.find(
                                                (m) => m.id === val
                                              );
                                              const nextEfforts =
                                                nextModel && Array.isArray(nextModel.efforts)
                                                  ? nextModel.efforts
                                                  : agent.supportedEfforts;
                                              const nextEffort: AgentReasoningEffort =
                                                agent.preference.effort &&
                                                nextEfforts.includes(agent.preference.effort)
                                                  ? agent.preference.effort
                                                  : "";
                                              void handleSaveAgentConfig(
                                                agent.id,
                                                val,
                                                nextEffort
                                              );
                                            }
                                          }}
                                          className="w-full rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-xs text-[#18181b] focus:border-[#18181b] focus:outline-none disabled:opacity-50"
                                        >
                                          <option value="">跟随 CLI 默认模型</option>
                                          {agent.availableModels.map((m) => (
                                            <option key={m.id} value={m.id}>
                                              {m.label} ({m.id})
                                            </option>
                                          ))}
                                          <option value="__custom__">自定义模型名称…</option>
                                        </select>

                                        {isCustomModel && (
                                          <div className="flex items-center gap-2">
                                            <input
                                              type="text"
                                              value={draftModel}
                                              onChange={(e) =>
                                                setCustomModelDrafts((prev) => ({
                                                  ...prev,
                                                  [agent.id]: e.target.value,
                                                }))
                                              }
                                              onKeyDown={(e) => {
                                                if (e.key === "Enter") {
                                                  void handleSaveAgentConfig(
                                                    agent.id,
                                                    draftModel,
                                                    agent.preference.effort
                                                  );
                                                }
                                              }}
                                              placeholder="输入模型 ID（留空恢复默认）"
                                              className="flex-1 rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 font-mono text-xs text-[#18181b] focus:border-[#18181b] focus:outline-none"
                                            />
                                            <button
                                              type="button"
                                              disabled={isSavingConfig}
                                              onClick={() =>
                                                void handleSaveAgentConfig(
                                                  agent.id,
                                                  draftModel,
                                                  agent.preference.effort
                                                )
                                              }
                                              className="rounded-lg bg-[#18181b] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272a] disabled:opacity-50"
                                            >
                                              应用
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    ) : (
                                      <p className="text-xs text-[#71717a]">
                                        暂不支持选择模型
                                      </p>
                                    )}
                                    {agent.modelsHint && (
                                      <p className="mt-1.5 text-[11px] leading-relaxed text-amber-700">
                                        {agent.modelsHint}
                                      </p>
                                    )}
                                  </div>

                                  {/* Effort / Speed segmented selector */}
                                  {showEffortSelector && (
                                    <div>
                                      <div className="mb-1 flex items-center justify-between text-[11px] text-[#71717a]">
                                        <span>思考强度 / 速率</span>
                                        <span>越低越快，越高思考越深</span>
                                      </div>
                                      <div className="flex flex-wrap gap-1.5">
                                        {effortChoices.map((eff) => {
                                          const active = agent.preference.effort === eff;
                                          return (
                                            <button
                                              key={eff || "default"}
                                              type="button"
                                              disabled={isSavingConfig}
                                              onClick={() =>
                                                void handleSaveAgentConfig(
                                                  agent.id,
                                                  agent.preference.model,
                                                  eff
                                                )
                                              }
                                              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition disabled:opacity-50 ${
                                                active
                                                  ? "border-[#18181b] bg-[#18181b] text-white"
                                                  : "border-black/[0.1] bg-white text-[#52525b] hover:bg-[#f4f4f5] hover:text-[#18181b]"
                                              }`}
                                            >
                                              {EFFORT_LABELS[eff]}
                                              {eff ? ` (${eff})` : ""}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}

                              {testResult.state === "ok" && (
                                <div className="mt-2 ml-12 flex items-center gap-1.5 text-[11px] text-emerald-700">
                                  <Check className="h-3.5 w-3.5" />
                                  <span>
                                    连通正常（耗时 {(testResult.durationMs / 1000).toFixed(1)}s）
                                  </span>
                                </div>
                              )}
                              {testResult.state === "error" && (
                                <div className="mt-2 ml-12 rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                                  {testResult.message}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Section 2: Installable */}
                {uninstalledAgents.length > 0 && (
                  <div>
                    <div className="mb-2.5 flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#18181b]">可安装</h3>
                      <span className="rounded-full bg-[#f4f4f5] px-2.5 py-0.5 text-[11px] font-medium text-[#71717a]">
                        {uninstalledAgents.length} 代理
                      </span>
                    </div>

                    <div className="overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
                      <div className="divide-y divide-black/[0.06]">
                        {uninstalledAgents.map((agent) => {
                          const isExpanded = expandedInstallId === agent.id;
                          return (
                            <div key={agent.id} className="px-4 py-3.5">
                              <div className="flex items-center justify-between gap-3">
                                <div className="flex min-w-0 items-center gap-3">
                                  <AgentLogo
                                    agentId={agent.id}
                                    className="h-9 w-9 opacity-80"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                      <span className="text-sm font-medium text-[#3f3f46]">
                                        {agent.name}
                                      </span>
                                      <span className="rounded-md bg-[#f4f4f5] px-1.5 py-0.5 text-[10px] font-medium text-[#71717a]">
                                        未安装
                                      </span>
                                    </div>
                                    <div className="mt-0.5 truncate font-mono text-xs text-[#a1a1aa]">
                                      {agent.commandPreview}
                                    </div>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedInstallId(isExpanded ? null : agent.id)
                                  }
                                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-xs font-medium text-[#18181b] transition hover:bg-[#f4f4f5]"
                                >
                                  <Download className="h-3.5 w-3.5 text-[#52525b]" />
                                  <span>安装</span>
                                  {isExpanded ? (
                                    <ChevronUp className="h-3.5 w-3.5 text-[#71717a]" />
                                  ) : (
                                    <ChevronDown className="h-3.5 w-3.5 text-[#71717a]" />
                                  )}
                                </button>
                              </div>

                              {isExpanded && (
                                <div className="mt-3 ml-12 rounded-xl border border-black/[0.07] bg-[#fafafa] p-3.5 text-xs">
                                  <div className="mb-2 flex items-center gap-1.5 font-medium text-[#27272a]">
                                    <Terminal className="h-3.5 w-3.5 text-[#52525b]" />
                                    <span>
                                      在终端执行以下两步完成安装与登录，完成后点「刷新」即可选用：
                                    </span>
                                  </div>

                                  <div className="space-y-2">
                                    <div>
                                      <div className="mb-1 text-[11px] text-[#71717a]">
                                        1. 安装 CLI
                                      </div>
                                      <div className="flex items-center justify-between gap-2 rounded-lg border border-black/[0.08] bg-white px-3 py-2 font-mono text-[11px] text-[#18181b]">
                                        <code className="min-w-0 break-all">
                                          {agent.installCommand}
                                        </code>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void handleCopy(
                                              agent.installCommand,
                                              `${agent.id}-install`
                                            )
                                          }
                                          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] text-[#52525b] hover:bg-black/[0.05]"
                                        >
                                          {copiedKey === `${agent.id}-install` ? (
                                            <>
                                              <Check className="h-3 w-3 text-emerald-600" />
                                              <span className="text-emerald-700">已复制</span>
                                            </>
                                          ) : (
                                            <>
                                              <Copy className="h-3 w-3" />
                                              <span>复制</span>
                                            </>
                                          )}
                                        </button>
                                      </div>
                                    </div>

                                    <div>
                                      <div className="mb-1 text-[11px] text-[#71717a]">
                                        2. 首次授权登录
                                      </div>
                                      <div className="flex items-center justify-between gap-2 rounded-lg border border-black/[0.08] bg-white px-3 py-2 font-mono text-[11px] text-[#18181b]">
                                        <code className="min-w-0 break-all">
                                          {agent.loginCommand}
                                        </code>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void handleCopy(
                                              agent.loginCommand,
                                              `${agent.id}-login`
                                            )
                                          }
                                          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] text-[#52525b] hover:bg-black/[0.05]"
                                        >
                                          {copiedKey === `${agent.id}-login` ? (
                                            <>
                                              <Check className="h-3 w-3 text-emerald-600" />
                                              <span className="text-emerald-700">已复制</span>
                                            </>
                                          ) : (
                                            <>
                                              <Copy className="h-3 w-3" />
                                              <span>复制</span>
                                            </>
                                          )}
                                        </button>
                                      </div>
                                    </div>
                                  </div>

                                  {agent.installNote && (
                                    <p className="mt-2.5 text-[11px] text-[#71717a]">
                                      提示：{agent.installNote}
                                    </p>
                                  )}

                                  <div className="mt-3 flex items-center justify-between gap-2">
                                    <a
                                      href={agent.docsUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#52525b] underline-offset-2 hover:text-[#18181b] hover:underline"
                                    >
                                      <span>查看官方安装文档</span>
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() => void fetchAgents(true)}
                                      disabled={loading}
                                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#18181b] px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-[#27272a] disabled:opacity-50"
                                    >
                                      <RefreshCw
                                        className={`h-3 w-3 ${loading ? "animate-spin" : ""}`}
                                      />
                                      <span>我已安装，重新检测</span>
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : activeTab === "knowledge" ? (
              /* Tab 2: Code Assistant (Knowledge MCP) */
              <div className="space-y-4">
                {loading && agents.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#71717a]">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>正在检查代理 CLI 状态...</span>
                  </div>
                ) : !agentReady ? (
                  <div className="rounded-2xl border border-black/[0.08] bg-[#fafafa] p-7 text-center">
                    <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-black/[0.08] bg-white text-[#52525b] shadow-xs">
                      <Lock className="h-5 w-5" />
                    </div>
                    <h3 className="text-sm font-semibold text-[#18181b]">
                      请先绑定本地 AI 代理 CLI
                    </h3>
                    <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-[#71717a]">
                      关联代码助手需要先完成代理 CLI 接入。请先前往「代理」选择并开启 1 个已安装的本地代理，再来配置代码助手。
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab("agents")}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#18181b] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#27272a]"
                    >
                      <Bot className="h-3.5 w-3.5" />
                      <span>前往配置代理</span>
                    </button>
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] px-5 py-4">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-black/[0.08] bg-[#fafafa] text-[#18181b]">
                          <Code2 className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-semibold text-[#18181b]">
                              代码助手（知识库 MCP）
                            </h3>
                            {knowledgeConnected ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                                <CheckCircle2 className="h-3 w-3" />
                                已对接
                                {knowledgeRepoCount > 0
                                  ? ` · ${knowledgeRepoCount} 个仓库`
                                  : ""}
                              </span>
                            ) : (
                              <span className="rounded-md bg-[#f4f4f5] px-2 py-0.5 text-[11px] font-medium text-[#71717a]">
                                未对接
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[#71717a]">
                            对接后可在第一步开启「关联代码助手」，按需求自动检索相关代码与研发经验。
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-3 p-5">
                      {!knowledgeConnected || editingKey ? (
                        <form
                          onSubmit={(e) => void handleSubmitApiKey(e)}
                          className="space-y-3"
                        >
                          <div>
                            <label
                              htmlFor="settings-knowledge-space-id"
                              className="mb-1.5 block text-xs font-medium text-[#3f3f46]"
                            >
                              Space-Id
                            </label>
                            <input
                              id="settings-knowledge-space-id"
                              type="text"
                              value={spaceIdInput}
                              onChange={(e) => {
                                setSpaceIdInput(e.target.value);
                                if (knowledgeError) setKnowledgeError("");
                              }}
                              disabled={connectingKey}
                              placeholder="填写代码助手 Space-Id（例如 fd2dcdba-...）"
                              autoComplete="off"
                              className="w-full rounded-xl border border-black/[0.12] bg-white px-3.5 py-2 font-mono text-xs text-[#18181b] placeholder:font-sans placeholder:text-[#a1a1aa] focus:border-[#18181b] focus:outline-none disabled:opacity-50"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="settings-knowledge-key"
                              className="mb-1.5 block text-xs font-medium text-[#3f3f46]"
                            >
                              API-Key
                            </label>
                            <input
                              id="settings-knowledge-key"
                              type="password"
                              value={apiKeyInput}
                              onChange={(e) => {
                                setApiKeyInput(e.target.value);
                                if (knowledgeError) setKnowledgeError("");
                              }}
                              disabled={connectingKey}
                              placeholder="填写代码助手 API-Key（sk-...）"
                              autoComplete="off"
                              className="w-full rounded-xl border border-black/[0.12] bg-white px-3.5 py-2 font-mono text-xs text-[#18181b] placeholder:font-sans placeholder:text-[#a1a1aa] focus:border-[#18181b] focus:outline-none disabled:opacity-50"
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="submit"
                              disabled={
                                !spaceIdInput.trim() || !apiKeyInput.trim() || connectingKey
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#18181b] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#27272a] disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              {connectingKey ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <KeyRound className="h-3.5 w-3.5" />
                              )}
                              <span>{connectingKey ? "校验中…" : "连接并校验"}</span>
                            </button>
                            {knowledgeConnected && editingKey && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingKey(false);
                                  setSpaceIdInput(knowledgeSpaceId);
                                  setApiKeyInput("");
                                  setKnowledgeError("");
                                }}
                                disabled={connectingKey}
                                className="rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs font-medium text-[#52525b] transition hover:bg-[#f4f4f5]"
                              >
                                取消
                              </button>
                            )}
                          </div>
                        </form>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/[0.07] bg-[#fafafa] px-4 py-3">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="w-16 shrink-0 text-[#71717a]">Space-Id</span>
                              <span className="truncate font-mono text-[#18181b]">
                                {knowledgeSpaceId}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-xs">
                              <span className="w-16 shrink-0 text-[#71717a]">API-Key</span>
                              <span className="inline-flex items-center gap-1.5 font-mono text-[#18181b]">
                                <KeyRound className="h-3 w-3 text-[#71717a]" />
                                {knowledgeApiKeyMasked}
                              </span>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSpaceIdInput(knowledgeSpaceId);
                                setApiKeyInput("");
                                setEditingKey(true);
                                setKnowledgeError("");
                                setKnowledgeSuccess("");
                              }}
                              disabled={connectingKey}
                              className="rounded-lg border border-black/[0.1] bg-white px-3 py-1.5 text-xs font-medium text-[#3f3f46] transition hover:bg-[#f4f4f5] disabled:opacity-50"
                            >
                              修改配置
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDisconnect()}
                              disabled={connectingKey}
                              className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                            >
                              {connectingKey ? "处理中…" : "断开连接"}
                            </button>
                          </div>
                        </div>
                      )}

                      {knowledgeError && (
                        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
                          {knowledgeError}
                        </div>
                      )}
                      {knowledgeSuccess && (
                        <div className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-700">
                          <Check className="h-3.5 w-3.5" />
                          <span>{knowledgeSuccess}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : activeTab === "local-kb" ? (
              /* Tab 3: Local Knowledge Base & PRD Archive */
              <div className="space-y-4">
                <div className="overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
                  <div className="flex items-center gap-3 border-b border-black/[0.06] px-5 py-4">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-black/[0.08] bg-[#fafafa] text-[#18181b]">
                      <BookOpen className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-[#18181b]">
                          本地知识库目录
                        </h3>
                        {localKnowledgeDir ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            已配置
                          </span>
                        ) : (
                          <span className="rounded-md bg-[#f4f4f5] px-2 py-0.5 text-[11px] font-medium text-[#71717a]">
                            未配置
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#71717a]">
                        开启「关联本地知识库」后，检索该目录中的 Markdown / TXT / Word 文档，辅助需求澄清、流程图与 PRD 编写。
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                    <div className="min-w-0 flex-1 rounded-xl border border-black/[0.07] bg-[#fafafa] px-3.5 py-2.5 font-mono text-xs text-[#18181b]">
                      {localKnowledgeDir ? (
                        <span className="break-all">{localKnowledgeDir}</span>
                      ) : (
                        <span className="font-sans text-[#a1a1aa]">
                          暂未选择本地知识库目录
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={Boolean(savingDirTarget)}
                        onClick={() => setFolderPickerTarget("localKnowledgeDir")}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#18181b] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#27272a] disabled:opacity-50"
                      >
                        {savingDirTarget === "localKnowledgeDir" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <FolderOpen className="h-3.5 w-3.5" />
                        )}
                        <span>{localKnowledgeDir ? "更换目录" : "选择目录"}</span>
                      </button>
                      {localKnowledgeDir && (
                        <button
                          type="button"
                          disabled={Boolean(savingDirTarget)}
                          onClick={() => void handleSaveDir("localKnowledgeDir", "")}
                          className="inline-flex items-center gap-1 rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs font-medium text-[#52525b] transition hover:bg-[#f4f4f5] disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>清除</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
                  <div className="flex items-center gap-3 border-b border-black/[0.06] px-5 py-4">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-black/[0.08] bg-[#fafafa] text-[#18181b]">
                      <FolderOpen className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-[#18181b]">
                          PRD 沉淀目录
                        </h3>
                        {prdArchiveDir ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            已配置
                          </span>
                        ) : (
                          <span className="rounded-md bg-[#f4f4f5] px-2 py-0.5 text-[11px] font-medium text-[#71717a]">
                            未配置
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#71717a]">
                        在第 4 步开启「沉淀知识库」选项后，点击右上角「完结」时自动将当前 PRD 保存为 Markdown（.md）文件至此目录。
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                    <div className="min-w-0 flex-1 rounded-xl border border-black/[0.07] bg-[#fafafa] px-3.5 py-2.5 font-mono text-xs text-[#18181b]">
                      {prdArchiveDir ? (
                        <span className="break-all">{prdArchiveDir}</span>
                      ) : (
                        <span className="font-sans text-[#a1a1aa]">
                          暂未选择 PRD 沉淀目录
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={Boolean(savingDirTarget)}
                        onClick={() => setFolderPickerTarget("prdArchiveDir")}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#18181b] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#27272a] disabled:opacity-50"
                      >
                        {savingDirTarget === "prdArchiveDir" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <FolderOpen className="h-3.5 w-3.5" />
                        )}
                        <span>{prdArchiveDir ? "更换目录" : "选择目录"}</span>
                      </button>
                      {prdArchiveDir && (
                        <button
                          type="button"
                          disabled={Boolean(savingDirTarget)}
                          onClick={() => void handleSaveDir("prdArchiveDir", "")}
                          className="inline-flex items-center gap-1 rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs font-medium text-[#52525b] transition hover:bg-[#f4f4f5] disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>清除</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {localKbError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
                    {localKbError}
                  </div>
                )}
                {localKbSuccess && (
                  <div className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-700">
                    <Check className="h-3.5 w-3.5" />
                    <span>{localKbSuccess}</span>
                  </div>
                )}
              </div>
            ) : (
              <AppUpdatePanel />
            )}
          </div>
        </div>
      </div>

      <FolderPickerModal
        open={Boolean(folderPickerTarget)}
        title={
          folderPickerTarget === "prdArchiveDir"
            ? "选择 PRD 沉淀目录"
            : "选择本地知识库目录"
        }
        initialPath={
          folderPickerTarget === "prdArchiveDir"
            ? prdArchiveDir
            : localKnowledgeDir
        }
        onSelect={(selectedPath) => {
          const target = folderPickerTarget;
          setFolderPickerTarget(null);
          if (target) {
            void handleSaveDir(target, selectedPath);
          }
        }}
        onClose={() => setFolderPickerTarget(null)}
      />
    </div>
  );
}
