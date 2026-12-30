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
  Eye,
  EyeOff,
  FileUp,
  FolderOpen,
  GitBranch,
  Headset,
  Loader2,
  Lock,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Terminal,
  Trash2,
  Webhook,
  X,
} from "lucide-react";
import { AgentLogo } from "@/components/AgentLogos";
import { AppUpdatePanel, useAppUpdateBadge } from "@/components/AppUpdatePanel";
import { DingtalkMcpPanel } from "@/components/DingtalkMcpPanel";
import { FolderPickerModal } from "@/components/FolderPickerModal";
import { InboundMcpCard } from "@/components/InboundMcpCard";
import { SHOW_INTAKE_DESK } from "@/lib/feature-flags";
import type {
  AgentCliId,
  AgentCliStatus,
  AgentGuidePlatform,
  AgentReasoningEffort,
  KnowledgeBaseItem,
  KnowledgeBaseType,
  PublicMcpServerConfig,
  PublicWorkbenchConfig,
  RequirementStorageSyncResult,
  WorkbenchConfig,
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

export type SettingsTab = "agents" | "mcp" | "app" | "local-kb" | "dingtalk-mcp" | "helpdesk" | "inbound-mcp";

type HelpdeskFields = Pick<PublicWorkbenchConfig,
  "helpdeskPmName" | "helpdeskPmId" | "helpdeskStatusFilter" | "helpdeskModuleFilter" | "helpdeskMcpUrl"
>;

export type SettingsPatch = Partial<HelpdeskFields> &
  Pick<WorkbenchConfig,
    "helpdeskApiKey" | "localKnowledgeDir" | "prdArchiveDir" | "requirementStorageDir" | "intakeEnabled"
  > &
  { clearHelpdeskApiKey?: boolean };

const directoryLabels = {
  localKnowledgeDir: "本地知识库目录",
  prdArchiveDir: "PRD 沉淀目录",
  requirementStorageDir: "需求本地存放目录",
};
type DirectoryTarget = keyof typeof directoryLabels;

export interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  requirementStoragePrompt?: string;
  returnLabel?: string;
  config: PublicWorkbenchConfig;
  onClose: () => void;
  onAgentChange: (selectedAgentId: AgentCliId | "", agentReady: boolean) => void;
  onSaveMcpServer: (payload: {
    id?: string;
    name: string;
    rawConfig: string;
  }) => Promise<PublicMcpServerConfig>;
  onVerifyMcpServer: (id: string) => Promise<PublicMcpServerConfig>;
  onDeleteMcpServer: (id: string) => Promise<void>;
  onKnowledgeBasesChange?: (knowledgeBases: KnowledgeBaseItem[]) => void;
  onConfigUpdated?: (nextConfig: PublicWorkbenchConfig) => void;
  onSaveConfig: (patch: SettingsPatch) => Promise<RequirementStorageSyncResult | undefined>;
}

interface AgentsApiResponse {
  platform?: AgentGuidePlatform;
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

function IntakeToggleCard({
  enabled,
  onSaveConfig,
}: {
  enabled: boolean;
  onSaveConfig: SettingsModalProps["onSaveConfig"];
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function toggle() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await onSaveConfig({ intakeEnabled: !enabled });
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-2xl border border-black/[0.08] bg-white p-5">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[#18181b]">启用接单台</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#71717a]">
            默认开启。关闭后，顶部导航栏的「接单台」入口将置灰不可点击，设置会持久保存。
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="启用接单台"
          disabled={saving}
          onClick={() => void toggle()}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-50 ${
            enabled ? "bg-[#18181b]" : "bg-zinc-300"
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
              enabled ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2.5 text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

function HelpdeskForm({ config, onSaveConfig }: Pick<SettingsModalProps, "config" | "onSaveConfig">) {
  const [draft, setDraft] = useState<Partial<HelpdeskFields>>({});
  const [key, setKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [clearKey, setClearKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const inputClass = "mt-1.5 block w-full rounded-lg border border-black/15 px-3 py-2 text-sm disabled:bg-zinc-100";

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    setIsError(false);
    try {
      await onSaveConfig({ ...draft, helpdeskApiKey: key.trim(), clearHelpdeskApiKey: clearKey });
      setDraft({});
      setKey("");
      setShowKey(false);
      setClearKey(false);
      setMessage("Helpdesk 配置已保存");
    } catch (err) {
      setIsError(true);
      if (key) setShowKey(true);
      setMessage(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  function field(name: keyof HelpdeskFields, label: string, placeholder = "") {
    return (
      <label className="block text-xs font-medium">
        {label}
        <input
          className={inputClass}
          type={name === "helpdeskMcpUrl" ? "url" : "text"}
          required={name === "helpdeskPmName" && !clearKey}
          pattern={name === "helpdeskPmName" && !clearKey ? ".*\\S.*" : undefined}
          placeholder={placeholder}
          value={draft[name] ?? config[name]}
          onChange={(event) => setDraft({ ...draft, [name]: event.target.value })}
        />
      </label>
    );
  }

  return (
    <form onSubmit={save} onChange={() => { setMessage(""); setIsError(false); }} className="max-w-lg">
      <fieldset disabled={saving} className="space-y-5">
        {field("helpdeskPmName", "我的姓名", "请输入 Helpdesk 中的姓名")}
        <label className="block text-xs font-medium">
          Helpdesk API Key
          <div className="relative mt-1.5">
            <input
              className="block w-full rounded-lg border border-black/15 px-3 py-2 pr-10 text-sm disabled:bg-zinc-100"
              type={showKey ? "text" : "password"}
              autoComplete="new-password"
              value={key}
              disabled={clearKey}
              required={!config.helpdeskApiKeyMasked && !clearKey}
              pattern={config.helpdeskApiKeyMasked ? undefined : ".*\\S.*"}
              placeholder={config.helpdeskApiKeyMasked
                ? `已保存密钥（${config.helpdeskApiKeyMasked}），留空保持不变`
                : "请输入 Helpdesk API Key"}
              onChange={(event) => setKey(event.target.value)}
            />
            {!clearKey && (
              <button
                type="button"
                aria-label={showKey ? "隐藏 API Key" : "显示 API Key"}
                title={showKey ? "隐藏 API Key" : "显示 API Key"}
                onClick={() => setShowKey((prev) => !prev)}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-zinc-500 transition hover:text-zinc-900"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            )}
          </div>
        </label>
        {config.helpdeskApiKeyMasked && (
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={clearKey} onChange={(event) => {
              setClearKey(event.target.checked);
              setKey("");
            }} />
            保存时清除已存密钥
          </label>
        )}
        <button className="rounded-xl bg-zinc-900 px-4 py-2 text-sm text-white disabled:opacity-50" type="submit">
          {saving ? "保存中…" : "保存"}
        </button>
      </fieldset>
      {message && (
        <p role="status" className={`mt-3 text-xs ${isError ? "text-red-600" : "text-emerald-700"}`}>
          {message}
        </p>
      )}
    </form>
  );
}

function resolveSettingsTab(tab: SettingsTab): SettingsTab {
  if (!SHOW_INTAKE_DESK && (tab === "helpdesk" || tab === "inbound-mcp")) {
    return "agents";
  }
  return tab;
}

export function SettingsModal({
  open,
  initialTab = "agents",
  requirementStoragePrompt = "",
  returnLabel = "返回工作台",
  config,
  onClose,
  onAgentChange,
  onSaveMcpServer,
  onVerifyMcpServer,
  onDeleteMcpServer,
  onKnowledgeBasesChange,
  onConfigUpdated,
  onSaveConfig,
}: SettingsModalProps) {
  const { mcpServers, knowledgeBases = [], localKnowledgeDir, prdArchiveDir, requirementStorageDir } = config;
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => resolveSettingsTab(initialTab));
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
  const [launchingTerminalId, setLaunchingTerminalId] = useState<AgentCliId | null>(null);
  const [terminalNotice, setTerminalNotice] = useState<string>("");
  const [copiedKey, setCopiedKey] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});

  // Multi-MCP states
  const [showMcpForm, setShowMcpForm] = useState(false);
  const [editingMcpId, setEditingMcpId] = useState<string | null>(null);
  const [mcpNameInput, setMcpNameInput] = useState("");
  const [mcpConfigInput, setMcpConfigInput] = useState("");
  const [savingMcp, setSavingMcp] = useState(false);
  const [verifyingMcpId, setVerifyingMcpId] = useState<string | null>(null);
  const [deletingMcpId, setDeletingMcpId] = useState<string | null>(null);
  const [mcpError, setMcpError] = useState("");
  const [mcpSuccess, setMcpSuccess] = useState("");

  const [folderPickerTarget, setFolderPickerTarget] = useState<DirectoryTarget | null>(null);
  const [savingDirTarget, setSavingDirTarget] = useState<DirectoryTarget | null>(null);
  const [localKbError, setLocalKbError] = useState("");
  const [localKbSuccess, setLocalKbSuccess] = useState("");
  const [requirementStorageSync, setRequirementStorageSync] = useState<RequirementStorageSyncResult>();
  const requirementStorageButton = useRef<HTMLButtonElement>(null);
  const [showKbForm, setShowKbForm] = useState(false);
  const [editingKbId, setEditingKbId] = useState<string | null>(null);
  const [kbType, setKbType] = useState<KnowledgeBaseType>("local");
  const [kbName, setKbName] = useState("");
  const [kbLocation, setKbLocation] = useState("");
  const [kbBranch, setKbBranch] = useState("");
  const [savingKb, setSavingKb] = useState(false);
  const [syncingKbId, setSyncingKbId] = useState<string | null>(null);
  const [deletingKbId, setDeletingKbId] = useState<string | null>(null);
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
      setExpandedConfigId(null);
      setSavedConfigId(null);
      setTerminalNotice("");
      setError("");
      setShowMcpForm(false);
      setEditingMcpId(null);
      setMcpNameInput("");
      setMcpConfigInput("");
      setMcpError("");
      setMcpSuccess("");
      setFolderPickerTarget(null);
      setLocalKbError("");
      setLocalKbSuccess("");
      return;
    }
    setActiveTab(resolveSettingsTab(initialTab));
    void fetchAgents(false);
  }, [open, initialTab, fetchAgents]);

  useEffect(() => {
    if (!open || activeTab !== "local-kb" || !requirementStoragePrompt) return;
    const button = requirementStorageButton.current;
    button?.scrollIntoView({ block: "center" });
    button?.focus({ preventScroll: true });
  }, [open, activeTab, requirementStoragePrompt]);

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

  async function handleOneClickLogin(agentId: AgentCliId, agentName: string) {
    if (launchingTerminalId) return;
    setLaunchingTerminalId(agentId);
    setError("");
    setTerminalNotice("");
    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "login", agentId }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "无法打开系统终端");
      }
      setTerminalNotice(`已在系统终端为您启动 ${agentName} 授权登录，请在终端完成授权后点击「测试」。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "打开系统终端失败");
    } finally {
      setLaunchingTerminalId(null);
    }
  }

  function openAddMcpForm() {
    setEditingMcpId(null);
    setMcpNameInput("");
    setMcpConfigInput("");
    setMcpError("");
    setMcpSuccess("");
    setShowMcpForm(true);
  }

  function openEditMcpForm(server: PublicMcpServerConfig) {
    setEditingMcpId(server.id);
    setMcpNameInput(server.name);
    setMcpConfigInput("");
    setMcpError("");
    setMcpSuccess("");
    setShowMcpForm(true);
  }

  async function handleSubmitMcp(e?: React.FormEvent) {
    e?.preventDefault();
    const rawConfig = mcpConfigInput.trim();
    const name = mcpNameInput.trim();
    if ((!rawConfig && !editingMcpId) || savingMcp || !agentReady) return;
    setSavingMcp(true);
    setMcpError("");
    setMcpSuccess("");
    try {
      const saved = await onSaveMcpServer({
        id: editingMcpId ?? undefined,
        name,
        rawConfig,
      });
      setShowMcpForm(false);
      setEditingMcpId(null);
      setMcpNameInput("");
      setMcpConfigInput("");
      setMcpSuccess(
        `「${saved.name}」已连接并校验成功${saved.toolCount > 0 ? `（共 ${saved.toolCount} 个可用工具）` : ""}`
      );
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : "MCP 连接校验失败，请检查配置代码");
    } finally {
      setSavingMcp(false);
    }
  }

  async function handleVerifyMcp(server: PublicMcpServerConfig) {
    if (verifyingMcpId || savingMcp) return;
    setVerifyingMcpId(server.id);
    setMcpError("");
    setMcpSuccess("");
    try {
      const verified = await onVerifyMcpServer(server.id);
      setMcpSuccess(
        `「${verified.name}」校验通过${verified.toolCount > 0 ? `（共 ${verified.toolCount} 个可用工具）` : ""}`
      );
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : `「${server.name}」连接校验失败`);
    } finally {
      setVerifyingMcpId(null);
    }
  }

  async function handleDeleteMcp(server: PublicMcpServerConfig) {
    if (deletingMcpId || savingMcp) return;
    setDeletingMcpId(server.id);
    setMcpError("");
    setMcpSuccess("");
    try {
      await onDeleteMcpServer(server.id);
      if (editingMcpId === server.id) {
        setEditingMcpId(null);
        setShowMcpForm(false);
      }
      setMcpSuccess(`已删除 MCP「${server.name}」`);
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : "删除 MCP 失败");
    } finally {
      setDeletingMcpId(null);
    }
  }

  async function handleSaveDir(
    target: DirectoryTarget,
    dirPath: string
  ) {
    setSavingDirTarget(target);
    if (target === "requirementStorageDir") setRequirementStorageSync(undefined);
    setLocalKbError("");
    setLocalKbSuccess("");
    try {
      const sync = await onSaveConfig({ [target]: dirPath });
      if (target === "requirementStorageDir" && sync) {
        setRequirementStorageSync(sync);
      } else {
        const label = directoryLabels[target];
        setLocalKbSuccess(dirPath ? `${label}已保存` : `已清除${label}`);
      }
    } catch (err) {
      setLocalKbError(err instanceof Error ? err.message : "保存目录失败");
    } finally {
      setSavingDirTarget(null);
    }
  }

  function openAddKbForm() {
    setEditingKbId(null);
    setKbType("local");
    setKbName("");
    setKbLocation("");
    setKbBranch("");
    setLocalKbError("");
    setLocalKbSuccess("");
    setShowKbForm(true);
  }

  function openEditKbForm(item: KnowledgeBaseItem) {
    setEditingKbId(item.id);
    setKbType(item.type);
    setKbName(item.name);
    setKbLocation(item.location);
    setKbBranch(item.branch || "");
    setLocalKbError("");
    setLocalKbSuccess("");
    setShowKbForm(true);
  }

  async function handleSaveKb(e: React.FormEvent) {
    e.preventDefault();
    setSavingKb(true);
    setLocalKbError("");
    setLocalKbSuccess("");
    try {
      const res = await fetch("/api/knowledge-bases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingKbId ?? undefined,
          name: kbName.trim(),
          type: kbType,
          location: kbLocation.trim(),
          branch: kbType === "git" ? kbBranch.trim() : "",
        }),
      });
      const json = (await res.json()) as {
        knowledgeBases?: KnowledgeBaseItem[];
        item?: KnowledgeBaseItem;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "保存知识库失败");
      }
      if (json.knowledgeBases) {
        onKnowledgeBasesChange?.(json.knowledgeBases);
      }
      setShowKbForm(false);
      setEditingKbId(null);
      setLocalKbSuccess(
        kbType === "git"
          ? `知识库「${json.item?.name || kbName}」已保存并同步`
          : `知识库「${json.item?.name || kbName}」已保存`
      );
    } catch (err) {
      setLocalKbError(err instanceof Error ? err.message : "保存知识库失败");
    } finally {
      setSavingKb(false);
    }
  }

  async function handleSyncKb(item: KnowledgeBaseItem) {
    setSyncingKbId(item.id);
    setLocalKbError("");
    setLocalKbSuccess("");
    try {
      const res = await fetch("/api/knowledge-bases", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });
      const json = (await res.json()) as {
        knowledgeBases?: KnowledgeBaseItem[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "同步 Git 知识库失败");
      }
      if (json.knowledgeBases) {
        onKnowledgeBasesChange?.(json.knowledgeBases);
      }
      setLocalKbSuccess(`Git 知识库「${item.name}」已拉取最新内容`);
    } catch (err) {
      setLocalKbError(err instanceof Error ? err.message : "同步 Git 知识库失败");
    } finally {
      setSyncingKbId(null);
    }
  }

  async function handleDeleteKb(item: KnowledgeBaseItem) {
    setDeletingKbId(item.id);
    setLocalKbError("");
    setLocalKbSuccess("");
    try {
      const res = await fetch(`/api/knowledge-bases?id=${encodeURIComponent(item.id)}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as {
        knowledgeBases?: KnowledgeBaseItem[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "删除知识库失败");
      }
      if (json.knowledgeBases) {
        onKnowledgeBasesChange?.(json.knowledgeBases);
      }
      if (editingKbId === item.id) {
        setEditingKbId(null);
        setShowKbForm(false);
      }
      setLocalKbSuccess(`已移除知识库「${item.name}」`);
    } catch (err) {
      setLocalKbError(err instanceof Error ? err.message : "删除知识库失败");
    } finally {
      setDeletingKbId(null);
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
            <span>{returnLabel}</span>
          </button>

          <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[#a1a1aa]">
            通用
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
                setMcpError("");
                setMcpSuccess("");
                setActiveTab("mcp");
              }}
              className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-xs transition ${
                activeTab === "mcp"
                  ? "bg-black/[0.07] font-semibold text-[#18181b]"
                  : "font-medium text-[#52525b] hover:bg-black/[0.04] hover:text-[#18181b]"
              }`}
            >
              <Plug className="h-4 w-4 shrink-0" />
              <span className="flex-1">MCP 服务</span>
              {!agentReady && !loading ? (
                <Lock className="h-3 w-3 shrink-0 text-[#a1a1aa]" />
              ) : mcpServers.length > 0 ? (
                <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                  {mcpServers.length}
                </span>
              ) : null}
            </button>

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

          <div className="mt-4 px-2.5 pb-1.5 text-[11px] font-medium text-[#a1a1aa]">
            工作台
          </div>
          <nav className="space-y-1">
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
              {knowledgeBases.length > 0 || prdArchiveDir || requirementStorageDir ? (
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("dingtalk-mcp")}
              className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-xs transition ${
                activeTab === "dingtalk-mcp"
                  ? "bg-black/[0.07] font-semibold text-[#18181b]"
                  : "font-medium text-[#52525b] hover:bg-black/[0.04] hover:text-[#18181b]"
              }`}
            >
              <FileUp className="h-4 w-4 shrink-0" />
              <span className="flex-1">钉钉文档</span>
              {config.dingtalkMcp?.configured ? (
                <span aria-label="已配置" className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
              ) : null}
            </button>
          </nav>

          {SHOW_INTAKE_DESK && (
            <>
              <div className="mt-4 px-2.5 pb-1.5 text-[11px] font-medium text-[#a1a1aa]">
                接单台
              </div>
              <nav className="space-y-1">
                <button
                  type="button"
                  onClick={() => setActiveTab("helpdesk")}
                  className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-xs transition ${
                    activeTab === "helpdesk"
                      ? "bg-black/[0.07] font-semibold text-[#18181b]"
                      : "font-medium text-[#52525b] hover:bg-black/[0.04] hover:text-[#18181b]"
                  }`}
                >
                  <Headset className="h-4 w-4 shrink-0" />
                  <span className="flex-1">Helpdesk</span>
                  {!config.intakeEnabled ? (
                    <Lock className="h-3 w-3 shrink-0 text-[#a1a1aa]" />
                  ) : config.helpdeskConfigured ? (
                    <span aria-label="已配置" className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  ) : null}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("inbound-mcp")}
                  className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-xs transition ${
                    activeTab === "inbound-mcp"
                      ? "bg-black/[0.07] font-semibold text-[#18181b]"
                      : "font-medium text-[#52525b] hover:bg-black/[0.04] hover:text-[#18181b]"
                  }`}
                >
                  <Webhook className="h-4 w-4 shrink-0" />
                  <span className="flex-1">对外 MCP</span>
                </button>
              </nav>
            </>
          )}

          <div className="mt-auto rounded-[12px] border border-black/[0.06] bg-white/80 p-3 text-[11px] leading-relaxed text-[#71717a]">
            {activeTab === "agents" ? (
              <>
                同一时间只需绑定{" "}
                <strong className="font-semibold text-[#18181b]">1 个</strong>{" "}
                {SHOW_INTAKE_DESK
                  ? "本地代理 CLI，工作台与接单台的 AI 步骤均自动调用它。"
                  : "本地代理 CLI，工作台的 AI 步骤均自动调用它。"}
              </>
            ) : activeTab === "mcp" ? (
              <>
                {SHOW_INTAKE_DESK
                  ? "支持添加多个外部 MCP（如代码助手、文档库等），配置校验通过后可用于工作台第一步及接单台代码现状匹配。"
                  : "支持添加多个外部 MCP（如代码助手、文档库等），配置校验通过后可用于工作台第一步需求澄清。"}
              </>
            ) : activeTab === "local-kb" ? (
              <>
                可分别配置本地业务文档目录（辅助澄清、流程图与 PRD 编写）以及 PRD 沉淀目录（一键导出沉淀为 Markdown）。
              </>
            ) : activeTab === "dingtalk-mcp" ? (
              <>
                配置钉钉文档 MCP 后，可在工作台第 4 步将最终 PRD 一键导入至钉钉在线文档。
              </>
            ) : activeTab === "helpdesk" ? (
              "填写 Helpdesk 姓名和 API Key 即可同步你的待处理需求工单。"
            ) : activeTab === "inbound-mcp" ? (
              "开启对外 MCP 服务后，Cursor、Claude、Antigravity 等外部客户端可直接将需求推送至接单台第一级并查询进度。"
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
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.07] px-3 py-4 sm:px-6">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-[#71717a]">设置</span>
              <span className="text-[#d4d4d8]">/</span>
              <span className="text-[#71717a]">
                {activeTab === "local-kb" || activeTab === "dingtalk-mcp"
                  ? "工作台"
                  : activeTab === "helpdesk" || activeTab === "inbound-mcp"
                    ? "接单台"
                    : "通用"}
              </span>
              <span className="text-[#d4d4d8]">/</span>
              <span className="font-semibold text-[#18181b]">
                {activeTab === "agents"
                  ? "代理"
                  : activeTab === "mcp"
                    ? "MCP 服务"
                    : activeTab === "local-kb"
                      ? "知识库"
                      : activeTab === "dingtalk-mcp"
                        ? "钉钉文档"
                        : activeTab === "helpdesk"
                          ? "Helpdesk"
                          : activeTab === "inbound-mcp"
                            ? "对外 MCP"
                            : "应用"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {/* Mobile tab switcher */}
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#f4f4f5] p-0.5 sm:hidden">
                <button
                  type="button"
                  onClick={() => setActiveTab("agents")}
                  className={`rounded-md px-2 py-1 text-xs font-medium ${
                    activeTab === "agents"
                      ? "bg-white text-[#18181b] shadow-xs"
                      : "text-[#71717a]"
                  }`}
                >
                  代理
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("mcp")}
                  className={`rounded-md px-2 py-1 text-xs font-medium ${
                    activeTab === "mcp"
                      ? "bg-white text-[#18181b] shadow-xs"
                      : "text-[#71717a]"
                  }`}
                >
                  MCP
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("app")}
                  className={`rounded-md px-2 py-1 text-xs font-medium ${
                    activeTab === "app"
                      ? "bg-white text-[#18181b] shadow-xs"
                      : "text-[#71717a]"
                  }`}
                >
                  应用
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("local-kb")}
                  className={`rounded-md px-2 py-1 text-xs font-medium ${
                    activeTab === "local-kb"
                      ? "bg-white text-[#18181b] shadow-xs"
                      : "text-[#71717a]"
                  }`}
                >
                  知识库
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("dingtalk-mcp")}
                  className={`rounded-md px-2 py-1 text-xs font-medium ${
                    activeTab === "dingtalk-mcp"
                      ? "bg-white text-[#18181b] shadow-xs"
                      : "text-[#71717a]"
                  }`}
                >
                  钉钉文档
                </button>
                {SHOW_INTAKE_DESK && (
                  <>
                    <button
                      type="button"
                      onClick={() => setActiveTab("helpdesk")}
                      className={`rounded-md px-2 py-1 text-xs font-medium ${
                        activeTab === "helpdesk" ? "bg-white text-[#18181b] shadow-xs" : "text-[#71717a]"
                      }`}
                    >
                      Helpdesk
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("inbound-mcp")}
                      className={`rounded-md px-2 py-1 text-xs font-medium ${
                        activeTab === "inbound-mcp"
                          ? "bg-white text-[#18181b] shadow-xs"
                          : "text-[#71717a]"
                      }`}
                    >
                      对外 MCP
                    </button>
                  </>
                )}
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

                {terminalNotice && (
                  <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/90 px-4 py-2.5 text-xs text-blue-800">
                    <div className="flex items-center gap-2">
                      <Terminal className="h-3.5 w-3.5 shrink-0" />
                      <span>{terminalNotice}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTerminalNotice("")}
                      className="rounded p-0.5 text-blue-600 hover:bg-blue-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {!loading && !activeAgent && (
                  <div className="mb-5 rounded-xl border border-amber-200/90 bg-amber-50/80 px-4 py-3 text-xs leading-relaxed text-amber-900">
                    {installedAgents.length > 0
                      ? "当前尚未绑定代理 CLI。请在下方「已安装」列表中开启 1 个代理，工作台功能与 MCP 配置即刻解锁。"
                      : "本机暂未检测到可用的代理 CLI。请先自主安装任意一款（推荐下方 Qoder CLI），完成后点击「刷新检测」即可选用。"}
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
                                    <div className="mt-0.5 truncate text-xs text-[#71717a]">
                                      {agent.description}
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
                                <div className="mt-2 ml-12 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                                  <span className="min-w-0 flex-1">{testResult.message}</span>
                                  <button
                                    type="button"
                                    onClick={() => void handleOneClickLogin(agent.id, agent.name)}
                                    disabled={launchingTerminalId === agent.id}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-0.5 text-[11px] font-medium text-red-700 transition hover:bg-red-100/60 disabled:opacity-50"
                                  >
                                    <Terminal className="h-3 w-3" />
                                    <span>去终端登录</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Section 2: Uninstalled (always expanded, clean refresh-only action) */}
                {uninstalledAgents.length > 0 && (
                  <div>
                    <div className="mb-2.5 flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#18181b]">
                        其他支持的代理
                      </h3>
                      <span className="rounded-full bg-[#f4f4f5] px-2.5 py-0.5 text-[11px] font-medium text-[#71717a]">
                        {uninstalledAgents.length} 未安装
                      </span>
                    </div>

                    <div className="overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
                      <div className="divide-y divide-black/[0.06]">
                        {uninstalledAgents.map((agent) => (
                          <div
                            key={agent.id}
                            className="flex items-center justify-between gap-3 px-4 py-3.5"
                          >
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
                                <div className="mt-0.5 truncate text-xs text-[#71717a]">
                                  请自主安装后点击「刷新检测」
                                </div>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => void fetchAgents(true)}
                              disabled={loading}
                              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-xs font-medium text-[#18181b] transition hover:bg-[#f4f4f5] disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 text-[#52525b] ${loading ? "animate-spin" : ""}`}
                              />
                              <span>刷新检测</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : activeTab === "mcp" ? (
              /* Tab 2: Multi-MCP Settings */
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
                      配置 MCP 需要先完成代理 CLI 接入。请先前往「代理」选择并开启 1 个已安装的本地代理，再来添加 MCP。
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
                  <>
                    {/* Header bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-semibold text-[#18181b]">MCP 服务</h3>
                          <span className="rounded-full bg-[#f4f4f5] px-2.5 py-0.5 text-[11px] font-medium text-[#71717a]">
                            已配置 {mcpServers.length} 个
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#71717a]">
                          支持添加多个 MCP（HTTP / Stdio），直接粘贴配置代码并校验；配置后可用于工作台第一步及接单台代码现状匹配。
                        </p>
                      </div>
                      {!showMcpForm && mcpServers.length > 0 && (
                        <button
                          type="button"
                          onClick={openAddMcpForm}
                          disabled={savingMcp}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#18181b] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#27272a] disabled:opacity-45"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>添加 MCP</span>
                        </button>
                      )}
                    </div>

                    {mcpError && (
                      <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                        {mcpError}
                      </div>
                    )}
                    {mcpSuccess && (
                      <div className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700">
                        <Check className="h-3.5 w-3.5 shrink-0" />
                        <span>{mcpSuccess}</span>
                      </div>
                    )}

                    {/* Configured MCP list */}
                    {mcpServers.length > 0 && (
                      <div className="space-y-2.5">
                        {mcpServers.map((server) => {
                          const isVerifying = verifyingMcpId === server.id;
                          const isDeleting = deletingMcpId === server.id;
                          return (
                            <div
                              key={server.id}
                              className="rounded-2xl border border-black/[0.08] bg-white px-4 py-3.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex min-w-0 items-center gap-3">
                                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-black/[0.08] bg-[#fafafa] text-[#18181b]">
                                    <Plug className="h-4 w-4" />
                                  </span>
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <h4 className="text-sm font-semibold text-[#18181b]">
                                        {server.name}
                                      </h4>
                                      <span className="rounded-md bg-[#f4f4f5] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-[#52525b]">
                                        {server.transport}
                                      </span>
                                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                                        <CheckCircle2 className="h-3 w-3" />
                                        已对接
                                      </span>
                                      {server.toolCount > 0 && (
                                        <span className="rounded-md bg-[#f4f4f5] px-2 py-0.5 text-[11px] font-medium text-[#52525b]">
                                          {server.toolCount} 个工具
                                        </span>
                                      )}
                                    </div>
                                    {server.endpointSummary && (
                                      <p
                                        className="mt-1 truncate font-mono text-[11px] text-[#71717a]"
                                        title={server.endpointSummary}
                                      >
                                        {server.endpointSummary}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => void handleVerifyMcp(server)}
                                    disabled={isVerifying || isDeleting || savingMcp}
                                    className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#3f3f46] transition hover:bg-[#f4f4f5] disabled:opacity-50"
                                  >
                                    {isVerifying ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <RefreshCw className="h-3 w-3" />
                                    )}
                                    <span>{isVerifying ? "校验中…" : "重新校验"}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditMcpForm(server)}
                                    disabled={isVerifying || isDeleting || savingMcp}
                                    className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#3f3f46] transition hover:bg-[#f4f4f5] disabled:opacity-50"
                                  >
                                    <Pencil className="h-3 w-3" />
                                    <span>编辑</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteMcp(server)}
                                    disabled={isVerifying || isDeleting || savingMcp}
                                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                                  >
                                    {isDeleting ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Trash2 className="h-3 w-3" />
                                    )}
                                    <span>删除</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Add / Edit MCP Form */}
                    {(showMcpForm || mcpServers.length === 0) && (
                      <div className="overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
                        <div className="flex items-center justify-between border-b border-black/[0.06] px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <Plug className="h-4 w-4 text-[#18181b]" />
                            <h4 className="text-sm font-semibold text-[#18181b]">
                              {editingMcpId ? "编辑 MCP 配置" : "添加 MCP"}
                            </h4>
                          </div>
                          {mcpServers.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setShowMcpForm(false);
                                setEditingMcpId(null);
                                setMcpNameInput("");
                                setMcpConfigInput("");
                                setMcpError("");
                              }}
                              disabled={savingMcp}
                              className="text-xs text-[#71717a] transition hover:text-[#18181b]"
                            >
                              收起
                            </button>
                          )}
                        </div>

                        <form
                          onSubmit={(e) => void handleSubmitMcp(e)}
                          className="space-y-3.5 p-5"
                        >
                          <div>
                            <label
                              htmlFor="settings-mcp-name"
                              className="mb-1.5 block text-xs font-medium text-[#3f3f46]"
                            >
                              MCP 名称
                            </label>
                            <input
                              id="settings-mcp-name"
                              type="text"
                              value={mcpNameInput}
                              onChange={(e) => {
                                setMcpNameInput(e.target.value);
                                if (mcpError) setMcpError("");
                              }}
                              disabled={savingMcp}
                              placeholder="自定义名称（例如：代码助手、钉钉文档；留空将自动使用配置键名）"
                              autoComplete="off"
                              className="w-full rounded-xl border border-black/[0.12] bg-white px-3.5 py-2 text-xs text-[#18181b] placeholder:text-[#a1a1aa] focus:border-[#18181b] focus:outline-none disabled:opacity-50"
                            />
                          </div>

                          <div>
                            <div className="mb-1.5 flex items-center justify-between">
                              <label
                                htmlFor="settings-mcp-config"
                                className="text-xs font-medium text-[#3f3f46]"
                              >
                                MCP 配置代码（JSON）
                              </label>
                              <span className="text-[11px] text-[#a1a1aa]">
                                支持直接粘贴 mcpServers JSON 或单条配置
                              </span>
                            </div>
                            <textarea
                              id="settings-mcp-config"
                              rows={8}
                              value={mcpConfigInput}
                              onChange={(e) => {
                                setMcpConfigInput(e.target.value);
                                if (mcpError) setMcpError("");
                              }}
                              disabled={savingMcp}
                              spellCheck={false}
                              placeholder={
                                editingMcpId
                                  ? "粘贴新的 MCP JSON 配置以替换；仅修改名称时可留空，点击连接并校验将沿用原配置"
                                  : `{\n  "mcpServers": {\n    "my-mcp": {\n      "url": "https://example.com/mcp/",\n      "headers": {\n        "Authorization": "Bearer ..."\n      }\n    }\n  }\n}`
                              }
                              className="w-full resize-y rounded-xl border border-black/[0.12] bg-[#fafafa] px-3.5 py-2.5 font-mono text-xs leading-relaxed text-[#18181b] placeholder:text-[#a1a1aa] focus:border-[#18181b] focus:bg-white focus:outline-none disabled:opacity-50"
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            <button
                              type="submit"
                              disabled={
                                (!mcpConfigInput.trim() && !editingMcpId) || savingMcp
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#18181b] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#27272a] disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              {savingMcp ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Plug className="h-3.5 w-3.5" />
                              )}
                              <span>{savingMcp ? "连接校验中…" : "连接并校验"}</span>
                            </button>
                            {mcpServers.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setShowMcpForm(false);
                                  setEditingMcpId(null);
                                  setMcpNameInput("");
                                  setMcpConfigInput("");
                                  setMcpError("");
                                }}
                                disabled={savingMcp}
                                className="rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs font-medium text-[#52525b] transition hover:bg-[#f4f4f5]"
                              >
                                取消
                              </button>
                            )}
                          </div>
                        </form>
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : activeTab === "local-kb" ? (
              /* Tab 3: Knowledge Bases (Local + Git) & PRD Archive */
              <div className="space-y-4">
                {(localKbError || localKbSuccess) && (
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                      localKbError
                        ? "border-red-200 bg-red-50/70 text-red-700"
                        : "border-emerald-200 bg-emerald-50/70 text-emerald-700"
                    }`}
                  >
                    {localKbError || localKbSuccess}
                  </div>
                )}

                <div className="overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] px-5 py-4">
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-black/[0.08] bg-[#fafafa] text-[#18181b]">
                        <BookOpen className="h-4 w-4" />
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-semibold text-[#18181b]">
                            关联知识库
                          </h3>
                          {knowledgeBases.length > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                              <CheckCircle2 className="h-3 w-3" />
                              已配置 {knowledgeBases.length} 个
                            </span>
                          ) : (
                            <span className="rounded-md bg-[#f4f4f5] px-2 py-0.5 text-[11px] font-medium text-[#71717a]">
                              未配置
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-[#71717a]">
                          支持添加多个本地目录或 Git 仓库作为知识库，在「需求内容」阶段可按当前需求手动勾选启用。
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={openAddKbForm}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#18181b] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#27272a]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>添加知识库</span>
                    </button>
                  </div>

                  <div className="p-5 space-y-3">
                    {knowledgeBases.length === 0 && !showKbForm ? (
                      <div className="rounded-xl border border-dashed border-black/[0.1] bg-[#fafafa] px-4 py-6 text-center text-xs text-[#71717a]">
                        暂未关联知识库。点击右上角「添加知识库」，支持本地文件目录或 Git 仓库地址。
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {knowledgeBases.map((kb) => (
                          <div
                            key={kb.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/[0.08] bg-[#fafafa] px-3.5 py-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1 rounded-md border border-black/[0.08] bg-white px-2 py-0.5 text-[11px] font-medium text-[#3f3f46]">
                                  {kb.type === "git" ? (
                                    <GitBranch className="h-3 w-3 text-[#52525b]" />
                                  ) : (
                                    <FolderOpen className="h-3 w-3 text-[#52525b]" />
                                  )}
                                  {kb.type === "git" ? "Git 仓库" : "本地目录"}
                                </span>
                                <span className="text-xs font-semibold text-[#18181b]">
                                  {kb.name}
                                </span>
                                {kb.type === "git" && kb.branch && (
                                  <span className="rounded-md bg-black/[0.05] px-1.5 py-0.5 font-mono text-[10px] text-[#52525b]">
                                    {kb.branch}
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 break-all font-mono text-[11px] text-[#52525b]">
                                {kb.location}
                              </p>
                              {kb.type === "git" && (kb.lastSyncedAt || kb.syncError) && (
                                <p
                                  className={`mt-1 text-[11px] ${
                                    kb.syncError ? "text-red-600" : "text-[#71717a]"
                                  }`}
                                >
                                  {kb.syncError
                                    ? `同步失败：${kb.syncError}`
                                    : `最近同步：${new Date(kb.lastSyncedAt!).toLocaleString()}`}
                                </p>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {kb.type === "git" && (
                                <button
                                  type="button"
                                  disabled={syncingKbId === kb.id || deletingKbId === kb.id}
                                  onClick={() => void handleSyncKb(kb)}
                                  title="拉取最新内容"
                                  className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#18181b] transition hover:bg-[#f4f4f5] disabled:opacity-50"
                                >
                                  {syncingKbId === kb.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <RefreshCw className="h-3.5 w-3.5" />
                                  )}
                                  <span>同步</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={deletingKbId === kb.id}
                                onClick={() => openEditKbForm(kb)}
                                title="编辑"
                                className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#52525b] transition hover:bg-[#f4f4f5] disabled:opacity-50"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                <span>编辑</span>
                              </button>
                              <button
                                type="button"
                                disabled={deletingKbId === kb.id}
                                onClick={() => void handleDeleteKb(kb)}
                                title="删除"
                                className="inline-flex items-center gap-1 rounded-lg border border-black/[0.1] bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                              >
                                {deletingKbId === kb.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" />
                                )}
                                <span>删除</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {showKbForm && (
                      <form
                        onSubmit={(e) => void handleSaveKb(e)}
                        className="space-y-3 rounded-xl border border-black/[0.1] bg-[#fafafa] p-4"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#18181b]">
                            {editingKbId ? "编辑知识库" : "添加知识库"}
                          </span>
                          <div className="inline-flex rounded-lg border border-black/[0.08] bg-white p-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                setKbType("local");
                                setKbLocation("");
                              }}
                              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                                kbType === "local"
                                  ? "bg-[#18181b] text-white"
                                  : "text-[#52525b] hover:text-[#18181b]"
                              }`}
                            >
                              <FolderOpen className="h-3 w-3" />
                              本地文件地址
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setKbType("git");
                                setKbLocation("");
                              }}
                              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                                kbType === "git"
                                  ? "bg-[#18181b] text-white"
                                  : "text-[#52525b] hover:text-[#18181b]"
                              }`}
                            >
                              <GitBranch className="h-3 w-3" />
                              Git 仓库地址
                            </button>
                          </div>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-[#52525b]">
                              知识库名称（可选，留空自动识别）
                            </label>
                            <input
                              type="text"
                              value={kbName}
                              onChange={(e) => setKbName(e.target.value)}
                              placeholder={kbType === "git" ? "如：供应链业务规范" : "如：产品历史 PRD"}
                              className="w-full rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs text-[#18181b] outline-none focus:border-[#18181b]"
                            />
                          </div>
                          {kbType === "git" && (
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-[#52525b]">
                                分支（可选，留空默认分支）
                              </label>
                              <input
                                type="text"
                                value={kbBranch}
                                onChange={(e) => setKbBranch(e.target.value)}
                                placeholder="main"
                                className="w-full rounded-xl border border-black/[0.1] bg-white px-3 py-2 font-mono text-xs text-[#18181b] outline-none focus:border-[#18181b]"
                              />
                            </div>
                          )}
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-[#52525b]">
                            {kbType === "git" ? "Git 仓库地址" : "本地文件夹路径"}
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={kbLocation}
                              onChange={(e) => setKbLocation(e.target.value)}
                              placeholder={
                                kbType === "git"
                                  ? "https://github.com/org/docs.git 或 git@..."
                                  : "/Users/.../knowledge-docs"
                              }
                              className="min-w-0 flex-1 rounded-xl border border-black/[0.1] bg-white px-3 py-2 font-mono text-xs text-[#18181b] outline-none focus:border-[#18181b]"
                            />
                            {kbType === "local" && (
                              <button
                                type="button"
                                onClick={() => setFolderPickerTarget("localKnowledgeDir")}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs font-medium text-[#18181b] transition hover:bg-[#f4f4f5]"
                              >
                                <FolderOpen className="h-3.5 w-3.5" />
                                <span>浏览选择</span>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            disabled={savingKb}
                            onClick={() => {
                              setShowKbForm(false);
                              setEditingKbId(null);
                            }}
                            className="rounded-xl border border-black/[0.1] bg-white px-3 py-1.5 text-xs font-medium text-[#52525b] transition hover:bg-[#f4f4f5] disabled:opacity-50"
                          >
                            取消
                          </button>
                          <button
                            type="submit"
                            disabled={savingKb || !kbLocation.trim()}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#18181b] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#27272a] disabled:opacity-50"
                          >
                            {savingKb && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            <span>{kbType === "git" ? "保存并拉取" : "保存"}</span>
                          </button>
                        </div>
                      </form>
                    )}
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

                <section
                  aria-labelledby="requirement-storage-heading"
                  className={`overflow-hidden rounded-2xl border bg-white ${
                    requirementStoragePrompt && !requirementStorageDir
                      ? "border-amber-400 ring-2 ring-amber-200"
                      : "border-black/[0.08]"
                  }`}
                >
                  <div className="flex items-center gap-3 border-b border-black/[0.06] px-5 py-4">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-black/[0.08] bg-[#fafafa] text-[#18181b]">
                      <FolderOpen className="h-4 w-4" />
                    </span>
                    <div>
                      <h3 id="requirement-storage-heading" className="text-sm font-semibold text-[#18181b]">
                        需求本地存放目录
                      </h3>
                      <p className="mt-0.5 text-xs text-[#71717a]">
                        可选本地归档目录（不配置也不影响在应用内挂起或完结）。配置后，<code>已完结/</code> 按业务标题保存 PRD，<code>已挂起/</code> 按需求自动备份文档、流程图、原型和进度快照；保存目录后会自动回填历史记录。
                      </p>
                    </div>
                  </div>
                  {requirementStoragePrompt && !requirementStorageDir && (
                    <p id="requirement-storage-prompt" role="alert" className="border-b border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-950">
                      {requirementStoragePrompt}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                    <div className="min-w-0 flex-1 rounded-xl border border-black/[0.07] bg-[#fafafa] px-3.5 py-2.5 font-mono text-xs text-[#18181b]">
                      {requirementStorageDir ? (
                        <span className="break-all">{requirementStorageDir}</span>
                      ) : (
                        <span className="font-sans text-[#a1a1aa]">暂未选择需求本地存放目录</span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        ref={requirementStorageButton}
                        aria-describedby={requirementStoragePrompt && !requirementStorageDir ? "requirement-storage-prompt" : undefined}
                        disabled={Boolean(savingDirTarget)}
                        onClick={() => setFolderPickerTarget("requirementStorageDir")}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#18181b] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#27272a] disabled:opacity-50"
                      >
                        {savingDirTarget === "requirementStorageDir" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <FolderOpen className="h-3.5 w-3.5" />
                        )}
                        <span>{savingDirTarget === "requirementStorageDir"
                          ? "正在保存…"
                          : requirementStorageDir ? "更换目录" : "选择目录"}</span>
                      </button>
                      {requirementStorageDir && (
                        <button
                          type="button"
                          disabled={Boolean(savingDirTarget)}
                          onClick={() => void handleSaveDir("requirementStorageDir", "")}
                          className="inline-flex items-center gap-1 rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-xs text-[#52525b] transition hover:bg-[#f4f4f5] disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>清除</span>
                        </button>
                      )}
                    </div>
                  </div>
                  {requirementStorageSync && (
                    <div className={`mx-5 mb-5 rounded-xl border px-3.5 py-2 text-xs ${
                      requirementStorageSync.failures.length
                        ? "border-amber-200 bg-amber-50 text-amber-950"
                        : "border-emerald-200 bg-emerald-50 text-emerald-800"
                    }`}>
                      <p role="status">
                        目录已保存。已自动同步 {requirementStorageSync.suspended} 条挂起需求、{requirementStorageSync.completed} 条已完结文档。
                      </p>
                      {requirementStorageSync.failures.length > 0 && (
                        <details className="mt-2">
                          <summary className="cursor-pointer">
                            {requirementStorageSync.failures.length} 项同步失败，可重新选择此目录重试
                          </summary>
                          <ul className="mt-2 list-disc space-y-1 pl-4 [overflow-wrap:anywhere]">
                            {requirementStorageSync.failures.map(({ id, title, error }) => (
                              <li key={id ?? title}>「{title}」{error}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </div>
                  )}
                </section>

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
            ) : activeTab === "dingtalk-mcp" ? (
              <DingtalkMcpPanel
                dingtalkMcp={config.dingtalkMcp}
                onConfigUpdated={(next) => onConfigUpdated?.(next)}
              />
            ) : SHOW_INTAKE_DESK && activeTab === "helpdesk" ? (
              !config.intakeEnabled ? (
                <div className="rounded-2xl border border-black/[0.08] bg-[#fafafa] p-7 text-center">
                  <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-black/[0.08] bg-white text-[#52525b] shadow-xs">
                    <Lock className="h-5 w-5" />
                  </div>
                  <h3 className="text-sm font-semibold text-[#18181b]">
                    请先启用接单台
                  </h3>
                  <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-[#71717a]">
                    配置 Helpdesk 需要先开启接单台功能。请先前往「通用 → 应用」开启「启用接单台」，再来配置 Helpdesk。
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("app")}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#18181b] px-4 py-2 text-xs font-medium text-white transition hover:bg-[#27272a]"
                  >
                    <AppWindow className="h-3.5 w-3.5" />
                    <span>前往开启接单台</span>
                  </button>
                </div>
              ) : (
                <HelpdeskForm config={config} onSaveConfig={onSaveConfig} />
              )
            ) : SHOW_INTAKE_DESK && activeTab === "inbound-mcp" ? (
              <InboundMcpCard />
            ) : (
              <div className="space-y-4">
                {SHOW_INTAKE_DESK && (
                  <IntakeToggleCard enabled={config.intakeEnabled} onSaveConfig={onSaveConfig} />
                )}
                <AppUpdatePanel />
              </div>
            )}
          </div>
        </div>
      </div>

      <FolderPickerModal
        open={Boolean(folderPickerTarget)}
        title={
          folderPickerTarget === "prdArchiveDir"
            ? "选择 PRD 沉淀目录"
            : folderPickerTarget === "requirementStorageDir"
              ? "选择需求本地存放目录"
              : "选择本地知识库目录"
        }
        initialPath={
          folderPickerTarget && folderPickerTarget !== "localKnowledgeDir"
            ? config[folderPickerTarget]
            : kbLocation || localKnowledgeDir
        }
        onSelect={(selectedPath) => {
          const target = folderPickerTarget;
          setFolderPickerTarget(null);
          if (target === "localKnowledgeDir") {
            setKbLocation(selectedPath);
            if (!kbName.trim()) {
              const seg = selectedPath.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "";
              if (seg) setKbName(seg);
            }
          } else if (target) {
            void handleSaveDir(target, selectedPath);
          }
        }}
        onClose={() => setFolderPickerTarget(null)}
      />
    </div>
  );
}
