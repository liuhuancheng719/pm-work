"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Code2,
  Copy,
  FileText,
  GitBranch,
  History,
  Home,
  Inbox,
  Layout,
  Loader2,
  Mic,
  MicOff,
  PauseCircle,
  RotateCcw,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { AgentLogo } from "@/components/AgentLogos";
import { getNativeBridge } from "@/components/AppUpdatePanel";
import { AppUpdatePromptModal } from "@/components/AppUpdatePromptModal";
import { ExpandToggleButton, handleCardLightMove } from "@/components/ExpandDock";
import { IntakeDesk } from "@/components/IntakeDesk";
import { LiquidStepper } from "@/components/LiquidStepper";
import { MermaidViewer } from "@/components/MermaidViewer";
import { PrdHistoryModal } from "@/components/PrdHistoryModal";
import { RequirementPoolModal } from "@/components/RequirementPoolModal";
import { SettingsModal, type SettingsPatch, type SettingsTab } from "@/components/SettingsModal";
import { WhatsNewModal } from "@/components/WhatsNewModal";
import { Step1Requirement } from "@/components/steps/Step1Requirement";
import { Step3Prototype } from "@/components/steps/Step3Prototype";
import { Step4Prd } from "@/components/steps/Step4Prd";
import { renderMermaidToPngDataUrl } from "@/lib/mermaid-export";
import { readImageFileAsDataUrl } from "@/lib/prd-image-upload";
import { SHOW_INTAKE_DESK } from "@/lib/feature-flags";
import {
  exportPrdMarkdownWithInlineImages,
  preparePrdForDingtalkImport,
} from "@/lib/prd-markdown-export";
import { applyPrdFixLocally } from "@/lib/prd-review-helpers";
import {
  MAX_PROTOTYPE_IMAGE_BYTES,
  MAX_PROTOTYPE_IMAGES,
  MAX_PROTOTYPE_TOTAL_BYTES,
  PROTOTYPE_IMAGE_TYPES,
} from "@/lib/prototype-images";
import {
  clearServerWorkbenchDraft,
  clearWorkbenchDraft,
  getWorkflowContentFingerprint,
  createInitialState,
  fetchServerWorkbenchDraft,
  hydrateWorkflowState,
  loadHistoryUnreadCount,
  loadWorkbenchDraft,
  resolveRequirementTitle,
  saveHistoryUnreadCount,
  saveServerWorkbenchDraft,
  saveWorkbenchDraft,
} from "@/lib/workbench-draft";
import { DEFAULT_HELPDESK_MCP_URL, DEFAULT_HELPDESK_STATUS_FILTER } from "@/types/workbench";
import type {
  AvailableMarker,
  ClarificationAnswer,
  CodeMatchItem,
  IntakePoolData,
  PrdFixOption,
  PrdHistoryMeta,
  PrdHistoryRecord,
  PrdReviewIssue,
  PrdReviewRound,
  PromptField,
  PrototypeCaptureItem,
  PublicMcpServerConfig,
  PublicWorkbenchConfig,
  RequirementAttachment,
  RequirementPoolMeta,
  RequirementPoolRecord,
  RequirementStorageSyncResult,
  WorkflowState,
  WorkflowStep,
} from "@/types/workbench";

const DEFAULT_TITLE = "";
type WorkspaceMode = "intake" | "workbench";

function composeRequirementWithFiles(
  requirement: string,
  files?: RequirementAttachment[]
): string {
  if (!files || files.length === 0) return requirement;
  return [
    requirement.trim(),
    ...files.map((file) => `### 附件：${file.name}\n\n${file.text}`),
  ]
    .filter(Boolean)
    .join("\n\n---\n\n");
}

const STEPS: {
  step: WorkflowStep;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { step: 1, shortLabel: "需求澄清", icon: Code2 },
  { step: 2, shortLabel: "业务流程图", icon: GitBranch },
  { step: 3, shortLabel: "交互原型", icon: Layout },
  { step: 4, shortLabel: "PRD 文档", icon: FileText },
];

function formatClarificationForPrompt(rounds: ClarificationAnswer[][]): string {
  return rounds
    .flat()
    .filter(({ answer, skipped }) => answer.trim() || skipped)
    .map(({ question, answer, skipped }, index) => {
      const value = answer.trim()
        ? answer.trim()
        : "按常规默认合理规则处理（用户跳过）";
      return `${index + 1}. ${question}\n回答：${value}`;
    })
    .join("\n\n");
}

export function WorkbenchApp() {
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode | null>(null);
  const [intakeCount, setIntakeCount] = useState<number | null>(null);
  const [loadConflict, setLoadConflict] = useState<RequirementPoolMeta | null>(null);
  const [pendingHistoryLoad, setPendingHistoryLoad] = useState<PrdHistoryRecord | null>(null);
  const inIntake = SHOW_INTAKE_DESK && workspaceMode === "intake";

  async function refreshIntakeActiveCount() {
    if (!SHOW_INTAKE_DESK) return;
    try {
      const res = await fetch("/api/intake/pool", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as IntakePoolData;
      const activeCount = (data.tickets ?? []).filter(
        (t) =>
          t.pool_status === "clarifying" ||
          t.pool_status === "clarified" ||
          t.pool_status === "in_workbench"
      ).length;
      setIntakeCount(activeCount);
    } catch {
      // ignore transient refresh failure
    }
  }

  useEffect(() => {
    const bridge = getNativeBridge();
    if (!bridge) return;
    bridge.postMessage({ action: "setWorkbenchActive", active: true });
    return () => {
      bridge.postMessage({ action: "setWorkbenchActive", active: false });
    };
  }, []);

  useEffect(() => {
    const readMode = () => {
      if (!SHOW_INTAKE_DESK) {
        const url = new URL(window.location.href);
        if (url.searchParams.get("mode") === "intake") {
          url.searchParams.delete("mode");
          window.history.replaceState(window.history.state, "", url);
        }
        setWorkspaceMode("workbench");
        return;
      }
      setWorkspaceMode(
        new URLSearchParams(window.location.search).get("mode") === "intake" ? "intake" : "workbench"
      );
    };
    readMode();
    window.addEventListener("popstate", readMode);
    return () => window.removeEventListener("popstate", readMode);
  }, []);

  function switchWorkspace(next: WorkspaceMode) {
    if (next === "intake" && (!SHOW_INTAKE_DESK || !config.intakeEnabled)) return;
    const url = new URL(window.location.href);
    if (next === "intake") url.searchParams.set("mode", "intake");
    else url.searchParams.delete("mode");
    window.history.replaceState(window.history.state, "", url);
    setWorkspaceMode(next);
  }

  const [state, setState] = useState<WorkflowState>(createInitialState);
  const [unlockedSteps, setUnlockedSteps] = useState<WorkflowStep[]>([1]);
  const [config, setConfig] = useState<PublicWorkbenchConfig>({
    intakeEnabled: true,
    lastSeenAppVersion: "",
    helpdeskConfigured: false,
    helpdeskApiKeyMasked: "",
    helpdeskPmName: "",
    helpdeskPmId: "",
    helpdeskStatusFilter: DEFAULT_HELPDESK_STATUS_FILTER,
    helpdeskModuleFilter: "",
    helpdeskMcpUrl: DEFAULT_HELPDESK_MCP_URL,
    mcpServers: [],
    knowledgeConnected: false,
    knowledgeSpaceId: "",
    knowledgeApiKeyMasked: "",
    knowledgeRepoCount: 0,
    knowledgeBases: [],
    localKnowledgeDir: "",
    prdArchiveDir: "",
    requirementStorageDir: "",
    selectedAgentId: "",
    agentReady: false,
  });
  const [configLoaded, setConfigLoaded] = useState(false);

  useEffect(() => {
    if (configLoaded && !config.intakeEnabled && workspaceMode === "intake") {
      const url = new URL(window.location.href);
      url.searchParams.delete("mode");
      window.history.replaceState(window.history.state, "", url);
      setWorkspaceMode("workbench");
    }
  }, [configLoaded, config.intakeEnabled, workspaceMode]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("agents");
  const [showRequirementStorageGuide, setShowRequirementStorageGuide] = useState(false);
  const [requirementStoragePrompt, setRequirementStoragePrompt] = useState("");
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  function openSettings(tab: SettingsTab = "agents", storagePrompt = "") {
    setSettingsTab(tab);
    setRequirementStoragePrompt(storagePrompt);
    setSettingsOpen(true);
  }
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<PrdHistoryMeta[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [unreadHistoryCount, setUnreadHistoryCount] = useState(0);
  const [prdSaveStatus, setPrdSaveStatus] = useState<"idle" | "dirty" | "saving" | "saved">("idle");
  const lastSyncedHistoryRef = useRef<string>("");
  const lastArchivedPrdRef = useRef<string>("");
  const [poolOpen, setPoolOpen] = useState(false);
  const [poolItems, setPoolItems] = useState<RequirementPoolMeta[]>([]);
  const [loadingPool, setLoadingPool] = useState(false);
  const lastPoolSnapshotRef = useRef<string>("");

  function unlockStep(step: WorkflowStep) {
    setUnlockedSteps((prev) => (prev.includes(step) ? prev : [...prev, step]));
  }

  function isStepUnlocked(step: WorkflowStep) {
    return step === 1 || state.currentStep === step || unlockedSteps.includes(step);
  }
  const maxUnlockedStep = Math.max(1, ...unlockedSteps);
  const step1Locked = maxUnlockedStep > 1;
  const step2Locked = maxUnlockedStep > 2;
  const step3Locked = maxUnlockedStep > 3;

  const readingScreenshots = useRef(false);
  const screenshotUploadVersion = useRef(0);
  const dingtalkImportVersion = useRef(0);
  const nextScreenshotNumber = useRef(1);
  const draftHydrated = useRef(false);

  const [busy, setBusy] = useState<string>("");
  const [streamProgress, setStreamProgress] = useState<{
    stage: string;
    elapsedMs: number;
    outputChars: number;
  } | null>(null);
  const [notice, setNotice] = useState<{ type: "info" | "error"; text: string } | null>(null);
  const [noticeSeconds, setNoticeSeconds] = useState(5);
  const [copiedPrd, setCopiedPrd] = useState(false);
  const [importingDingtalk, setImportingDingtalk] = useState(false);
  const [dingtalkImportResult, setDingtalkImportResult] = useState<{
    ok: boolean;
    message: string;
    url?: string;
    pendingAttachments?: Array<{ label: string; path: string; location: string }>;
    warnings?: string[];
  } | null>(null);
  const [previewImage, setPreviewImage] = useState<{
    src: string;
    title: string;
    token: string;
  } | null>(null);
  const [listening, setListening] = useState<PromptField | null>(null);
  const [expandedModule, setExpandedModule] = useState<string | null>(null);
  const [applyingGateIssueId, setApplyingGateIssueId] = useState<string | null>(null);
  const [generatingGateOptionsIssueId, setGeneratingGateOptionsIssueId] = useState<string | null>(
    null
  );
  const [gateFixUndoMap, setGateFixUndoMap] = useState<
    Record<
      string,
      {
        roundNumber: number;
        prevMarkdown: string;
        nextMarkdown: string;
        originalText?: string;
        insertedText?: string;
      }
    >
  >({});
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const workflowAbortRef = useRef<AbortController | null>(null);

  function cancelActiveStream() {
    workflowAbortRef.current?.abort();
  }

  useEffect(() => {
    if (!notice || notice.type === "error") return;
    setNoticeSeconds(5);
    let seconds = 5;
    const timer = setInterval(() => {
      seconds -= 1;
      setNoticeSeconds(seconds);
      if (seconds === 0) setNotice(null);
    }, 1000);
    return () => clearInterval(timer);
  }, [notice]);

  const clarification = state.clarification;
  const rounds = clarification?.rounds ?? [];
  const clarificationStale = Boolean(
    clarification &&
      clarification.rounds.length > 0 &&
      clarification.requirement !== state.requirement
  );
  const validMcpIdSet = new Set(config.mcpServers.map((s) => s.id));
  const enabledMcpIds = (state.enabledMcpIds ?? []).filter((id) => validMcpIdSet.has(id));
  const enabledMcpKey = `mcp:${[...enabledMcpIds].sort().join(",")}`;
  const codeMatch =
    enabledMcpIds.length > 0 &&
    state.codeMatchResult?.requirement === state.requirement &&
    state.codeMatchResult?.codeDir === enabledMcpKey
      ? state.codeMatchResult
      : null;
  const validKbIdSet = new Set((config.knowledgeBases ?? []).map((kb) => kb.id));
  const enabledKnowledgeBaseIds = (state.enabledKnowledgeBaseIds ?? []).filter((id) =>
    validKbIdSet.has(id)
  );
  const enabledKbKey = `kb:${[...enabledKnowledgeBaseIds].sort().join(",")}`;
  const enableLocalKnowledge = enabledKnowledgeBaseIds.length > 0;
  const localKnowledgeMatch =
    enableLocalKnowledge &&
    state.localKnowledgeMatchResult?.requirement === state.requirement &&
    state.localKnowledgeMatchResult?.dir === enabledKbKey &&
    (state.localKnowledgeMatchResult?.title ?? "") === state.title.trim()
      ? state.localKnowledgeMatchResult
      : null;
  const needsLocalKnowledgeDir = false;

  const hasAnyWorkflowInput = Boolean(
    state.requirement.trim() ||
      state.flowchartMermaid.trim() ||
      state.selectedScreenshots.length > 0 ||
      state.prototypeHtml.trim() ||
      state.prdMarkdown.trim()
  );

  const hasUnsavedWork = Boolean(hasAnyWorkflowInput || state.title.trim().length > 0);
  const workflowFingerprint = useMemo(
    () => (state.poolId ? getWorkflowContentFingerprint(state) : ""),
    [state]
  );
  const hasUnsuspendedWork = Boolean(
    hasUnsavedWork && (!state.poolId || workflowFingerprint !== lastPoolSnapshotRef.current)
  );
  const currentWorkLabel = resolveRequirementTitle(
    state.title,
    state.requirement,
    state.prdMarkdown
  );

  // Restore draft on mount (prefer backend file so port changes never lose drafts)
  useEffect(() => {
    setUnreadHistoryCount(loadHistoryUnreadCount());
    const abort = new AbortController();
    let cancelled = false;

    (async () => {
      const serverResult = await fetchServerWorkbenchDraft(
        createInitialState(),
        abort.signal
      );
      if (cancelled) return;

      let result = serverResult;
      let migratedFromLocal = false;
      if (!result.restored) {
        const localResult = loadWorkbenchDraft(createInitialState());
        if (localResult.restored) {
          result = localResult;
          migratedFromLocal = true;
        }
      }

      if (result.restored) {
        const {
          state: restoredState,
          droppedLargeMedia,
          poolSnapshotFingerprint,
        } = result;
        if (restoredState.poolId) {
          lastPoolSnapshotRef.current =
            poolSnapshotFingerprint ?? getWorkflowContentFingerprint(restoredState);
        }
        if (restoredState.historyId && restoredState.prdMarkdown.trim()) {
          const syncedTitle = resolveRequirementTitle(
            restoredState.title,
            restoredState.requirement,
            restoredState.prdMarkdown
          );
          lastSyncedHistoryRef.current = `${restoredState.historyId}::${syncedTitle}::${restoredState.prdMarkdown}`;
        }
        setState(restoredState);
        const restoredUnlocked = new Set<WorkflowStep>([1, restoredState.currentStep]);
        if (restoredState.flowchartMermaid.trim()) restoredUnlocked.add(2);
        if (restoredState.prototypeHtml.trim() || restoredState.selectedScreenshots.length > 0) {
          restoredUnlocked.add(3);
        }
        if (restoredState.prdMarkdown.trim()) restoredUnlocked.add(4);
        setUnlockedSteps(Array.from(restoredUnlocked));
        const maxFigure = restoredState.selectedScreenshots.reduce(
          (max, item) => Math.max(max, item.figure),
          0
        );
        nextScreenshotNumber.current = maxFigure + 1;
        setNotice({
          type: "info",
          text: droppedLargeMedia
            ? "已自动恢复上次草稿的文本进度（大体积截图未缓存在浏览器本地，可按需重新添加）"
            : "已自动恢复上次未完成的草稿",
        });
        if (migratedFromLocal) {
          void saveServerWorkbenchDraft(
            restoredState,
            DEFAULT_TITLE,
            poolSnapshotFingerprint
          );
        }
      }
      draftHydrated.current = true;
    })();

    return () => {
      cancelled = true;
      abort.abort();
    };
  }, []);

  // Auto-save draft (debounced) to both backend file and localStorage
  useEffect(() => {
    if (!draftHydrated.current) return;
    const poolSnapshotFingerprint = lastPoolSnapshotRef.current;
    const saveDraft = (keepalive = false) => {
      if (poolSnapshotFingerprint === lastPoolSnapshotRef.current) {
        saveWorkbenchDraft(state, DEFAULT_TITLE, poolSnapshotFingerprint);
        void saveServerWorkbenchDraft(state, DEFAULT_TITLE, poolSnapshotFingerprint, {
          keepalive,
        });
      }
    };
    const timer = window.setTimeout(() => saveDraft(false), 450);
    const onPageHide = () => saveDraft(true);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [state]);

  async function refreshHistoryList() {
    setLoadingHistory(true);
    try {
      const res = await fetch("/api/history");
      if (!res.ok) return;
      const json = (await res.json()) as { items?: PrdHistoryMeta[] };
      if (Array.isArray(json.items)) {
        setHistoryItems(json.items);
      }
    } catch {
      // Ignore transient history load errors
    } finally {
      setLoadingHistory(false);
    }
  }

  async function refreshPoolList() {
    setLoadingPool(true);
    try {
      const res = await fetch("/api/pool", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as { items?: RequirementPoolMeta[] };
      if (Array.isArray(json.items)) {
        setPoolItems(json.items);
        return json.items;
      }
    } catch {
      // Ignore transient pool load errors
    } finally {
      setLoadingPool(false);
    }
  }

  // Load recent code dirs, history, and requirement pool metadata from server
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const [cfgRes, historyRes, poolRes] = await Promise.all([
          fetch("/api/config"),
          fetch("/api/history"),
          fetch("/api/pool"),
        ]);
        if (cancelled) return;
        if (cfgRes.ok) {
          const cfg = (await cfgRes.json()) as PublicWorkbenchConfig;
          if (!cancelled) {
            setConfig({
              ...cfg,
              mcpServers: Array.isArray(cfg.mcpServers) ? cfg.mcpServers : [],
            });
            setShowRequirementStorageGuide(true);
          }
        }
        if (historyRes.ok) {
          const historyJson = (await historyRes.json()) as { items?: PrdHistoryMeta[] };
          if (!cancelled && Array.isArray(historyJson.items)) {
            setHistoryItems(historyJson.items);
          }
        }
        if (poolRes.ok) {
          const poolJson = (await poolRes.json()) as { items?: RequirementPoolMeta[] };
          if (!cancelled && Array.isArray(poolJson.items)) {
            setPoolItems(poolJson.items);
          }
        }
      } catch {
        // Ignore transient init errors
      } finally {
        if (!cancelled) setConfigLoaded(true);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
    setExpandedModule(null);
  }, [state.currentStep]);

  useEffect(() => {
    if (!expandedModule) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !previewImage &&
        !confirmResetOpen &&
        !historyOpen &&
        !poolOpen &&
        !settingsOpen
      ) {
        setExpandedModule(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expandedModule, previewImage, confirmResetOpen, historyOpen, poolOpen, settingsOpen]);

  useEffect(() => {
    if (!previewImage && !confirmResetOpen && !loadConflict && !pendingHistoryLoad) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        setLoadConflict(null);
        setPendingHistoryLoad(null);
        setPreviewImage(null);
        setConfirmResetOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewImage, confirmResetOpen, loadConflict, pendingHistoryLoad, busy]);

  useEffect(() => {
    return () => {
      workflowAbortRef.current?.abort();
      recognitionRef.current?.stop();
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const availableMarkers = useMemo<AvailableMarker[]>(() => {
    const markers: AvailableMarker[] = [];
    if (state.flowchartMermaid.trim() || state.flowchartImageDataUrl.trim()) {
      markers.push({
        id: "flowchart",
        label: "业务流程图",
        src: state.flowchartImageDataUrl || undefined,
        isFlowchart: true,
      });
    }
    state.selectedScreenshots.forEach((s) => {
      markers.push({
        id: `ref-${s.figure}`,
        label: `参考截图 ${s.figure}`,
        src: s.previewUrl,
      });
    });
    state.prototypeCaptures.forEach((cap, idx) => {
      markers.push({
        id: cap.id,
        label: `原型图 ${idx + 1}：${cap.title}`,
        src: cap.dataUrl,
      });
    });
    return markers;
  }, [
    state.flowchartMermaid,
    state.flowchartImageDataUrl,
    state.selectedScreenshots,
    state.prototypeCaptures,
  ]);

  const contextSummary = useMemo(() => {
    const items: string[] = [];
    if (state.requirement.trim()) items.push("需求描述");
    if (rounds.some((r) => r.some((item) => item.answer.trim()))) items.push("需求澄清问答");
    if (state.supplementedRequirement.trim()) items.push("流程补充规则");
    if (codeMatch?.matches.length) items.push(`MCP 检索 ×${codeMatch.matches.length}`);
    if (localKnowledgeMatch?.matches.length)
      items.push(`本地知识库 ×${localKnowledgeMatch.matches.length}`);
    if (state.flowchartMermaid.trim()) items.push("业务流程图 ×1");
    if (state.selectedScreenshots.length) items.push(`参考截图 ×${state.selectedScreenshots.length}`);
    if (state.prototypeCaptures.length) items.push(`原型自动截图 ×${state.prototypeCaptures.length}`);
    else if (state.prototypeHtml.trim()) items.push("交互原型 HTML");
    return items.length ? items : ["基础需求标题"];
  }, [
    state.requirement,
    rounds,
    state.supplementedRequirement,
    codeMatch,
    localKnowledgeMatch,
    state.flowchartMermaid,
    state.selectedScreenshots.length,
    state.prototypeCaptures.length,
    state.prototypeHtml,
  ]);

  async function postWorkflowStream<T = Record<string, unknown>>(
    url: string,
    payload: unknown,
    stageLabel: string
  ): Promise<T> {
    workflowAbortRef.current?.abort();
    const controller = new AbortController();
    workflowAbortRef.current = controller;
    setStreamProgress({ stage: stageLabel, elapsedMs: 0, outputChars: 0 });
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("text/event-stream") || !res.body) {
        const json = (await res.json()) as T & { error?: string };
        if (!res.ok) throw new Error(json.error || "请求失败");
        return json;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalResult: T | undefined;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";

        for (const block of blocks) {
          if (!block.trim()) continue;
          let eventName = "message";
          const dataLines: string[] = [];
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) eventName = line.slice(6).trim();
            else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
          }
          if (!dataLines.length) continue;
          const parsed = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
          if (eventName === "progress") {
            setStreamProgress({
              stage: (parsed.stage as string) || stageLabel,
              elapsedMs: Number(parsed.elapsedMs) || 0,
              outputChars: Number(parsed.outputChars) || 0,
            });
          } else if (eventName === "error") {
            throw new Error(typeof parsed.error === "string" ? parsed.error : "生成失败");
          } else if (eventName === "result") {
            finalResult = parsed as T;
          }
        }
      }

      if (finalResult === undefined) {
        throw new Error("流式连接意外中断，请重试");
      }
      return finalResult;
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
        await readerCancelSafe();
        const cancelErr = new Error("已取消当前生成任务");
        cancelErr.name = "WorkflowCancelledError";
        throw cancelErr;
      }
      throw err;
    } finally {
      if (workflowAbortRef.current === controller) {
        workflowAbortRef.current = null;
        setStreamProgress(null);
      }
    }

    async function readerCancelSafe() {
      // reader cleanup is automatic when fetch signal aborts
    }
  }

  function showError(err: unknown) {
    if (err instanceof Error && err.name === "WorkflowCancelledError") {
      setNotice({ type: "info", text: err.message });
      return;
    }
    setNotice({
      type: "error",
      text: err instanceof Error ? err.message : typeof err === "string" ? err : "操作失败，请重试",
    });
  }

  function showInfo(text: string) {
    setNotice({ type: "info", text });
  }

  function toggleVoiceInput(field: PromptField) {
    if (listening) {
      if (listening === field) recognitionRef.current?.stop();
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
        onerror: ((e: { error: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
        onerror: ((e: { error: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };

    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      showError("当前浏览器不支持语音识别，请使用 Chrome / Edge / Safari 最新版");
      return;
    }

    const recognition = new SpeechRec();
    recognition.lang = "zh-CN";
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onresult = (event) => {
      let appended = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          appended += event.results[i][0].transcript;
        }
      }
      if (appended) {
        setState((prev) => ({
          ...prev,
          [field]: prev[field] + appended,
        }));
      }
    };

    recognition.onerror = (event) => {
      setListening(null);
      if (event.error !== "aborted") {
        showError(`语音识别失败：${event.error}`);
      }
    };

    recognition.onend = () => {
      setListening(null);
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(field);
      showInfo("正在聆听中文语音输入，说完再次点击「停止语音」即可");
    } catch (err) {
      showError(err);
    }
  }

  function renderPromptActions(field: PromptField) {
    const recording = listening === field;
    const voiceLabel = recording ? "停止语音" : "语音输入";
    return (
      <button
        type="button"
        aria-label={voiceLabel}
        title={voiceLabel}
        onClick={() => toggleVoiceInput(field)}
        disabled={Boolean(busy || (listening && !recording))}
        className={`size-9 shadow-sm backdrop-blur-sm ${
          recording
            ? "inline-flex animate-pulse items-center justify-center rounded-full border border-red-400/60 bg-red-500/15 text-red-600 transition"
            : "mac-btn-icon bg-white/85 hover:bg-white"
        }`}
      >
        {recording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4 text-[#18181b]" />}
      </button>
    );
  }

  function handleToggleMcp(id: string, enabled: boolean) {
    setState((prev) => {
      const currentIds = prev.enabledMcpIds ?? [];
      const nextIds = enabled
        ? currentIds.includes(id)
          ? currentIds
          : [...currentIds, id]
        : currentIds.filter((item) => item !== id);
      return {
        ...prev,
        enabledMcpIds: nextIds,
        enableCodeMatch: nextIds.length > 0,
      };
    });
  }

  function handleToggleKnowledgeBase(id: string, nextEnabled: boolean) {
    setState((prev) => {
      const currentIds = prev.enabledKnowledgeBaseIds ?? [];
      const exists = currentIds.includes(id);
      if (nextEnabled === exists) return prev;
      const nextIds = nextEnabled
        ? [...currentIds, id]
        : currentIds.filter((item) => item !== id);
      return {
        ...prev,
        enabledKnowledgeBaseIds: nextIds,
        enableLocalKnowledge: nextIds.length > 0,
      };
    });
  }

  function handleToggleLocalKnowledge(nextEnabled: boolean) {
    setState((prev) =>
      Boolean(prev.enableLocalKnowledge) === nextEnabled
        ? prev
        : { ...prev, enableLocalKnowledge: nextEnabled }
    );
  }

  async function handleSaveConfig(patch: SettingsPatch) {
    const res = await fetch("/api/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const { requirementStorageSync, error, ...updated } = (await res.json()) as
      PublicWorkbenchConfig & { error?: string; requirementStorageSync?: RequirementStorageSyncResult };
    if (!res.ok) {
      throw new Error(error || "保存配置失败");
    }
    setConfig(updated);
    if (patch.localKnowledgeDir !== undefined) {
      setState((prev) => ({ ...prev, localKnowledgeMatchResult: null }));
    }
    return requirementStorageSync;
  }

  async function handleSaveMcpServer(payload: {
    id?: string;
    name: string;
    rawConfig: string;
  }): Promise<PublicMcpServerConfig> {
    const res = await fetch("/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as PublicWorkbenchConfig & {
      verifiedServer?: PublicMcpServerConfig;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(json.error || "MCP 连接校验失败");
    }
    setConfig((prev) => ({
      ...prev,
      mcpServers: json.mcpServers ?? [],
      knowledgeConnected: (json.mcpServers ?? []).length > 0,
    }));
    setState((prev) => ({ ...prev, codeMatchResult: null }));
    const saved = json.verifiedServer ?? json.mcpServers?.[json.mcpServers.length - 1];
    if (saved) {
      showInfo(
        `MCP「${saved.name}」已对接${saved.toolCount ? `（${saved.toolCount} 个可用工具）` : ""}`
      );
    }
    return saved!;
  }

  async function handleVerifyMcpServer(id: string): Promise<PublicMcpServerConfig> {
    const res = await fetch("/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: "verify" }),
    });
    const json = (await res.json()) as PublicWorkbenchConfig & {
      verifiedServer?: PublicMcpServerConfig;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(json.error || "MCP 校验失败");
    }
    setConfig((prev) => ({
      ...prev,
      mcpServers: json.mcpServers ?? [],
      knowledgeConnected: (json.mcpServers ?? []).length > 0,
    }));
    return json.verifiedServer!;
  }

  async function handleDeleteMcpServer(id: string): Promise<void> {
    const res = await fetch(`/api/mcp?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const json = (await res.json()) as PublicWorkbenchConfig & { error?: string };
    if (!res.ok) {
      throw new Error(json.error || "删除 MCP 失败");
    }
    setConfig((prev) => ({
      ...prev,
      mcpServers: json.mcpServers ?? [],
      knowledgeConnected: (json.mcpServers ?? []).length > 0,
    }));
    setState((prev) => {
      const nextIds = (prev.enabledMcpIds ?? []).filter((item) => item !== id);
      return {
        ...prev,
        enabledMcpIds: nextIds,
        enableCodeMatch: nextIds.length > 0,
        codeMatchResult: null,
      };
    });
    showInfo("已删除该 MCP 配置");
  }

  function formatCodeContext(matches: CodeMatchItem[]) {
    return matches.map(({ filePath, snippet }) => `来源：${filePath}\n${snippet}`).join("\n\n");
  }

  async function getCodeMatches(refresh = false): Promise<CodeMatchItem[]> {
    if (enabledMcpIds.length === 0) return [];
    if (codeMatch && !refresh) return codeMatch.matches;

    const { requirement } = state;
    const mcpIds = [...enabledMcpIds];
    const cacheKey = `mcp:${[...mcpIds].sort().join(",")}`;
    const res = await fetch("/api/workflow/analyze-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requirement, mcpIds }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error);
    const matches = json.matches as CodeMatchItem[];
    setState((prev) =>
      prev.requirement === requirement
        ? { ...prev, codeMatchResult: { requirement, codeDir: cacheKey, matches } }
        : prev
    );
    return matches;
  }

  async function handleAnalyzeCode() {
    setBusy("analyze-code");
    setNotice(null);
    try {
      await getCodeMatches(true);
    } catch (err) {
      showError(err);
    } finally {
      setBusy("");
    }
  }

  async function getLocalKnowledgeMatches(refresh = false): Promise<CodeMatchItem[]> {
    if (enabledKnowledgeBaseIds.length === 0) return [];
    if (localKnowledgeMatch && !refresh) return localKnowledgeMatch.matches;

    const { title, requirement } = state;
    if (!requirement.trim()) return [];
    const kbIds = [...enabledKnowledgeBaseIds];
    const kbKey = `kb:${[...kbIds].sort().join(",")}`;
    const res = await fetch("/api/workflow/search-local-kb", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, requirement, knowledgeBaseIds: kbIds }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || "知识库检索失败");
    const matches = json.matches as CodeMatchItem[];
    setState((prev) =>
      (prev.enabledKnowledgeBaseIds ?? []).length > 0 &&
      prev.requirement === requirement &&
      prev.title.trim() === title.trim()
        ? {
            ...prev,
            localKnowledgeMatchResult: {
              requirement,
              dir: kbKey,
              matches,
              title: title.trim(),
            },
          }
        : prev
    );
    return matches;
  }

  async function handleSearchLocalKnowledge() {
    setBusy("search-local-kb");
    setNotice(null);
    try {
      await getLocalKnowledgeMatches(true);
    } catch (err) {
      showError(err);
    } finally {
      setBusy("");
    }
  }

  function handleRemoveLocalKnowledgeMatch(filePath: string) {
    setState((prev) => {
      if (!prev.localKnowledgeMatchResult) return prev;
      return {
        ...prev,
        localKnowledgeMatchResult: {
          ...prev.localKnowledgeMatchResult,
          matches: prev.localKnowledgeMatchResult.matches.filter(
            (item) => item.filePath !== filePath
          ),
        },
      };
    });
  }

  function handleToggleArchiveOnComplete(next: boolean) {
    if (next && !config.prdArchiveDir.trim()) {
      openSettings("local-kb");
      showInfo("请先在「设置 → 知识库」中选择 PRD 沉淀目录");
      return;
    }
    setState((prev) => ({
      ...prev,
      archivePrdOnComplete: next,
    }));
  }

  async function handleClarifyRequirement() {
    const requirement = state.requirement;
    const effectiveRequirement = composeRequirementWithFiles(
      requirement,
      state.requirementFiles
    );
    if (!effectiveRequirement.trim()) {
      showError("请先填写需求内容或上传参考文件");
      return;
    }

    const answered = rounds.flat().map((item) => ({
      question: item.question,
      answer: item.answer,
      skipped: item.skipped || !item.answer.trim(),
    }));
    setBusy("clarify");
    setNotice(null);
    try {
      const [codeMatches, localKbMatches] = await Promise.all([
        getCodeMatches(),
        getLocalKnowledgeMatches(),
      ]);
      const codeContext = formatCodeContext(codeMatches);
      const localKnowledgeContext = formatCodeContext(localKbMatches);
      const json = await postWorkflowStream<{ questions?: unknown[] }>(
        "/api/workflow/clarify",
        {
          requirement: effectiveRequirement,
          answered,
          codeContext,
          localKnowledgeContext,
        },
        "正在梳理澄清问题"
      );

      const rawQuestions = Array.isArray(json.questions) ? json.questions : [];
      const items: ClarificationAnswer[] = rawQuestions
        .map((entry: unknown): ClarificationAnswer | null => {
          if (typeof entry === "string" && entry.trim()) {
            return { question: entry.trim(), answer: "", options: [], skipped: false };
          }
          if (
            entry &&
            typeof entry === "object" &&
            typeof (entry as { question?: unknown }).question === "string"
          ) {
            const obj = entry as { question: string; options?: unknown };
            const options = Array.isArray(obj.options)
              ? obj.options.filter((o): o is string => typeof o === "string" && Boolean(o.trim()))
              : [];
            return {
              question: obj.question.trim(),
              answer: "",
              options,
              skipped: false,
            };
          }
          return null;
        })
        .filter((item: ClarificationAnswer | null): item is ClarificationAnswer => item !== null);

      setState((prev) => {
        if (prev.requirement !== requirement) return prev;
        const prevRounds = (prev.clarification?.rounds ?? []).map((round, rIdx, arr) =>
          rIdx === arr.length - 1
            ? round.map((q) => (q.answer.trim() ? q : { ...q, skipped: true }))
            : round
        );
        return {
          ...prev,
          clarification: {
            requirement,
            rounds: items.length ? [...prevRounds, items] : prevRounds,
            complete: items.length === 0,
          },
        };
      });
    } catch (err) {
      showError(err);
    } finally {
      setBusy("");
    }
  }

  function handleUpdateClarificationAnswer(
    roundIndex: number,
    questionIndex: number,
    patch: Partial<Pick<ClarificationAnswer, "answer" | "skipped">>
  ) {
    setState((prev) => {
      if (!prev.clarification || prev.clarification.complete) return prev;
      if (prev.clarification.rounds.length !== roundIndex + 1) return prev;
      const nextRounds = prev.clarification.rounds.map((items, index) =>
        index === roundIndex
          ? items.map((item, i) => (i === questionIndex ? { ...item, ...patch } : item))
          : items
      );
      return {
        ...prev,
        clarification: {
          ...prev.clarification,
          rounds: nextRounds,
        },
      };
    });
  }

  async function handleGenerateFlowchart(useFeedback = false) {
    if (!state.requirement.trim()) {
      showError("请先填写需求内容");
      return;
    }
    if (useFeedback && !state.flowchartFeedback.trim()) {
      showError("请先填写修改意见");
      return;
    }
    setBusy("flowchart");
    setNotice(null);
    try {
      const feedbackNote = state.flowchartFeedback.trim();
      const [codeMatches, localKbMatches] = await Promise.all([
        getCodeMatches(),
        getLocalKnowledgeMatches(),
      ]);
      const codeContext = formatCodeContext(codeMatches);
      const localKnowledgeContext = formatCodeContext(localKbMatches);
      const json = await postWorkflowStream<{
        mermaid: string;
        htmlUrl: string;
        imageDataUrl?: string;
        renderWarning?: string;
      }>(
        "/api/workflow/flowchart",
        {
          title: state.title.trim() || resolveRequirementTitle("", state.requirement),
          requirement: composeRequirementWithFiles(state.requirement, state.requirementFiles),
          codeSuggestions: codeContext,
          localKnowledgeContext,
          supplementedRequirement: useFeedback
            ? [state.supplementedRequirement, feedbackNote].filter(Boolean).join("\n")
            : state.supplementedRequirement,
          clarification: clarificationStale ? "" : formatClarificationForPrompt(rounds),
          currentMermaid: useFeedback ? state.flowchartMermaid : "",
          feedback: useFeedback ? feedbackNote : "",
        },
        "正在生成业务流程图"
      );
      unlockStep(2);
      setState((prev) => {
        if (prev.requirement !== state.requirement) return prev;
        const nextHistory = useFeedback
          ? [
              ...prev.flowchartHistory,
              {
                round: prev.flowchartHistory.length + 1,
                note: feedbackNote,
                time: new Date().toLocaleTimeString("zh-CN", {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                }),
              },
            ]
          : prev.flowchartHistory;
        return {
          ...prev,
          currentStep: 2,
          flowchartMermaid: json.mermaid,
          flowchartImageDataUrl: typeof json.imageDataUrl === "string" ? json.imageDataUrl : "",
          flowchartHtmlUrl: typeof json.htmlUrl === "string" ? json.htmlUrl : "",
          flowchartRequirement: state.requirement,
          flowchartConfirmed: false,
          flowchartFeedback:
            useFeedback && prev.flowchartFeedback.trim() === feedbackNote
              ? ""
              : prev.flowchartFeedback,
          supplementedRequirement: useFeedback
            ? [prev.supplementedRequirement, `第${nextHistory.length}轮调整：${feedbackNote}`]
                .filter(Boolean)
                .join("\n")
            : prev.supplementedRequirement,
          flowchartHistory: nextHistory,
        };
      });
      if (json.renderWarning) {
        showInfo(`已生成流程图（⚠️ ${json.renderWarning}）`);
      } else {
        showInfo(useFeedback ? "已根据修改意见更新流程图" : "流程图已生成，可在右侧预览确认");
      }
    } catch (err) {
      showError(err);
    } finally {
      setBusy("");
    }
  }

  async function addScreenshots(files: File[], pasted = false) {
    if (!files.length || busy || readingScreenshots.current) return;

    if (files.some((file) => !Object.hasOwn(PROTOTYPE_IMAGE_TYPES, file.type))) {
      showError("请选择 PNG、JPG 或 WebP 截图");
      return;
    }
    if (state.selectedScreenshots.length + files.length > MAX_PROTOTYPE_IMAGES) {
      showError(`最多可添加 ${MAX_PROTOTYPE_IMAGES} 张截图`);
      return;
    }
    const existingBytes = state.selectedScreenshots.reduce(
      (total, screenshot) => total + screenshot.size,
      0
    );
    if (
      files.some((file) => file.size < 1 || file.size > MAX_PROTOTYPE_IMAGE_BYTES) ||
      files.reduce((total, file) => total + file.size, existingBytes) > MAX_PROTOTYPE_TOTAL_BYTES
    ) {
      showError("单张截图最多 8 MB，总大小最多 24 MB");
      return;
    }

    const version = screenshotUploadVersion.current;
    readingScreenshots.current = true;
    setBusy("screenshots");
    setNotice(null);
    try {
      const items = await Promise.all(
        files.map(
          (file) =>
            new Promise<WorkflowState["selectedScreenshots"][number]>((resolve, reject) => {
              const figure = nextScreenshotNumber.current++;
              const reader = new FileReader();
              reader.onload = () =>
                resolve({
                  id: crypto.randomUUID(),
                  figure,
                  size: file.size,
                  name: pasted
                    ? `粘贴截图-${figure}.${PROTOTYPE_IMAGE_TYPES[file.type as keyof typeof PROTOTYPE_IMAGE_TYPES]}`
                    : file.name,
                  source: "upload",
                  previewUrl: String(reader.result),
                });
              reader.onerror = () => reject(new Error(`无法读取图片：${file.name}`));
              reader.readAsDataURL(file);
            })
        )
      );
      if (version === screenshotUploadVersion.current) {
        setState((prev) => ({
          ...prev,
          selectedScreenshots: [...prev.selectedScreenshots, ...items],
        }));
      }
    } catch (error) {
      if (version === screenshotUploadVersion.current) showError(error);
    } finally {
      readingScreenshots.current = false;
      setBusy("");
    }
  }

  async function handleGeneratePrototype() {
    const isEdit = Boolean(state.prototypeHtml);
    if (isEdit && !state.prototypeEditPrompt.trim()) {
      showError("请填写本轮修改意见");
      return;
    }
    if (
      !isEdit &&
      !state.requirement.trim() &&
      !state.flowchartMermaid.trim() &&
      !state.prototypeDescription.trim() &&
      !state.selectedScreenshots.length
    ) {
      showError("请至少填写需求内容、参考截图或界面说明");
      return;
    }

    const version = screenshotUploadVersion.current;
    const editPromptSnapshot = state.prototypeEditPrompt;
    setBusy("prototype");
    setNotice(null);
    try {
      const json = await postWorkflowStream<{
        html: string;
        previewUrl: string;
        captures?: PrototypeCaptureItem[];
        captureWarning?: string;
      }>(
        "/api/workflow/prototype",
        {
          requirement: composeRequirementWithFiles(state.requirement, state.requirementFiles),
          supplementedRequirement: state.supplementedRequirement,
          flowchartMermaid: state.flowchartMermaid,
          screenshots: state.selectedScreenshots.map(({ figure, name, previewUrl }) => ({
            figure,
            name,
            dataUrl: previewUrl,
          })),
          description: state.prototypeDescription,
          currentHtml: state.prototypeHtml,
          editPrompt: isEdit ? editPromptSnapshot : "",
        },
        isEdit ? "正在修改交互原型" : "正在生成交互原型"
      );
      if (version !== screenshotUploadVersion.current) return;
      const captures = Array.isArray(json.captures) ? json.captures : [];
      setState((prev) => {
        const prevHistory = prev.prototypeHistory ?? [];
        const nextHistory =
          isEdit && editPromptSnapshot
            ? [
                ...prevHistory,
                {
                  round: prevHistory.length + 1,
                  note: editPromptSnapshot,
                  time: new Date().toLocaleTimeString("zh-CN", {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                },
              ]
            : prevHistory;
        return {
          ...prev,
          prototypeHtml: json.html,
          prototypePreviewUrl: json.previewUrl,
          prototypeCaptures: captures,
          prototypeHistory: nextHistory,
          prototypeConfirmed: false,
          prototypeEditPrompt:
            isEdit && prev.prototypeEditPrompt === editPromptSnapshot
              ? ""
              : prev.prototypeEditPrompt,
        };
      });
      if (json.captureWarning) {
        showInfo(`原型已生成。${json.captureWarning}`);
      } else if (captures.length > 0) {
        showInfo(`交互原型已生成，已在右侧展示预览，并自动截取 ${captures.length} 张关键界面图`);
      } else {
        showInfo("交互原型已生成，可在右侧直接体验");
      }
    } catch (err) {
      if (version === screenshotUploadVersion.current) showError(err);
    } finally {
      setBusy("");
    }
  }

  function handleClearPrototype() {
    setState((prev) => ({
      ...prev,
      prototypeHtml: "",
      prototypePreviewUrl: "",
      prototypeCaptures: [],
      prototypeEditPrompt: "",
      prototypeHistory: [],
      prototypeConfirmed: false,
    }));
    showInfo("已清空交互原型，进入下一步将按需求/参考截图生成 PRD");
  }

  async function handleRecapturePrototype() {
    if (!state.prototypeHtml.trim() || busy) return;
    setBusy("prototype-capture");
    setNotice(null);
    try {
      const res = await fetch("/api/workflow/prototype/capture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html: state.prototypeHtml }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      const captures = Array.isArray(json.captures) ? json.captures : [];
      setState((prev) => ({ ...prev, prototypeCaptures: captures }));
      if (json.captureWarning) {
        showInfo(json.captureWarning);
      } else {
        showInfo(`已重新自动截取 ${captures.length} 张原型界面图`);
      }
    } catch (err) {
      showError(err);
    } finally {
      setBusy("");
    }
  }

  function handleUpdateCapture(
    id: string,
    patch: Partial<Pick<PrototypeCaptureItem, "title" | "note">>
  ) {
    setState((prev) => ({
      ...prev,
      prototypeCaptures: prev.prototypeCaptures.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }));
  }

  async function savePrdToHistory(params: {
    id?: string;
    title: string;
    requirement: string;
    prdMarkdown: string;
    markers: AvailableMarker[];
    flowchartMermaid?: string;
    version: number;
    trackSaveStatus?: boolean;
    completed?: boolean;
    includeSnapshot?: boolean;
  }): Promise<PrdHistoryMeta | null> {
    if (!params.prdMarkdown.trim()) return null;
    if (params.trackSaveStatus) {
      setPrdSaveStatus("saving");
    }
    const resolvedTitle = resolveRequirementTitle(
      params.title,
      params.requirement,
      params.prdMarkdown
    );
    let markersToSave = params.markers;
    if (
      params.flowchartMermaid?.trim() &&
      markersToSave.some((m) => m.id === "flowchart" && !m.src)
    ) {
      const rendered = await renderMermaidToPngDataUrl(params.flowchartMermaid).catch(
        () => ""
      );
      if (rendered) {
        markersToSave = markersToSave.map((m) =>
          m.id === "flowchart" && !m.src ? { ...m, src: rendered } : m
        );
      }
    }

    const shouldSendSnapshot =
      params.includeSnapshot === true || params.completed === true || !params.id;

    try {
      const res = await fetch("/api/history", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: params.id || undefined,
          title: resolvedTitle,
          prdMarkdown: params.prdMarkdown,
          markers: markersToSave,
          completed: params.completed,
          poolId: state.poolId || undefined,
          intakeTicketId: state.intakeTicketId || undefined,
          ...(shouldSendSnapshot
            ? {
                snapshot: {
                  ...state,
                  title: params.title,
                  prdMarkdown: params.prdMarkdown,
                },
                unlockedSteps,
              }
            : {}),
        }),
      });
      if (!res.ok) {
        if (params.trackSaveStatus) setPrdSaveStatus("dirty");
        return null;
      }
      const json = (await res.json()) as { meta?: PrdHistoryMeta; isNew?: boolean };
      const savedMeta = json.meta;
      if (!savedMeta) {
        if (params.trackSaveStatus) setPrdSaveStatus("dirty");
        return null;
      }

      setHistoryItems((prev) =>
        [
          savedMeta,
          ...prev.filter((item) => item.id !== savedMeta.id),
        ].sort((a, b) =>
          (b.completedAt || b.updatedAt).localeCompare(a.completedAt || a.updatedAt)
        )
      );

      if (json.isNew) {
        setUnreadHistoryCount((prev) => {
          const next = prev + 1;
          saveHistoryUnreadCount(next);
          return next;
        });
      }

      if (params.version === screenshotUploadVersion.current) {
        lastSyncedHistoryRef.current = `${savedMeta.id}::${resolvedTitle}::${params.prdMarkdown}`;
        setState((prev) =>
          prev.historyId === savedMeta.id ? prev : { ...prev, historyId: savedMeta.id }
        );
        if (params.trackSaveStatus) {
          setPrdSaveStatus("saved");
        }
      }
      return savedMeta;
    } catch {
      if (params.trackSaveStatus) setPrdSaveStatus("dirty");
      return null;
    }
  }

  async function handleUploadPrdImages(files: File[]): Promise<AvailableMarker[]> {
    const imageFiles = files.filter((f) => f.type.startsWith("image/"));
    if (imageFiles.length === 0) return [];
    let maxFigure = Math.max(
      nextScreenshotNumber.current - 1,
      ...state.selectedScreenshots.map((s) => s.figure),
      0
    );
    for (const match of state.prdMarkdown.matchAll(/\{\{\s*IMAGE\s*:\s*ref-(\d+)\s*\}\}/g)) {
      const n = Number.parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxFigure) maxFigure = n;
    }

    const newScreenshots: WorkflowState["selectedScreenshots"] = [];
    const newMarkers: AvailableMarker[] = [];
    for (const file of imageFiles) {
      const dataUrl = await readImageFileAsDataUrl(file).catch(() => "");
      if (!dataUrl) continue;
      maxFigure += 1;
      const figure = maxFigure;
      const label = file.name
        ? `参考截图 ${figure}（${file.name.replace(/\.[^.]+$/, "").slice(0, 24)}）`
        : `参考截图 ${figure}`;
      newScreenshots.push({
        id: `prd-upload-${Date.now()}-${figure}`,
        name: file.name || `参考截图 ${figure}`,
        source: "upload",
        previewUrl: dataUrl,
        figure,
        size: dataUrl.length,
      });
      newMarkers.push({
        id: `ref-${figure}`,
        label,
        src: dataUrl,
      });
    }

    if (newScreenshots.length === 0) return [];
    nextScreenshotNumber.current = maxFigure + 1;
    setState((prev) => ({
      ...prev,
      selectedScreenshots: [...prev.selectedScreenshots, ...newScreenshots],
    }));
    setPrdSaveStatus("dirty");
    return newMarkers;
  }

  function handleSavePrdNow(overrideMarkdown?: string) {
    const markdownToSave = overrideMarkdown ?? state.prdMarkdown;
    if (busy || !markdownToSave.trim()) return;
    const resolvedTitle = resolveRequirementTitle(
      state.title,
      state.requirement,
      markdownToSave
    );
    const snapshotKey = `${state.historyId}::${resolvedTitle}::${markdownToSave}`;
    if (state.historyId && snapshotKey === lastSyncedHistoryRef.current) {
      setPrdSaveStatus("saved");
      return;
    }
    void savePrdToHistory({
      id: state.historyId || undefined,
      title: state.title,
      requirement: state.requirement,
      prdMarkdown: markdownToSave,
      markers: availableMarkers,
      flowchartMermaid: state.flowchartMermaid,
      version: screenshotUploadVersion.current,
      trackSaveStatus: true,
    });
  }

  // Keep PRD history updated when user edits title or markdown
  useEffect(() => {
    if (!draftHydrated.current || busy) return;
    if (!state.prdMarkdown.trim()) return;
    if (!state.historyId && prdSaveStatus !== "dirty") return;
    const resolvedTitle = resolveRequirementTitle(
      state.title,
      state.requirement,
      state.prdMarkdown
    );
    const snapshotKey = `${state.historyId}::${resolvedTitle}::${state.prdMarkdown}`;
    if (state.historyId && snapshotKey === lastSyncedHistoryRef.current) return;

    const version = screenshotUploadVersion.current;
    const timer = window.setTimeout(() => {
      void savePrdToHistory({
        id: state.historyId || undefined,
        title: state.title,
        requirement: state.requirement,
        prdMarkdown: state.prdMarkdown,
        markers: availableMarkers,
        flowchartMermaid: state.flowchartMermaid,
        version,
        trackSaveStatus: true,
      });
    }, 800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.historyId, state.title, state.prdMarkdown, availableMarkers, busy, prdSaveStatus]);

  function handleOpenHistory() {
    setHistoryOpen(true);
    if (unreadHistoryCount > 0) {
      setUnreadHistoryCount(0);
      saveHistoryUnreadCount(0);
    }
  }

  function handleHistoryUpdated(updatedMeta: PrdHistoryMeta, updatedMarkdown: string) {
    setHistoryItems((prev) =>
      [
        updatedMeta,
        ...prev.filter((item) => item.id !== updatedMeta.id),
      ].sort((a, b) =>
        (b.completedAt || b.updatedAt).localeCompare(a.completedAt || a.updatedAt)
      )
    );
    setState((prev) => {
      if (prev.historyId !== updatedMeta.id) return prev;
      const syncedTitle = resolveRequirementTitle(
        updatedMeta.title,
        prev.requirement,
        updatedMarkdown
      );
      lastSyncedHistoryRef.current = `${updatedMeta.id}::${syncedTitle}::${updatedMarkdown}`;
      setPrdSaveStatus("saved");
      return { ...prev, title: updatedMeta.title, prdMarkdown: updatedMarkdown };
    });
  }

  function handleHistoryDeleted(deletedId: string) {
    setHistoryItems((prev) => prev.filter((item) => item.id !== deletedId));
    setState((prev) => {
      if (prev.historyId !== deletedId) return prev;
      lastSyncedHistoryRef.current = "";
      setPrdSaveStatus("idle");
      return { ...prev, historyId: "" };
    });
  }

  async function handleGeneratePrd() {
    if (!hasAnyWorkflowInput) {
      showError("请先填写需求内容或添加参考截图");
      return;
    }
    const version = screenshotUploadVersion.current;
    const currentHistoryId = state.historyId;
    const currentTitle = state.title;
    const currentRequirement = state.requirement;
    const currentFlowchartMermaid = state.flowchartMermaid;
    const currentMarkers = availableMarkers;
    const requestTitle = currentTitle.trim() || resolveRequirementTitle("", currentRequirement);
    setBusy("prd");
    setNotice(null);
    try {
      const localKnowledgeContext =
        enabledKnowledgeBaseIds.length > 0 && currentRequirement.trim()
          ? formatCodeContext(await getLocalKnowledgeMatches())
          : "";
      const json = await postWorkflowStream<{ prdMarkdown: string }>(
        "/api/workflow/prd",
        {
          title: requestTitle,
          requirement: currentRequirement,
          codeSuggestions: codeMatch?.matches.map(({ filePath }) => filePath).join("\n") ?? "",
          localKnowledgeContext,
          supplementedRequirement: state.supplementedRequirement,
          flowchartMermaid: currentFlowchartMermaid,
          clarification: formatClarificationForPrompt(rounds),
          prototypeNotes: state.prototypeHtml ? state.prototypeDescription : "",
          prototypeHtml: state.prototypeHtml,
          prototypeCaptures: state.prototypeCaptures.length
            ? state.prototypeCaptures.map(({ id, title, note, dataUrl }) => ({
                id,
                title,
                note,
                dataUrl,
              }))
            : undefined,
          screenshotNotes: state.selectedScreenshots.length
            ? [state.prototypeDescription, state.prototypeHtml ? state.prototypeEditPrompt : ""]
                .filter((note) => note.trim())
                .join("\n\n")
            : "",
          screenshots: state.selectedScreenshots.length
            ? state.selectedScreenshots.map(({ figure, name, previewUrl }) => ({
                figure,
                name,
                dataUrl: previewUrl,
              }))
            : undefined,
        },
        "正在生成 PRD 文档"
      );
      if (version === screenshotUploadVersion.current) {
        resetDingtalkImportState();
        setState((prev) => ({
          ...prev,
          prdMarkdown: json.prdMarkdown,
          prdReviewRounds: [],
          prdGateRounds: [],
        }));
        void savePrdToHistory({
          id: currentHistoryId || undefined,
          title: currentTitle,
          requirement: currentRequirement,
          prdMarkdown: json.prdMarkdown,
          markers: currentMarkers,
          flowchartMermaid: currentFlowchartMermaid,
          version,
          includeSnapshot: true,
        });
      }
    } catch (err) {
      showError(err);
    } finally {
      setBusy("");
    }
  }

  async function runPrdAudit(mode: "standard" | "gate") {
    if (!state.prdMarkdown.trim() || busy) return;
    const version = screenshotUploadVersion.current;
    const currentPrd = state.prdMarkdown;
    const field = mode === "gate" ? "prdGateRounds" : "prdReviewRounds";
    const previousRounds = state[field] ?? [];
    const requestTitle = resolveRequirementTitle(
      state.title,
      state.requirement,
      currentPrd
    );
    setBusy(mode === "gate" ? "prd-gate-review" : "prd-review");
    setNotice(null);
    try {
      const nextRound = previousRounds.length + 1;
      const json = await postWorkflowStream<{ reviewRound?: PrdReviewRound }>(
        mode === "gate" ? "/api/workflow/prd/gate-review" : "/api/workflow/prd/review",
        {
          title: requestTitle,
          requirement: composeRequirementWithFiles(state.requirement, state.requirementFiles),
          clarification: formatClarificationForPrompt(rounds),
          supplementedRequirement: state.supplementedRequirement,
          prdMarkdown: currentPrd,
          previousRounds,
        },
        mode === "gate"
          ? `正在执行第 ${nextRound} 轮需求门禁审查`
          : `正在执行第 ${nextRound} 轮 AI 规范审查`
      );
      if (version === screenshotUploadVersion.current && json.reviewRound) {
        setState((prev) => ({
          ...prev,
          [field]: [...(prev[field] ?? []), json.reviewRound!],
        }));
      }
    } catch (err) {
      showError(err);
    } finally {
      setBusy("");
    }
  }

  function toggleAuditIssueResolved(
    field: "prdReviewRounds" | "prdGateRounds",
    roundNumber: number,
    issueId: string
  ) {
    setState((prev) => ({
      ...prev,
      [field]: (prev[field] ?? []).map((round) =>
        round.round !== roundNumber
          ? round
          : {
              ...round,
              issues: round.issues.map((item) =>
                item.id === issueId ? { ...item, resolved: !item.resolved } : item
              ),
            }
      ),
    }));
  }

  const handleGateReviewPrd = () => {
    setGateFixUndoMap({});
    void runPrdAudit("gate");
  };
  const handleToggleGateIssueResolved = (roundNumber: number, issueId: string) =>
    toggleAuditIssueResolved("prdGateRounds", roundNumber, issueId);

  function markGateIssueApplied(
    roundNumber: number,
    issueId: string,
    appliedOption: PrdFixOption,
    attachIfMissing = false
  ) {
    setState((prev) => ({
      ...prev,
      prdGateRounds: (prev.prdGateRounds ?? []).map((round) =>
        round.round !== roundNumber
          ? round
          : {
              ...round,
              issues: round.issues.map((item) => {
                if (item.id !== issueId) return item;
                const existingOptions = item.fixOptions ?? [];
                const hasOpt = existingOptions.some((o) => o.id === appliedOption.id);
                const nextOptions =
                  attachIfMissing && !hasOpt
                    ? [...existingOptions, appliedOption]
                    : item.fixOptions;
                return {
                  ...item,
                  resolved: true,
                  appliedFixId: appliedOption.id,
                  ...(nextOptions ? { fixOptions: nextOptions } : {}),
                };
              }),
            }
      ),
    }));
  }

  async function handleGenerateGateFixOptions(
    roundNumber: number,
    issue: PrdReviewIssue
  ) {
    if (
      !state.prdMarkdown.trim() ||
      busy ||
      applyingGateIssueId ||
      generatingGateOptionsIssueId
    ) {
      return;
    }

    setGeneratingGateOptionsIssueId(issue.id);
    setNotice(null);
    try {
      const currentPrd = state.prdMarkdown;
      const requestTitle = resolveRequirementTitle(
        state.title,
        state.requirement,
        currentPrd
      );
      const res = await fetch("/api/workflow/prd/fix-options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: requestTitle,
          prdMarkdown: currentPrd,
          issue: {
            id: issue.id,
            section: issue.section,
            anchorText: issue.anchorText,
            issue: issue.issue,
            suggestion: issue.suggestion,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "生成处理方案失败");
      }
      const fixOptions = Array.isArray(json.fixOptions)
        ? (json.fixOptions as PrdFixOption[])
        : [];
      if (fixOptions.length === 0) {
        throw new Error("未生成有效的处理方案，请重试");
      }
      setState((prev) => ({
        ...prev,
        prdGateRounds: (prev.prdGateRounds ?? []).map((round) =>
          round.round !== roundNumber
            ? round
            : {
                ...round,
                issues: round.issues.map((item) =>
                  item.id === issue.id ? { ...item, fixOptions } : item
                ),
              }
        ),
      }));
      setNotice({
        type: "info",
        text: `已为该问题生成 ${fixOptions.length} 个处理方案卡片，请审阅后选择其一应用。`,
      });
    } catch (err) {
      showError(err);
    } finally {
      setGeneratingGateOptionsIssueId(null);
    }
  }

  async function handleApplyGateFix(
    roundNumber: number,
    issue: PrdReviewIssue,
    option: PrdFixOption
  ) {
    if (
      !state.prdMarkdown.trim() ||
      busy ||
      applyingGateIssueId ||
      generatingGateOptionsIssueId
    ) {
      return;
    }

    const currentPrd = state.prdMarkdown;

    // 1. Fast path: apply selected fixOption locally with zero wait
    const localResult = applyPrdFixLocally(currentPrd, issue, option);
    if (localResult.ok && localResult.nextMarkdown !== currentPrd) {
      setState((prev) => ({ ...prev, prdMarkdown: localResult.nextMarkdown }));
      setPrdSaveStatus("dirty");
      handleSavePrdNow(localResult.nextMarkdown);
      markGateIssueApplied(roundNumber, issue.id, option);
      setGateFixUndoMap((prev) => ({
        ...prev,
        [issue.id]: {
          roundNumber,
          prevMarkdown: currentPrd,
          nextMarkdown: localResult.nextMarkdown,
          originalText:
            option.mode === "replace" ? localResult.matchedText : undefined,
          insertedText:
            option.mode === "append"
              ? `\n${option.replacement.trim()}`
              : option.replacement.trim(),
        },
      }));
      setNotice({
        type: "info",
        text: `已按你选择的「${option.label}」改写 PRD 正文，可随时撤销。`,
      });
      return;
    }

    // 2. Fallback path: anchorText drifted -> ask AI to place the EXACT chosen option accurately
    setApplyingGateIssueId(issue.id);
    setNotice(null);
    try {
      const requestTitle = resolveRequirementTitle(
        state.title,
        state.requirement,
        currentPrd
      );
      const res = await fetch("/api/workflow/prd/apply-fix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: requestTitle,
          prdMarkdown: currentPrd,
          issue: {
            id: issue.id,
            section: issue.section,
            anchorText: issue.anchorText,
            issue: issue.issue,
            suggestion: issue.suggestion,
          },
          option,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "按所选方案改写正文失败");
      }

      const nextMarkdown =
        typeof json.nextMarkdown === "string" ? json.nextMarkdown : "";
      const appliedOption = (json.appliedOption as PrdFixOption | undefined) ?? option;
      if (!nextMarkdown) {
        throw new Error("未收到有效的修复结果，请重试");
      }

      setState((prev) => ({ ...prev, prdMarkdown: nextMarkdown }));
      setPrdSaveStatus("dirty");
      handleSavePrdNow(nextMarkdown);
      markGateIssueApplied(roundNumber, issue.id, appliedOption, false);
      setGateFixUndoMap((prev) => ({
        ...prev,
        [issue.id]: {
          roundNumber,
          prevMarkdown: currentPrd,
          nextMarkdown,
          originalText:
            appliedOption.mode === "replace" ? appliedOption.targetText : undefined,
          insertedText:
            appliedOption.mode === "append"
              ? `\n${appliedOption.replacement.trim()}`
              : appliedOption.replacement.trim(),
        },
      }));
      setNotice({
        type: "info",
        text: `已按你选择的「${appliedOption.label}」精准落盘，可随时撤销。`,
      });
    } catch (err) {
      showError(err);
    } finally {
      setApplyingGateIssueId(null);
    }
  }

  async function handleApplyCustomGateFix(
    roundNumber: number,
    issue: PrdReviewIssue,
    instruction: string
  ) {
    const trimmed = instruction.trim();
    if (
      !trimmed ||
      !state.prdMarkdown.trim() ||
      busy ||
      applyingGateIssueId ||
      generatingGateOptionsIssueId
    ) {
      return;
    }

    const currentPrd = state.prdMarkdown;
    setApplyingGateIssueId(issue.id);
    setNotice(null);
    try {
      const requestTitle = resolveRequirementTitle(
        state.title,
        state.requirement,
        currentPrd
      );
      const res = await fetch("/api/workflow/prd/apply-fix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: requestTitle,
          prdMarkdown: currentPrd,
          issue: {
            id: issue.id,
            section: issue.section,
            anchorText: issue.anchorText,
            issue: issue.issue,
            suggestion: issue.suggestion,
          },
          customInstruction: trimmed,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "按自定义要求修改正文失败");
      }

      const nextMarkdown =
        typeof json.nextMarkdown === "string" ? json.nextMarkdown : "";
      const appliedOption = json.appliedOption as PrdFixOption | undefined;
      if (!nextMarkdown || !appliedOption) {
        throw new Error("未收到有效的修改结果，请重试");
      }

      setState((prev) => ({ ...prev, prdMarkdown: nextMarkdown }));
      setPrdSaveStatus("dirty");
      handleSavePrdNow(nextMarkdown);
      markGateIssueApplied(roundNumber, issue.id, appliedOption, true);
      setGateFixUndoMap((prev) => ({
        ...prev,
        [issue.id]: {
          roundNumber,
          prevMarkdown: currentPrd,
          nextMarkdown,
          originalText:
            appliedOption.mode === "replace" ? appliedOption.targetText : undefined,
          insertedText:
            appliedOption.mode === "append"
              ? `\n${appliedOption.replacement.trim()}`
              : appliedOption.replacement.trim(),
        },
      }));
      setNotice({
        type: "info",
        text: `已按你的自定义要求改写 PRD 正文，可随时撤销。`,
      });
    } catch (err) {
      showError(err);
    } finally {
      setApplyingGateIssueId(null);
    }
  }

  function handleUndoGateFix(roundNumber: number, issueId: string) {
    const snap = gateFixUndoMap[issueId];
    if (!snap) return;

    let restoredMarkdown: string | null = null;
    if (state.prdMarkdown === snap.nextMarkdown) {
      restoredMarkdown = snap.prevMarkdown;
    } else if (snap.insertedText && state.prdMarkdown.includes(snap.insertedText)) {
      restoredMarkdown = state.prdMarkdown.replace(
        snap.insertedText,
        snap.originalText ?? ""
      );
    }

    if (restoredMarkdown === null) {
      setNotice({
        type: "error",
        text: "正文在采纳后又发生了其他改动，无法自动撤销该条修改，请点击「定位修改」手动调整。",
      });
      return;
    }

    setState((prev) => ({
      ...prev,
      prdMarkdown: restoredMarkdown,
      prdGateRounds: (prev.prdGateRounds ?? []).map((round) =>
        round.round !== roundNumber
          ? round
          : {
              ...round,
              issues: round.issues.map((item) =>
                item.id === issueId
                  ? { ...item, resolved: false, appliedFixId: undefined }
                  : item
              ),
            }
      ),
    }));
    setPrdSaveStatus("dirty");
    handleSavePrdNow(restoredMarkdown);
    setGateFixUndoMap((prev) => {
      const next = { ...prev };
      delete next[issueId];
      return next;
    });
    setNotice({
      type: "info",
      text: "已撤销该条修改并恢复 PRD 原文。",
    });
  }

  function enterStep3() {
    unlockStep(3);
    setState((prev) => ({
      ...prev,
      flowchartConfirmed: Boolean(prev.flowchartMermaid),
      currentStep: 3,
    }));
  }

  function enterStep4AndMaybeGenerate() {
    unlockStep(4);
    setState((prev) => ({
      ...prev,
      prototypeConfirmed: Boolean(prev.prototypeHtml),
      currentStep: 4,
    }));
    if (!state.prdMarkdown.trim() && !busy && hasAnyWorkflowInput) {
      void handleGeneratePrd();
    }
  }

  async function downloadPrdWord() {
    if (!state.prdMarkdown.trim() || busy) return;
    const version = screenshotUploadVersion.current;
    setBusy("prd-word");
    setNotice(null);
    try {
      const exportTitle = resolveRequirementTitle(
        state.title,
        state.requirement,
        state.prdMarkdown
      );
      const form = new FormData();
      form.set("title", exportTitle);
      form.set("markdown", state.prdMarkdown);
      if (state.flowchartMermaid.trim()) {
        const flowchartPng =
          state.flowchartImageDataUrl ||
          (await renderMermaidToPngDataUrl(state.flowchartMermaid));
        if (flowchartPng) {
          form.set("flowchartImage", flowchartPng);
        }
      }
      if (state.selectedScreenshots.length) {
        form.set(
          "referenceScreenshots",
          JSON.stringify(
            state.selectedScreenshots.map(({ figure, name, previewUrl }) => ({
              figure,
              name,
              dataUrl: previewUrl,
            }))
          )
        );
        form.set("referenceNotes", state.prototypeDescription);
      }
      if (state.prototypeCaptures.length) {
        form.set(
          "prototypeCaptures",
          JSON.stringify(
            state.prototypeCaptures.map(({ id, title, note, dataUrl }) => ({
              id,
              title,
              note,
              dataUrl,
            }))
          )
        );
      }
      const response = await fetch("/api/workflow/prd/word", { method: "POST", body: form });
      if (!response.ok) {
        const error = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(error?.error || "Word 导出失败，请重试");
      }
      const file = await response.blob();
      if (version === screenshotUploadVersion.current) {
        downloadFile(file, `${exportTitle}.docx`);
        showInfo("Word 文档已开始下载");
      }
    } catch (error) {
      if (version === screenshotUploadVersion.current) showError(error);
    } finally {
      setBusy("");
    }
  }

  async function handleOpenMarkerPreview(marker: AvailableMarker) {
    const token = `{{IMAGE:${marker.id}}}`;
    let src = marker.src;
    if (!src && marker.isFlowchart && state.flowchartMermaid.trim()) {
      src = (await renderMermaidToPngDataUrl(state.flowchartMermaid)) || undefined;
    }
    if (src) {
      setPreviewImage({ src, title: marker.label, token });
    } else if (marker.isFlowchart && state.flowchartHtmlUrl) {
      window.open(state.flowchartHtmlUrl, "_blank", "noopener,noreferrer");
    } else {
      showError("暂无法预览该图片");
    }
  }

  async function copyToClipboard(text: string, infoText?: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      if (infoText) showInfo(infoText);
      return true;
    } catch {
      showError("无法自动写入剪贴板，请手动全选复制");
      return false;
    }
  }

  async function copyPrd() {
    const ok = await copyToClipboard(state.prdMarkdown);
    if (!ok) return;
    setCopiedPrd(true);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopiedPrd(false), 2000);
  }

  function downloadFile(file: Blob, filename: string) {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function downloadPrd() {
    const exportTitle = resolveRequirementTitle(
      state.title,
      state.requirement,
      state.prdMarkdown
    );
    const markdown = await exportPrdMarkdownWithInlineImages(state.prdMarkdown, availableMarkers);
    const file = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    downloadFile(file, `${exportTitle}.md`);
  }

  function resetDingtalkImportState() {
    dingtalkImportVersion.current += 1;
    setImportingDingtalk(false);
    setDingtalkImportResult(null);
  }

  async function handleImportDingtalk() {
    if (!config.dingtalkMcp?.configured) {
      setSettingsTab("dingtalk-mcp");
      setSettingsOpen(true);
      return;
    }
    const importVersion = ++dingtalkImportVersion.current;
    const exportTitle = resolveRequirementTitle(
      state.title,
      state.requirement,
      state.prdMarkdown
    );
    setImportingDingtalk(true);
    setDingtalkImportResult(null);
    try {
      const prepared = await preparePrdForDingtalkImport(state.prdMarkdown, availableMarkers);
      if (importVersion !== dingtalkImportVersion.current) return;
      if (!prepared.markdown) {
        setDingtalkImportResult({ ok: false, message: "当前没有可导入的 PRD 内容" });
        return;
      }
      const res = await fetch("/api/workflow/prd/dingtalk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: exportTitle,
          markdown: prepared.markdown,
          images: prepared.images,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        url?: string;
        message?: string;
        pendingAttachments?: Array<{ label: string; path: string; location: string }>;
        warnings?: string[];
        error?: string;
      };
      if (importVersion !== dingtalkImportVersion.current) return;
      if (!res.ok) {
        throw new Error(json.error || "导入钉钉文档失败");
      }
      setDingtalkImportResult({
        ok: true,
        message: json.message || "已导入至钉钉文档",
        url: json.url || undefined,
        pendingAttachments: json.pendingAttachments,
        warnings: json.warnings,
      });
    } catch (err) {
      if (importVersion === dingtalkImportVersion.current) {
        setDingtalkImportResult({
          ok: false,
          message: err instanceof Error ? err.message : "导入钉钉文档失败",
        });
      }
    } finally {
      if (importVersion === dingtalkImportVersion.current) {
        setImportingDingtalk(false);
      }
    }
  }

  function persistPoolSnapshot(snapshot: WorkflowState) {
    const fingerprint = getWorkflowContentFingerprint(snapshot);
    lastPoolSnapshotRef.current = fingerprint;
    saveWorkbenchDraft(snapshot, DEFAULT_TITLE, fingerprint);
    void saveServerWorkbenchDraft(snapshot, DEFAULT_TITLE, fingerprint);
  }

  async function suspendCurrentStateToPool() {
    const resolvedTitle = resolveRequirementTitle(
      state.title,
      state.requirement,
      state.prdMarkdown
    );
    const res = await fetch("/api/pool", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: state.poolId || undefined,
        title: resolvedTitle,
        status: "suspended",
        snapshot: state,
        unlockedSteps,
      }),
    });
    const json = (await res.json()) as {
      meta?: RequirementPoolMeta;
      archivePath?: string;
      archiveWarning?: string;
      error?: string;
    };
    if (!res.ok || !json.meta) {
      throw new Error(json.error || "挂起需求失败");
    }
    const savedMeta = json.meta;
    persistPoolSnapshot({ ...state, poolId: savedMeta.id });
    setState((prev) => ({ ...prev, poolId: savedMeta.id }));
    setPoolItems((prev) => [
      savedMeta,
      ...prev.filter((item) => item.id !== savedMeta.id),
    ]);
    const archiveNote = json.archiveWarning
      ? `，⚠️ ${json.archiveWarning}`
      : json.archivePath
        ? "，已保存至「已挂起」"
        : "";
    return { title: savedMeta.title, archiveNote };
  }

  async function handleSuspendCurrent() {
    if (!hasUnsavedWork || busy) return;
    setBusy("pool-suspend");
    setNotice(null);
    try {
      const saved = await suspendCurrentStateToPool();
      void refreshIntakeActiveCount();
      performResetWorkbench();
      showInfo(`已将「${saved.title}」挂起至需求池${saved.archiveNote}`);
    } catch (err) {
      showError(err);
    } finally {
      setBusy("");
    }
  }

  async function handleCompleteCurrent() {
    if (!hasUnsavedWork || busy) return;
    setBusy("complete");
    setNotice(null);
    try {
      const completedTitle = resolveRequirementTitle(
        state.title,
        state.requirement,
        state.prdMarkdown
      );
      const doneNotes: string[] = [];

      // 1. Sync latest PRD + full workflow snapshot into history if generated
      if (state.prdMarkdown.trim()) {
        const saved = await savePrdToHistory({
          id: state.historyId || undefined,
          title: state.title,
          requirement: state.requirement,
          prdMarkdown: state.prdMarkdown,
          markers: availableMarkers,
          flowchartMermaid: state.flowchartMermaid,
          version: screenshotUploadVersion.current,
          trackSaveStatus: true,
          completed: true,
          includeSnapshot: true,
        });
        if (!saved) {
          throw new Error("保存 PRD 到历史记录失败，请稍后重试");
        }
        doneNotes.push("已存历史记录（保留全流程上下文）");

        // 2. Save each configured local copy independently (optional, non-blocking when unconfigured).
        const hasStorageDir = Boolean(config.requirementStorageDir.trim());
        const archiveDir = config.prdArchiveDir.trim();
        const shouldArchive =
          Boolean(archiveDir) && (state.archivePrdOnComplete ?? true);
        const archiveTitle =
          state.title.trim() ||
          resolveRequirementTitle("", state.requirement, state.prdMarkdown);
        const tasks: Promise<string>[] = [];

        if (hasStorageDir) {
          tasks.push(
            (async () => {
              const res = await fetch("/api/workflow/prd/store", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ historyId: saved.id }),
              });
              if (!res.ok) {
                const json = (await res.json().catch(() => null)) as { error?: string } | null;
                throw new Error(json?.error || "保存至「已完结」失败");
              }
              return "已备份至本地「已完结」";
            })()
          );
        }

        if (shouldArchive) {
          tasks.push(
            (async () => {
              const archiveKey = `${archiveDir}::${archiveTitle}::${state.prdMarkdown}`;
              if (lastArchivedPrdRef.current === archiveKey) return "已沉淀到知识库";
              const res = await fetch("/api/workflow/prd/archive", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ title: archiveTitle, prdMarkdown: state.prdMarkdown }),
              });
              const json = (await res.json().catch(() => null)) as {
                fileName?: string;
                error?: string;
              } | null;
              if (!res.ok) throw new Error(json?.error || "PRD 自动沉淀到知识库失败");
              lastArchivedPrdRef.current = archiveKey;
              return json?.fileName ? `已沉淀 ${json.fileName}` : "已沉淀到知识库";
            })()
          );
        }

        if (tasks.length > 0) {
          const saves = await Promise.allSettled(tasks);
          const errors: string[] = [];
          for (const save of saves) {
            if (save.status === "fulfilled") doneNotes.push(save.value);
            else errors.push(save.reason instanceof Error ? save.reason.message : String(save.reason));
          }
          if (errors.length > 0) throw new Error(errors.join("；"));
        }
      }

      // 3. Remove from active requirement pool and sync intake ticket -> completed
      if (state.poolId) {
        const poolId = state.poolId;
        const qs = new URLSearchParams({ reason: "complete" });
        if (state.intakeTicketId) qs.set("intakeTicketId", state.intakeTicketId);
        const res = await fetch(`/api/pool/${encodeURIComponent(poolId)}?${qs.toString()}`, {
          method: "DELETE",
        });
        if (!res.ok && res.status !== 404) {
          const json = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(json?.error || "从需求池移除失败");
        }
        setPoolItems((prev) => prev.filter((item) => item.id !== poolId));
        doneNotes.push("已移出需求池");
      } else if (!state.prdMarkdown.trim() && state.intakeTicketId) {
        await fetch("/api/intake/ticket/update", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: state.intakeTicketId, pool_status: "completed" }),
        }).catch(() => {});
      }

      void refreshIntakeActiveCount();

      // 4. Enter next blank requirement (Step 1)
      performResetWorkbench();
      showInfo(
        `已完结「${completedTitle}」${
          doneNotes.length > 0 ? `（${doneNotes.join("，")}）` : ""
        }，可开始下一个需求`
      );
    } catch (err) {
      showError(err);
    } finally {
      setBusy("");
    }
  }

  async function handleLoadPoolItem(
    target: RequirementPoolMeta,
    mode: "direct" | "suspend-first" | "overwrite",
    fromIntake = false
  ) {
    setBusy("pool-load");
    setNotice(null);
    try {
      let suspended = "";
      if (mode === "suspend-first" && hasUnsavedWork) {
        const saved = await suspendCurrentStateToPool();
        suspended = `已先挂起「${saved.title}」${saved.archiveNote}。`;
      }

      const res = await fetch(`/api/pool/${encodeURIComponent(target.id)}?activate=1`);
      const json = (await res.json()) as {
        record?: RequirementPoolRecord;
        error?: string;
      };
      if (!res.ok || !json.record) {
        throw new Error(json.error || "读取需求失败");
      }
      const record = json.record;

      recognitionRef.current?.stop();
      setExpandedModule(null);
      screenshotUploadVersion.current += 1;
      resetDingtalkImportState();

      if (record.snapshot) {
        const restored = hydrateWorkflowState(record.snapshot, {
          ...createInitialState(),
          title: record.title,
          poolId: record.id,
        });
        const finalState: WorkflowState = {
          ...restored,
          currentStep: fromIntake ? 1 : restored.currentStep,
          title: restored.title.trim() ? restored.title : record.title,
          poolId: record.id,
        };
        const unlocked = new Set<WorkflowStep>([1, restored.currentStep]);
        for (const s of record.unlockedSteps) unlocked.add(s);
        if (finalState.flowchartMermaid.trim()) unlocked.add(2);
        if (finalState.prototypeHtml.trim() || finalState.selectedScreenshots.length > 0) {
          unlocked.add(3);
        }
        if (finalState.prdMarkdown.trim()) unlocked.add(4);

        const maxFigure = finalState.selectedScreenshots.reduce(
          (max, item) => Math.max(max, item.figure),
          0
        );
        nextScreenshotNumber.current = maxFigure + 1;
        persistPoolSnapshot(finalState);
        lastArchivedPrdRef.current = "";
        if (finalState.historyId && finalState.prdMarkdown.trim()) {
          const syncedTitle = resolveRequirementTitle(
            finalState.title,
            finalState.requirement,
            finalState.prdMarkdown
          );
          lastSyncedHistoryRef.current = `${finalState.historyId}::${syncedTitle}::${finalState.prdMarkdown}`;
        } else {
          lastSyncedHistoryRef.current = "";
        }

        setState(finalState);
        setUnlockedSteps(Array.from(unlocked));
      } else {
        const freshState: WorkflowState = {
          ...createInitialState(),
          title: record.title,
          requirement: record.content || "",
          poolId: record.id,
        };
        nextScreenshotNumber.current = 1;
        persistPoolSnapshot(freshState);
        lastSyncedHistoryRef.current = "";
        lastArchivedPrdRef.current = "";
        setState(freshState);
        setUnlockedSteps([1]);
      }

      setPoolOpen(false);
      setLoadConflict(null);
      void refreshIntakeActiveCount();
      switchWorkspace("workbench");
      showInfo(suspended + (fromIntake
        ? `已载入「${record.title}」到步骤一 · 需求澄清`
        : `已读取需求「${record.title}」`));
    } catch (err) {
      throw err;
    } finally {
      setBusy("");
    }
  }

  // A transfer may finish after the user has edited or switched the current draft.
  const latestWorkspace = useRef({ busy, hasUnsuspendedWork, poolId: state.poolId, handleLoadPoolItem });
  latestWorkspace.current = { busy, hasUnsuspendedWork, poolId: state.poolId, handleLoadPoolItem };

  async function openIntakeRecord(poolId: string) {
    const items = await refreshPoolList();
    let target = items?.find(item => item.id === poolId);
    if (!target) {
      const res = await fetch(`/api/pool/${encodeURIComponent(poolId)}`, { cache: "no-store" });
      const data = await res.json() as { record?: RequirementPoolRecord; error?: string };
      if (!res.ok || !data.record) throw new Error(data.error || "找不到关联的工作台需求");
      target = data.record;
    }
    const latest = latestWorkspace.current;
    if (latest.busy) throw new Error("工作台正在处理当前需求，请在完成后打开");
    if (latest.hasUnsuspendedWork && latest.poolId !== poolId) {
      setLoadConflict(target);
    } else {
      await latest.handleLoadPoolItem(target, "direct", true);
    }
  }

  function cancelConfirmation() {
    setLoadConflict(null);
    setPendingHistoryLoad(null);
    setConfirmResetOpen(false);
  }

  function applyHistoryRecordToWorkbench(record: PrdHistoryRecord, prefixNote = "") {
    recognitionRef.current?.stop();
    setExpandedModule(null);
    screenshotUploadVersion.current += 1;
    resetDingtalkImportState();
    lastPoolSnapshotRef.current = "";
    lastArchivedPrdRef.current = "";

    const baseState: WorkflowState = record.snapshot
      ? hydrateWorkflowState(record.snapshot, {
          ...createInitialState(),
          title: record.title,
          historyId: record.id,
        })
      : {
          ...createInitialState(),
          title: record.title,
          historyId: record.id,
          prdMarkdown: record.prdMarkdown,
        };

    // 从历史记录的 markers 补齐缺失的配图（兼容无 snapshot 的旧记录，或本地草稿曾降级清空媒体的记录）
    let restoredFlowchartImage = baseState.flowchartImageDataUrl;
    const restoredScreenshots = [...baseState.selectedScreenshots];
    const restoredProtoCaptures = [...baseState.prototypeCaptures];
    const existingFigures = new Set(restoredScreenshots.map((s) => s.figure));
    const existingProtoIds = new Set(restoredProtoCaptures.map((c) => c.id));

    for (const marker of record.markers ?? []) {
      const src = marker.src?.trim();
      if (!src) continue;
      if (marker.id === "flowchart" || marker.isFlowchart) {
        if (!restoredFlowchartImage.trim()) {
          restoredFlowchartImage = src;
        }
        continue;
      }
      const refMatch = /^ref-(\d+)$/.exec(marker.id);
      if (refMatch) {
        const figure = Number.parseInt(refMatch[1], 10);
        if (Number.isFinite(figure) && !existingFigures.has(figure)) {
          existingFigures.add(figure);
          restoredScreenshots.push({
            id: `restored-ref-${figure}-${Date.now()}`,
            name: marker.label || `参考截图 ${figure}`,
            source: "upload",
            previewUrl: src,
            figure,
            size: src.length,
          });
        }
        continue;
      }
      if (!existingProtoIds.has(marker.id)) {
        existingProtoIds.add(marker.id);
        restoredProtoCaptures.push({
          id: marker.id,
          title: marker.label.replace(/^原型图\s*\d+[：:]\s*/, "") || marker.label || marker.id,
          note: "",
          dataUrl: src,
        });
      }
    }
    restoredScreenshots.sort((a, b) => a.figure - b.figure);

    const restoredRequirement =
      baseState.requirement.trim() ||
      record.prdMarkdown
        .replace(/\{\{\s*IMAGE\s*:[^}]+\}\}/g, "")
        .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();

    const nextState: WorkflowState = {
      ...baseState,
      requirement: restoredRequirement,
      flowchartImageDataUrl: restoredFlowchartImage,
      selectedScreenshots: restoredScreenshots,
      prototypeCaptures: restoredProtoCaptures,
      poolId: "",
      historyId: record.id,
      title: baseState.title.trim() ? baseState.title : record.title,
      prdMarkdown: record.prdMarkdown,
      currentStep: 4,
      ...(record.intakeTicketId ? { intakeTicketId: record.intakeTicketId } : {}),
    };

    const unlocked = new Set<WorkflowStep>([1, 4]);
    for (const s of record.unlockedSteps ?? []) unlocked.add(s);
    if (nextState.flowchartMermaid.trim()) unlocked.add(2);
    if (nextState.prototypeHtml.trim() || nextState.selectedScreenshots.length > 0) {
      unlocked.add(3);
    }
    const maxFigure = nextState.selectedScreenshots.reduce(
      (max, item) => Math.max(max, item.figure),
      0
    );
    nextScreenshotNumber.current = maxFigure + 1;
    const syncedTitle = resolveRequirementTitle(
      nextState.title,
      nextState.requirement,
      nextState.prdMarkdown
    );
    lastSyncedHistoryRef.current = `${record.id}::${syncedTitle}::${nextState.prdMarkdown}`;
    setPrdSaveStatus("saved");
    setState(nextState);
    setUnlockedSteps(Array.from(unlocked).sort((a, b) => a - b));
    setHistoryOpen(false);
    setPendingHistoryLoad(null);
    switchWorkspace("workbench");
    showInfo(
      `${prefixNote}已载入历史需求「${record.title}」${
        record.snapshot ? "（含完整四步上下文，可继续二期迭代）" : "（可在第 4 步继续审查与修改）"
      }`
    );
  }

  function handleRequestLoadHistory(record: PrdHistoryRecord) {
    if (busy) return;
    if (hasUnsuspendedWork && state.historyId !== record.id) {
      setHistoryOpen(false);
      setPendingHistoryLoad(record);
      return;
    }
    applyHistoryRecordToWorkbench(record);
  }

  async function confirmHistoryLoad(mode: "suspend-first" | "overwrite") {
    if (!pendingHistoryLoad || busy) return;
    if (mode === "overwrite") {
      applyHistoryRecordToWorkbench(pendingHistoryLoad);
      return;
    }
    setBusy("pool-suspend");
    setNotice(null);
    try {
      const saved = await suspendCurrentStateToPool();
      void refreshIntakeActiveCount();
      applyHistoryRecordToWorkbench(
        pendingHistoryLoad,
        `已先挂起「${saved.title}」${saved.archiveNote}。`
      );
    } catch (err) {
      setPendingHistoryLoad(null);
      showError(err);
    } finally {
      setBusy("");
    }
  }

  async function confirmIntakeLoad(mode: "suspend-first" | "overwrite") {
    if (!loadConflict || busy) return;
    try {
      await handleLoadPoolItem(loadConflict, mode, true);
    } catch (err) {
      setLoadConflict(null);
      showError(err);
    }
  }

  function handlePoolCreated(meta: RequirementPoolMeta) {
    setPoolItems((prev) => [meta, ...prev.filter((item) => item.id !== meta.id)]);
  }

  function handlePoolDeleted(deletedId: string) {
    setPoolItems((prev) => prev.filter((item) => item.id !== deletedId));
    setState((prev) => {
      if (prev.poolId !== deletedId) return prev;
      lastPoolSnapshotRef.current = "";
      return { ...prev, poolId: "" };
    });
  }

  function performResetWorkbench() {
    clearWorkbenchDraft();
    void clearServerWorkbenchDraft();
    lastSyncedHistoryRef.current = "";
    lastArchivedPrdRef.current = "";
    lastPoolSnapshotRef.current = "";
    setPrdSaveStatus("idle");
    setState(createInitialState());
    setUnlockedSteps([1]);
    screenshotUploadVersion.current += 1;
    resetDingtalkImportState();
    nextScreenshotNumber.current = 1;
    setExpandedModule(null);
    setConfirmResetOpen(false);
    recognitionRef.current?.stop();
    setNotice(null);
  }

  async function handleSuspendAndReset() {
    if (!hasUnsavedWork || busy) return;
    setBusy("pool-suspend");
    setNotice(null);
    try {
      const saved = await suspendCurrentStateToPool();
      void refreshIntakeActiveCount();
      performResetWorkbench();
      showInfo(`已先挂起「${saved.title}」至需求池${saved.archiveNote}。已新建需求`);
    } catch (err) {
      setConfirmResetOpen(false);
      showError(err);
    } finally {
      setBusy("");
    }
  }

  function handleRequestReset() {
    if (!hasUnsavedWork) {
      performResetWorkbench();
      return;
    }
    if (!hasUnsuspendedWork) {
      performResetWorkbench();
      showInfo("已新建空白需求（原需求保留在需求池中）");
      return;
    }
    setConfirmResetOpen(true);
  }

  function toggleExpand(moduleId: string) {
    setExpandedModule((prev) => (prev === moduleId ? null : moduleId));
  }

  function isStepSkipped(step: WorkflowStep) {
    if (state.currentStep <= step) return false;
    if (step === 2) return !state.flowchartMermaid.trim();
    if (step === 3) {
      return !state.prototypeHtml.trim() && state.selectedScreenshots.length === 0;
    }
    return false;
  }

  const progressPct = (state.currentStep / STEPS.length) * 100;
  const agentLocked = configLoaded && !config.agentReady;

  return (
    <div className="ambra-workbench relative flex min-h-screen flex-col text-[#18181b] antialiased selection:bg-black/12 selection:text-[#18181b]">
      {/* Deeper misty-slate ambient canvas so frosted-glass cards & translucency visibly pop */}
      <div
        aria-hidden="true"
        className="ambra-backdrop pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div className="ambra-arc-1 absolute -top-24 left-[8%] h-[420px] w-[720px] -rotate-12 rounded-full blur-3xl" />
        <div className="ambra-arc-2 absolute top-[28%] right-[6%] h-[460px] w-[520px] rounded-full blur-3xl" />
        <div className="ambra-arc-3 absolute -bottom-28 left-[18%] h-[440px] w-[760px] rotate-6 rounded-full blur-3xl" />
      </div>

      {/* Top 2px subtle progress bar */}
      <div hidden={inIntake} className="fixed top-0 right-0 left-0 z-50 h-0.5 bg-black/[0.06]">
        <div
          className="h-full bg-gradient-to-r from-[#71717a] via-[#27272a] to-[#09090b] shadow-[0_0_10px_rgba(15,23,42,0.2)] transition-all duration-500"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Main Content with unified width and stable top navigation across modes */}
      <main className={`relative z-10 mx-auto flex w-full min-w-0 max-w-[1680px] flex-1 flex-col px-4 pt-6 sm:px-6 ${inIntake ? "pb-4" : "pb-20"}`}>
        <div className={SHOW_INTAKE_DESK ? "mb-5 grid grid-cols-1 items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto]" : "mb-5 flex flex-wrap items-center justify-between gap-3"}>
          {SHOW_INTAKE_DESK && <nav aria-label="工作模式" className="order-1 inline-flex w-fit items-center gap-1 rounded-full border border-white/80 bg-white/45 p-1 shadow-sm backdrop-blur-xl">
            {(["intake", "workbench"] as const).map(mode => {
              const intakeDisabled = mode === "intake" && !config.intakeEnabled;
              return (
              <button type="button" key={mode} aria-pressed={mode === (workspaceMode ?? "workbench")}
                disabled={busy === "pool-load" || intakeDisabled}
                title={intakeDisabled ? "接单台已在系统设置中关闭" : undefined}
                className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-zinc-600 transition hover:bg-white/60 aria-pressed:bg-white aria-pressed:text-zinc-950 aria-pressed:shadow-sm disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent"
                onClick={() => switchWorkspace(mode)}>
                {mode === "intake" ? <>接单台{config.intakeEnabled && <span aria-label={`处理中 ${intakeCount ?? "加载中"}`}
                  className="rounded-full bg-zinc-800 px-1.5 text-[10px] leading-4 text-white">{intakeCount ?? "…"}</span>}</>
                  : <>工作台{hasUnsavedWork && <span aria-label="有进行中的草稿" className="size-1.5 rounded-full bg-amber-500" />}</>}
              </button>
              );
            })}
          </nav>}
          {!inIntake && <div className={SHOW_INTAKE_DESK ? "order-3 min-w-0" : "min-w-0 flex-1"}>
            <LiquidStepper
              steps={STEPS.map((s) => ({
                ...s,
                disabled: !configLoaded || agentLocked || !isStepUnlocked(s.step),
                skipped: isStepSkipped(s.step),
              }))}
              currentStep={state.currentStep}
              onSelect={(step) => {
                if (!configLoaded || agentLocked) return;
                if (isStepUnlocked(step)) {
                  setState((prev) => ({ ...prev, currentStep: step }));
                }
              }}
            />
          </div>}
            {/* Card 1: New, Suspend & Complete */}
            {!inIntake && <div
              aria-label="当前需求操作"
              className={`${SHOW_INTAKE_DESK ? "order-4 " : ""}flex items-center gap-1.5 rounded-[14px] border border-white/80 bg-white/30 p-1.5 backdrop-blur-xl lg:flex-none`}
              style={{
                boxShadow:
                  "inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 8px 24px rgba(15, 23, 42, 0.05)",
              }}
            >
              <button
                type="button"
                onClick={handleRequestReset}
                disabled={!configLoaded || agentLocked || Boolean(busy)}
                className="flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border border-white/90 bg-white/75 px-3 text-xs font-semibold text-[#18181b] shadow-[0_4px_14px_rgba(15,23,42,0.06)] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-45 lg:flex-none"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0 text-[#52525b]" />
                <span>新建</span>
              </button>

              <button
                type="button"
                onClick={() => void handleSuspendCurrent()}
                disabled={!configLoaded || agentLocked || !hasUnsavedWork || Boolean(busy)}
                title={
                  hasUnsavedWork
                    ? config.requirementStorageDir.trim()
                      ? "挂起至需求池，并自动同步备份至本地「已挂起」目录"
                      : "挂起至需求池（可在设置中按需开启本地目录同步）"
                    : "当前暂无可挂起的内容"
                }
                className="flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border border-white/90 bg-white/75 px-3 text-xs font-semibold text-[#18181b] shadow-[0_4px_14px_rgba(15,23,42,0.06)] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-45 lg:flex-none"
              >
                {busy === "pool-suspend" ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#52525b]" />
                ) : (
                  <PauseCircle className="h-3.5 w-3.5 shrink-0 text-[#52525b]" />
                )}
                <span>挂起</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCompleteCurrent()}
                disabled={!configLoaded || agentLocked || !hasUnsavedWork || Boolean(busy)}
                title={
                  !hasUnsavedWork
                    ? "当前暂无可完结的需求"
                    : state.prdMarkdown.trim()
                      ? config.requirementStorageDir.trim()
                        ? "完结当前需求，保存全流程历史并同步至本地「已完结」"
                        : "完结当前需求并保存全流程历史（随时可载入二期迭代）"
                      : "完结当前需求，进入下一个需求"
                }
                className="flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border border-emerald-200/90 bg-emerald-50/85 px-3 text-xs font-semibold text-emerald-800 shadow-[0_4px_14px_rgba(15,23,42,0.06)] transition hover:bg-emerald-100/80 disabled:cursor-not-allowed disabled:border-white/90 disabled:bg-white/75 disabled:text-[#18181b] disabled:opacity-45 lg:flex-none"
              >
                {busy === "complete" ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>完结</span>
              </button>
            </div>}

            {/* Card 2: History & Requirement Pool (Workbench shows all 4; Intake shows Home only) */}
            <div
              aria-label={inIntake ? "返回主页" : "记录与需求池"}
              className={`${SHOW_INTAKE_DESK ? "order-2 sm:justify-self-end " : ""}flex w-fit items-center gap-1.5 rounded-[14px] border border-white/80 bg-white/30 p-1.5 backdrop-blur-xl`}
              style={{
                boxShadow:
                  "inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 8px 24px rgba(15, 23, 42, 0.05)",
              }}
            >
              {!inIntake && (
                <>
              <button
                type="button"
                onClick={handleOpenHistory}
                aria-label={
                  unreadHistoryCount > 0
                    ? `历史需求文档（${unreadHistoryCount} 条新记录）`
                    : "历史需求文档"
                }
                title="历史需求文档"
                className="relative flex h-10 w-10 items-center justify-center rounded-[9px] border border-white/90 bg-white/75 text-[#18181b] shadow-[0_4px_14px_rgba(15,23,42,0.06)] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
              >
                <History className="h-4 w-4 text-[#52525b]" />
                {unreadHistoryCount > 0 && (
                  <span className="pointer-events-none absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-none text-white shadow-[0_2px_6px_rgba(239,68,68,0.45)] ring-2 ring-white">
                    {unreadHistoryCount > 99 ? "99+" : unreadHistoryCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setPoolOpen(true)}
                aria-label={
                  poolItems.length > 0 ? `需求池（${poolItems.length} 条）` : "需求池"
                }
                title="需求池"
                className="relative flex h-10 w-10 items-center justify-center rounded-[9px] border border-white/90 bg-white/75 text-[#18181b] shadow-[0_4px_14px_rgba(15,23,42,0.06)] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Inbox className="h-4 w-4 text-[#52525b]" />
                {poolItems.length > 0 && (
                  <span className="pointer-events-none absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#18181b] px-1 text-[10px] font-semibold leading-none text-white shadow-sm ring-2 ring-white">
                    {poolItems.length > 99 ? "99+" : poolItems.length}
                  </span>
                )}
              </button>
                </>
              )}
              <button
                type="button"
                onClick={() => openSettings(inIntake ? "helpdesk" : "agents")}
                aria-label="设置"
                title="设置"
                className="relative flex h-10 w-10 items-center justify-center rounded-[9px] border border-white/90 bg-white/75 text-[#18181b] shadow-[0_4px_14px_rgba(15,23,42,0.06)] transition hover:bg-white"
              >
                <Settings className="h-4 w-4 text-[#52525b]" />
              </button>
              <Link
                href="/"
                aria-label="返回主页"
                title="返回主页"
                className="relative flex h-10 w-10 items-center justify-center rounded-[9px] border border-white/90 bg-white/75 text-[#18181b] shadow-[0_4px_14px_rgba(15,23,42,0.06)] transition hover:bg-white"
              >
                <Home className="h-4 w-4 text-[#52525b]" />
              </Link>
            </div>
        </div>

        {streamProgress &&
          !(
            state.currentStep === 4 &&
            (busy === "prd" || busy === "prd-gate-review")
          ) && (
          <div
            className="mb-5 flex flex-col gap-1.5 rounded-[14px] border border-[#007aff]/25 bg-white/85 px-4 py-3 text-sm text-[#18181b] backdrop-blur-xl"
            style={{ boxShadow: "0 8px 24px rgba(15, 23, 42, 0.06)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-medium">
                <Loader2 className="h-4 w-4 animate-spin text-[#007aff]" />
                <span>{streamProgress.stage}…</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs tabular-nums text-[#71717a]">
                  已耗时 {Math.max(0, Math.floor(streamProgress.elapsedMs / 1000))}s
                  {streamProgress.outputChars > 0 ? ` · 已接收 ${streamProgress.outputChars} 字` : ""}
                </span>
                <button
                  type="button"
                  onClick={cancelActiveStream}
                  className="rounded-lg border border-black/[0.1] bg-white px-2.5 py-1 text-xs font-medium text-[#52525b] transition hover:bg-[#f4f4f5] hover:text-[#18181b]"
                >
                  取消
                </button>
              </div>
            </div>
          </div>
        )}

        {configLoaded && !inIntake && showRequirementStorageGuide && !config.requirementStorageDir.trim() && (
          <section
            aria-labelledby="requirement-storage-guide-title"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
          >
            <div>
              <h2 id="requirement-storage-guide-title" className="font-semibold">设置需求本地存放目录</h2>
              <p className="mt-1">设置后即可挂起和完结需求，并将历史记录同步到本地。</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowRequirementStorageGuide(false)}
                className="mac-btn-secondary px-3 py-2"
              >
                稍后设置
              </button>
              <button
                type="button"
                onClick={() => openSettings("local-kb", "请选择用于保存挂起需求和已完结 PRD 的目录。")}
                className="mac-btn-primary px-3 py-2"
              >
                前往设置
              </button>
            </div>
          </section>
        )}

        {notice && (
          <div
            className={`mb-5 flex flex-wrap items-center justify-between gap-2 rounded-[14px] border px-4 py-3 text-sm backdrop-blur-xl ${
              notice.type === "error"
                ? "border-red-300/80 bg-red-50/85 text-red-800"
                : notice.text.includes("⚠️")
                  ? "border-amber-300/80 bg-amber-50/85 text-amber-900"
                  : "border-white/85 bg-white/75 text-[#18181b]"
            }`}
            style={{ boxShadow: "0 8px 24px rgba(15, 23, 42, 0.06)" }}
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">{notice.text}</span>
            {notice.type === "error" ? (
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="mac-btn-subtle px-3 py-1"
              >
                关闭
              </button>
            ) : (
              <span className="shrink-0 text-xs text-[#71717a]">{noticeSeconds}s 后消失</span>
            )}
          </div>
        )}

        {SHOW_INTAKE_DESK && workspaceMode !== null && config.intakeEnabled && <div hidden={!inIntake}>
          <IntakeDesk active={inIntake} helpdeskConfigured={config.helpdeskConfigured}
            onActiveCountChange={setIntakeCount} onOpenSettings={openSettings}
            onOpenInWorkbench={openIntakeRecord} onPoolMutated={async () => { await refreshPoolList(); }} />
        </div>}
        <div className={inIntake ? "hidden" : "flex min-w-0 flex-1 flex-col"}>
            {!configLoaded ? (
              <div className="flex flex-1 items-center justify-center py-24 text-sm text-[#71717a]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                <span>正在检查本地代理配置...</span>
              </div>
            ) : agentLocked ? (
              <div className="flex flex-1 items-center justify-center py-12 sm:py-20">
                <div
                  className="w-full max-w-lg rounded-[24px] border border-white/85 bg-white/70 p-8 text-center backdrop-blur-2xl"
                  style={{
                    boxShadow:
                      "inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 20px 50px rgba(15, 23, 42, 0.08)",
                  }}
                >
                  <div className="mx-auto mb-5 flex items-center justify-center gap-2.5">
                    <AgentLogo agentId="codex" className="h-10 w-10" />
                    <AgentLogo agentId="qoderclicn" className="h-10 w-10" />
                    <AgentLogo agentId="antigravity" className="h-10 w-10" />
                    <AgentLogo agentId="codebuddy" className="h-10 w-10" />
                  </div>
                  <h2 className="text-xl font-semibold tracking-tight text-[#18181b]">
                    请先配置本地 AI 代理 CLI
                  </h2>
                  <p className="mx-auto mt-2.5 max-w-md text-sm leading-relaxed text-[#52525b]">
                    当前尚未绑定可用的代理 CLI，其他工作台功能暂不可用。打开设置并选择任意已安装的代理（未安装可按指引安装后选用）即可开始使用。
                  </p>
                  <div className="mt-6 flex justify-center">
                    <button
                      type="button"
                      onClick={() => openSettings("agents")}
                      className="mac-btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm"
                    >
                      <Settings className="h-4 w-4" />
                      <span>前往设置配置代理</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
            {/* STEP 1 */}
            {state.currentStep === 1 && (
              <Step1Requirement
                title={state.title}
                onTitleChange={(title) => setState((prev) => ({ ...prev, title }))}
                requirement={state.requirement}
                onRequirementChange={(requirement) =>
                  setState((prev) => ({ ...prev, requirement }))
                }
                requirementFiles={state.requirementFiles ?? []}
                onRequirementFilesChange={(requirementFiles) =>
                  setState((prev) => ({ ...prev, requirementFiles }))
                }
                renderPromptActions={renderPromptActions}
                mcpServers={config.mcpServers}
                enabledMcpIds={enabledMcpIds}
                codeMatch={codeMatch}
                onToggleMcp={handleToggleMcp}
                onOpenMcpSettings={() => openSettings("mcp")}
                onAnalyzeCode={() => void handleAnalyzeCode()}
                knowledgeBases={config.knowledgeBases ?? []}
                enabledKnowledgeBaseIds={enabledKnowledgeBaseIds}
                onToggleKnowledgeBase={handleToggleKnowledgeBase}
                enableLocalKnowledge={enableLocalKnowledge}
                localKnowledgeDir={config.localKnowledgeDir}
                localKnowledgeMatch={localKnowledgeMatch}
                needsLocalKnowledgeDir={needsLocalKnowledgeDir}
                onToggleLocalKnowledge={handleToggleLocalKnowledge}
                onOpenLocalKbSettings={() => openSettings("local-kb")}
                onSearchLocalKnowledge={() => void handleSearchLocalKnowledge()}
                onRemoveLocalKnowledgeMatch={handleRemoveLocalKnowledgeMatch}
                clarification={clarification}
                clarificationStale={clarificationStale}
                onClarify={() => void handleClarifyRequirement()}
                onResetClarification={() =>
                  setState((prev) => ({ ...prev, clarification: null }))
                }
                onUpdateAnswer={handleUpdateClarificationAnswer}
                onGenerateFlowchart={() => void handleGenerateFlowchart(false)}
                onJumpToPrototype={enterStep3}
                onJumpToPrd={enterStep4AndMaybeGenerate}
                busy={busy}
                listening={listening}
                readOnly={step1Locked}
              />
            )}

            {/* STEP 2 */}
            {state.currentStep === 2 && (
              <div className="space-y-5">
                {step2Locked && (
                  <div
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-black/[0.08] bg-white/80 px-4 py-2.5 text-xs text-[#52525b] shadow-2xs"
                  >
                    <span className="font-medium text-[#18181b]">
                      当前步骤已完成，处于只读回顾模式（可查看与放大流程图，功能按钮已锁定）
                    </span>
                  </div>
                )}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {expandedModule !== "step2-viewer" && (!step2Locked || state.flowchartHistory.length > 0) && (
                  <div className={`space-y-5 ${step2Locked ? "lg:col-span-4" : "lg:col-span-5"}`}>
                    {step2Locked ? (
                      <div
                        onPointerMove={handleCardLightMove}
                        className="mac-card ambra-light-card p-5 sm:p-6"
                      >
                        <div className="text-sm font-semibold text-[#18181b]">
                          流程图调整记录（{state.flowchartHistory.length} 次）
                        </div>
                        <div className="mt-3 max-h-[520px] space-y-2 overflow-y-auto pr-0.5 text-xs">
                          {[...state.flowchartHistory].reverse().map((item) => (
                            <div
                              key={item.round}
                              className="rounded-xl border border-black/[0.06] bg-white/80 px-3.5 py-2.5"
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px] text-[#71717a]">
                                <span className="font-semibold text-[#52525b]">
                                  第 {item.round} 次
                                </span>
                                <span className="tabular-nums">{item.time}</span>
                              </div>
                              <p className="mt-1 whitespace-pre-wrap leading-relaxed text-[#18181b]">
                                {item.note}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <>
                    <div
                      onPointerMove={handleCardLightMove}
                      className="mac-card ambra-light-card p-5 sm:p-6"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="flowchart-feedback"
                          className="text-sm font-semibold text-[#18181b]"
                        >
                          {state.flowchartMermaid ? "调整业务流程图" : "生成业务流程图"}
                        </label>
                      </div>

                      {state.flowchartMermaid ? (
                        <div>
                          <div className="mac-input-shell relative mt-3">
                            <textarea
                              id="flowchart-feedback"
                              rows={4}
                              value={state.flowchartFeedback}
                              readOnly={step2Locked}
                              onChange={(event) => {
                                if (step2Locked) return;
                                const flowchartFeedback = event.target.value;
                                setState((prev) => ({ ...prev, flowchartFeedback }));
                              }}
                              placeholder="输入修改意见，例如：增加审批驳回分支"
                              className="block w-full resize-y rounded-2xl bg-transparent p-4 pb-12 text-[15px] leading-relaxed text-[#18181b] placeholder:text-[#71717a] focus:outline-none"
                            />
                            {!step2Locked && (
                              <div className="absolute right-3 bottom-3 z-10">
                                {renderPromptActions("flowchartFeedback")}
                              </div>
                            )}
                          </div>

                          {state.flowchartHistory.length > 0 && (
                            <div className="ambra-dark-card mt-4 space-y-2 p-4">
                              <div className="text-xs font-semibold text-white">
                                调整记录 ({state.flowchartHistory.length} 次)
                              </div>
                              <div className="max-h-32 space-y-1.5 overflow-y-auto text-xs">
                                {state.flowchartHistory.map((item) => (
                                  <div
                                    key={item.round}
                                    className="flex items-start justify-between gap-2 text-zinc-200"
                                  >
                                    <span>
                                      <span className="font-mono text-zinc-400">
                                        第{item.round}次：
                                      </span>
                                      {item.note}
                                    </span>
                                    <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                                      {item.time}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="mt-3 text-xs leading-relaxed text-[#52525b]">
                          当前尚未生成流程图。点击下方按钮将结合你的需求与澄清问答自动绘制；如果不需要流程图，也可以直接进入原型或 PRD 步骤。
                        </p>
                      )}

                      <div className="mt-4 flex justify-end border-t border-black/[0.08] pt-4">
                        <button
                          type="button"
                          onClick={() =>
                            void handleGenerateFlowchart(
                              Boolean(state.flowchartMermaid && state.flowchartFeedback.trim())
                            )
                          }
                          disabled={Boolean(
                            busy || listening || step2Locked || !state.requirement.trim()
                          )}
                          className="mac-btn-primary px-5 py-2.5"
                        >
                          {busy === "flowchart" ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          {busy === "flowchart"
                            ? "正在生成流程图"
                            : state.flowchartMermaid
                              ? "更新流程图"
                              : "生成流程图"}
                        </button>
                      </div>
                    </div>

                    {/* Standalone Next Step Selection Card — unified with Step 1 */}
                    <div
                      onPointerMove={handleCardLightMove}
                      className="mac-card ambra-light-card p-5 sm:p-6"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-sm font-semibold text-[#18181b]">选择下一步</h2>
                        <span className="text-xs text-[#52525b]">确认流程图后继续</span>
                      </div>

                      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={enterStep3}
                          disabled={Boolean(busy || listening || step2Locked)}
                          className="group flex flex-col justify-between gap-3 rounded-[10px] border border-white/85 bg-white/55 p-4 text-left shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition hover:-translate-y-0.5 hover:border-black/20 hover:bg-white/85 hover:shadow-[0_8px_22px_rgba(15,23,42,0.08)] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-y-0 disabled:hover:border-white/85 disabled:hover:bg-white/55 disabled:hover:shadow-none"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[#18181b] text-white">
                              <Layout className="h-4 w-4" />
                            </span>
                            <ArrowRight className="h-4 w-4 text-[#71717a] transition group-hover:translate-x-0.5 group-hover:text-[#18181b]" />
                          </div>
                          <div>
                            <div className="text-[13.5px] font-semibold text-[#18181b]">
                              生成交互原型
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-[#52525b]">
                              基于当前流程图继续生成可点击的交互原型
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={enterStep4AndMaybeGenerate}
                          disabled={Boolean(busy || listening || step2Locked)}
                          className="group flex flex-col justify-between gap-3 rounded-[10px] border border-white/85 bg-white/55 p-4 text-left shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition hover:-translate-y-0.5 hover:border-black/20 hover:bg-white/85 hover:shadow-[0_8px_22px_rgba(15,23,42,0.08)] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-y-0 disabled:hover:border-white/85 disabled:hover:bg-white/55 disabled:hover:shadow-none"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[#18181b] text-white">
                              <FileText className="h-4 w-4" />
                            </span>
                            <ArrowRight className="h-4 w-4 text-[#71717a] transition group-hover:translate-x-0.5 group-hover:text-[#18181b]" />
                          </div>
                          <div>
                            <div className="text-[13.5px] font-semibold text-[#18181b]">
                              直接生成 PRD
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-[#52525b]">
                              跳过交互原型，直接带入流程图输出规范 PRD
                            </p>
                          </div>
                        </button>
                      </div>
                    </div>
                      </>
                    )}
                  </div>
                )}

                <div
                  className={`flex min-w-0 flex-col ${
                    expandedModule === "step2-viewer"
                      ? "ambra-expand-enter min-h-[75vh] lg:col-span-12"
                      : step2Locked
                        ? state.flowchartHistory.length > 0
                          ? "min-h-[560px] lg:col-span-8"
                          : "min-h-[640px] lg:col-span-12"
                        : "min-h-[560px] lg:col-span-7"
                  }`}
                >
                  <div className="flex-1">
                    <MermaidViewer
                      code={state.flowchartMermaid}
                      imageDataUrl={state.flowchartImageDataUrl}
                      htmlUrl={state.flowchartHtmlUrl}
                      interactive
                      headerAction={
                        <ExpandToggleButton
                          expanded={expandedModule === "step2-viewer"}
                          onToggle={() => toggleExpand("step2-viewer")}
                          label="流程图实时预览"
                        />
                      }
                    />
                  </div>
                </div>
              </div>
              </div>
            )}

            {/* STEP 3 */}
            {state.currentStep === 3 && (
              <Step3Prototype
                requirement={state.requirement}
                flowchartMermaid={state.flowchartMermaid}
                selectedScreenshots={state.selectedScreenshots}
                prototypeHtml={state.prototypeHtml}
                prototypePreviewUrl={state.prototypePreviewUrl}
                prototypeCaptures={state.prototypeCaptures}
                prototypeDescription={state.prototypeDescription}
                prototypeEditPrompt={state.prototypeEditPrompt}
                prototypeHistory={state.prototypeHistory ?? []}
                busy={busy}
                readOnly={step3Locked}
                expandedModule={expandedModule}
                onToggleExpand={toggleExpand}
                onAddScreenshots={(files, pasted) => void addScreenshots(files, pasted)}
                onRemoveScreenshot={(id) =>
                  setState((prev) => ({
                    ...prev,
                    selectedScreenshots: prev.selectedScreenshots.filter((img) => img.id !== id),
                  }))
                }
                onDescriptionChange={(prototypeDescription) =>
                  setState((prev) => ({ ...prev, prototypeDescription }))
                }
                onEditPromptChange={(prototypeEditPrompt) =>
                  setState((prev) => ({ ...prev, prototypeEditPrompt }))
                }
                onGeneratePrototype={() => void handleGeneratePrototype()}
                onClearPrototype={handleClearPrototype}
                onRecapturePrototype={() => void handleRecapturePrototype()}
                onUpdateCapture={handleUpdateCapture}
                onRemoveCapture={(id) =>
                  setState((prev) => ({
                    ...prev,
                    prototypeCaptures: prev.prototypeCaptures.filter((c) => c.id !== id),
                  }))
                }
                onNextToPrd={enterStep4AndMaybeGenerate}
              />
            )}

            {/* STEP 4 */}
            {state.currentStep === 4 && (
              <Step4Prd
                prdMarkdown={state.prdMarkdown}
                availableMarkers={availableMarkers}
                contextSummary={contextSummary}
                busy={busy}
                prdElapsedMs={busy === "prd" ? streamProgress?.elapsedMs : undefined}
                prdOutputChars={busy === "prd" ? streamProgress?.outputChars : undefined}
                reviewElapsedMs={
                  busy === "prd-review" ? streamProgress?.elapsedMs : undefined
                }
                reviewOutputChars={
                  busy === "prd-review" ? streamProgress?.outputChars : undefined
                }
                gateElapsedMs={
                  busy === "prd-gate-review" ? streamProgress?.elapsedMs : undefined
                }
                gateOutputChars={
                  busy === "prd-gate-review" ? streamProgress?.outputChars : undefined
                }
                onCancelGenerate={cancelActiveStream}
                copiedPrd={copiedPrd}
                expandedModule={expandedModule}
                onToggleExpand={toggleExpand}
                onGeneratePrd={() => void handleGeneratePrd()}
                onPrdChange={(prdMarkdown) => {
                  setPrdSaveStatus("dirty");
                  setState((prev) => ({ ...prev, prdMarkdown }));
                }}
                onCopyPrd={() => void copyPrd()}
                onDownloadMd={downloadPrd}
                onDownloadWord={() => void downloadPrdWord()}
                dingtalkMcpConfigured={Boolean(config.dingtalkMcp?.configured)}
                importingDingtalk={importingDingtalk}
                dingtalkImportResult={dingtalkImportResult}
                onImportDingtalk={() => void handleImportDingtalk()}
                onDismissDingtalkResult={() => setDingtalkImportResult(null)}
                archiveOnComplete={
                  Boolean(config.prdArchiveDir.trim()) &&
                  (state.archivePrdOnComplete ?? true)
                }
                onToggleArchiveOnComplete={handleToggleArchiveOnComplete}
                prdArchiveDir={config.prdArchiveDir}
                onOpenMarkerPreview={(marker) => void handleOpenMarkerPreview(marker)}
                onUploadPrdImages={handleUploadPrdImages}
                prdSaveStatus={prdSaveStatus}
                onSavePrdNow={handleSavePrdNow}
                prdGateRounds={state.prdGateRounds ?? []}
                onGateReviewPrd={() => void handleGateReviewPrd()}
                onToggleGateIssueResolved={handleToggleGateIssueResolved}
                applyingGateIssueId={applyingGateIssueId}
                generatingOptionsIssueId={generatingGateOptionsIssueId}
                undoableGateIssueIds={new Set(Object.keys(gateFixUndoMap))}
                onGenerateGateFixOptions={(roundNumber, issue) =>
                  void handleGenerateGateFixOptions(roundNumber, issue)
                }
                onApplyGateFix={(roundNumber, issue, option) =>
                  void handleApplyGateFix(roundNumber, issue, option)
                }
                onApplyCustomGateFix={(roundNumber, issue, instruction) =>
                  void handleApplyCustomGateFix(roundNumber, issue, instruction)
                }
                onUndoGateFix={handleUndoGateFix}
              />
            )}
              </>
            )}
        </div>
      </main>

      {/* Independent Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        requirementStoragePrompt={requirementStoragePrompt}
        returnLabel={inIntake ? "返回接单台" : "返回工作台"}
        config={config}
        onClose={() => setSettingsOpen(false)}
        onAgentChange={(selectedAgentId, agentReady) => {
          setConfig((prev) => ({ ...prev, selectedAgentId, agentReady }));
        }}
        onSaveMcpServer={handleSaveMcpServer}
        onVerifyMcpServer={handleVerifyMcpServer}
        onDeleteMcpServer={handleDeleteMcpServer}
        onKnowledgeBasesChange={(knowledgeBases) => {
          setConfig((prev) => ({ ...prev, knowledgeBases }));
          setState((prev) => ({ ...prev, localKnowledgeMatchResult: null }));
        }}
        onConfigUpdated={(nextConfig) => setConfig(nextConfig)}
        onSaveConfig={handleSaveConfig}
      />

      <WhatsNewModal
        configLoaded={configLoaded}
        lastSeenAppVersion={config.lastSeenAppVersion}
        onMarkVersionSeen={async (version) => {
          const res = await fetch("/api/config", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lastSeenAppVersion: version }),
          });
          if (res.ok) {
            const updated = (await res.json()) as PublicWorkbenchConfig;
            setConfig((prev) => ({ ...prev, lastSeenAppVersion: updated.lastSeenAppVersion }));
          }
        }}
      />

      <AppUpdatePromptModal />

      {/* PRD History Modal */}
      <PrdHistoryModal
        open={historyOpen}
        items={historyItems}
        loadingList={loadingHistory}
        blockEscape={Boolean(previewImage)}
        busy={Boolean(busy)}
        onClose={() => setHistoryOpen(false)}
        onRefresh={() => void refreshHistoryList()}
        onUpdated={handleHistoryUpdated}
        onDeleted={handleHistoryDeleted}
        onLoadToWorkbench={handleRequestLoadHistory}
        onPreviewImage={(img) => setPreviewImage(img)}
      />

      {/* Requirement Pool Modal */}
      <RequirementPoolModal
        open={poolOpen && !settingsOpen}
        items={poolItems}
        loadingList={loadingPool}
        activePoolId={state.poolId}
        hasUnsuspendedWork={hasUnsuspendedWork}
        currentWorkLabel={currentWorkLabel}
        busy={Boolean(busy)}
        onClose={() => setPoolOpen(false)}
        onRefresh={() => void refreshPoolList()}
        onCreated={handlePoolCreated}
        onDeleted={handlePoolDeleted}
        onLoadItem={handleLoadPoolItem}
      />

      {/* Image Preview Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/25 p-4 backdrop-blur-md"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="mac-modal flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-black/[0.08] px-5 py-3.5">
              <span className="truncate text-sm font-semibold text-[#18181b]">
                {previewImage.title}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void copyToClipboard(
                      previewImage.token,
                      `已复制图片占位标记 ${previewImage.token}`
                    );
                  }}
                  className="mac-btn-subtle px-3 py-1.5"
                >
                  <Copy className="h-3.5 w-3.5" />
                  复制标记
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewImage(null)}
                  className="mac-btn-icon p-1.5"
                  aria-label="关闭预览"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-white p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewImage.src}
                alt={previewImage.title}
                className="mx-auto max-h-[75vh] w-auto max-w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Reset Confirmation Modal */}
      {!settingsOpen && (confirmResetOpen || loadConflict || pendingHistoryLoad) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-md"
          onClick={() => {
            if (!busy) cancelConfirmation();
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="reset-confirm-title"
            className="mac-modal w-full max-w-md p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="reset-confirm-title" className="text-base font-semibold text-[#18181b]">
              当前需求尚未挂起
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#52525b]">
              工作台正在推进「{currentWorkLabel}」。{loadConflict
                ? `打开「${loadConflict.title}」将覆盖当前进度。你可以先把当前需求挂起至需求池。`
                : pendingHistoryLoad
                  ? `载入历史需求「${pendingHistoryLoad.title}」将覆盖当前进度。你可以先把当前需求挂起至需求池。`
                  : "新建需求前，你可以先将其挂起至需求池，或直接覆盖清空当前进度。"}
            </p>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={cancelConfirmation}
                disabled={Boolean(busy)}
                className="mac-btn-secondary px-3.5 py-2 text-xs"
              >
                取消
              </button>
              <button
                type="button"
                onClick={
                  loadConflict
                    ? () => void confirmIntakeLoad("overwrite")
                    : pendingHistoryLoad
                      ? () => void confirmHistoryLoad("overwrite")
                      : performResetWorkbench
                }
                disabled={Boolean(busy)}
                className="inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-45"
              >
                {loadConflict || pendingHistoryLoad ? "直接覆盖" : "直接覆盖新建"}
              </button>
              <button
                type="button"
                onClick={() =>
                  loadConflict
                    ? void confirmIntakeLoad("suspend-first")
                    : pendingHistoryLoad
                      ? void confirmHistoryLoad("suspend-first")
                      : void handleSuspendAndReset()
                }
                disabled={Boolean(busy)}
                className="mac-btn-primary px-3.5 py-2 text-xs"
              >
                {busy === "pool-suspend" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PauseCircle className="h-3.5 w-3.5" />
                )}
                {loadConflict || pendingHistoryLoad ? "先挂起当前需求并打开" : "先挂起并新建"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
