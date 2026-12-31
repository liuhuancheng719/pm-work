"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  FileText,
  FolderOpen,
  GitBranch,
  Layout,
  Loader2,
  Maximize2,
  Minimize2,
  Paperclip,
  Plug,
  RotateCcw,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { handleCardLightMove } from "@/components/ExpandDock";
import type {
  ClarificationAnswer,
  CodeMatchItem,
  KnowledgeBaseItem,
  PromptField,
  PublicMcpServerConfig,
  RequirementAttachment,
  WorkflowState,
} from "@/types/workbench";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileBadge(ext: string): { label: string; className: string } {
  const lower = ext.toLowerCase();
  if (lower === "pdf") {
    return { label: "PDF", className: "bg-red-50 text-red-600 border-red-200/70" };
  }
  if (lower === "docx") {
    return { label: "DOCX", className: "bg-blue-50 text-blue-600 border-blue-200/70" };
  }
  if (lower === "md" || lower === "markdown") {
    return { label: "MD", className: "bg-violet-50 text-violet-600 border-violet-200/70" };
  }
  return { label: "TXT", className: "bg-zinc-100 text-zinc-700 border-zinc-200/80" };
}

export interface Step1RequirementProps {
  title: string;
  onTitleChange: (value: string) => void;
  requirement: string;
  onRequirementChange: (value: string) => void;
  requirementFiles?: RequirementAttachment[];
  onRequirementFilesChange?: (files: RequirementAttachment[]) => void;
  renderPromptActions: (field: PromptField) => React.ReactNode;
  mcpServers: PublicMcpServerConfig[];
  enabledMcpIds: string[];
  codeMatch: { requirement: string; codeDir: string; matches: CodeMatchItem[] } | null;
  onToggleMcp: (id: string, enabled: boolean) => void;
  onOpenMcpSettings: () => void;
  onAnalyzeCode: () => void;
  knowledgeBases: KnowledgeBaseItem[];
  enabledKnowledgeBaseIds: string[];
  onToggleKnowledgeBase: (id: string, enabled: boolean) => void;
  enableLocalKnowledge: boolean;
  localKnowledgeDir: string;
  localKnowledgeMatch: { requirement: string; dir: string; matches: CodeMatchItem[] } | null;
  needsLocalKnowledgeDir: boolean;
  onToggleLocalKnowledge: (enabled: boolean) => void;
  onOpenLocalKbSettings: () => void;
  onSearchLocalKnowledge: () => void;
  onRemoveLocalKnowledgeMatch?: (filePath: string) => void;
  clarification: WorkflowState["clarification"];
  clarificationStale: boolean;
  onClarify: () => void;
  onResetClarification: () => void;
  onUpdateAnswer: (
    roundIndex: number,
    questionIndex: number,
    patch: Partial<Pick<ClarificationAnswer, "answer" | "skipped">>
  ) => void;
  onGenerateFlowchart: () => void;
  onJumpToPrototype: () => void;
  onJumpToPrd: () => void;
  busy: string;
  listening: PromptField | null;
  readOnly?: boolean;
}

const MAX_UPLOAD_FILES = 10;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export function Step1Requirement({
  title,
  onTitleChange,
  requirement,
  onRequirementChange,
  requirementFiles,
  onRequirementFilesChange,
  renderPromptActions,
  mcpServers,
  enabledMcpIds,
  codeMatch,
  onToggleMcp,
  onOpenMcpSettings,
  onAnalyzeCode,
  knowledgeBases,
  enabledKnowledgeBaseIds,
  onToggleKnowledgeBase,
  enableLocalKnowledge,
  localKnowledgeDir,
  localKnowledgeMatch,
  needsLocalKnowledgeDir,
  onToggleLocalKnowledge,
  onOpenLocalKbSettings,
  onSearchLocalKnowledge,
  onRemoveLocalKnowledgeMatch,
  clarification,
  clarificationStale,
  onClarify,
  onResetClarification,
  onUpdateAnswer,
  onGenerateFlowchart,
  onJumpToPrototype,
  onJumpToPrd,
  busy,
  listening,
  readOnly = false,
}: Step1RequirementProps) {
  const expandedTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const uploadNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [contextExpanded, setContextExpanded] = useState(true);
  const [prevRoundsExpanded, setPrevRoundsExpanded] = useState(false);
  const [customOpenKeys, setCustomOpenKeys] = useState<Record<string, boolean>>({});
  const [editorExpanded, setEditorExpanded] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [localFiles, setLocalFiles] = useState<RequirementAttachment[]>([]);
  const [previewFile, setPreviewFile] = useState<RequirementAttachment | null>(null);
  const [previewKbMatch, setPreviewKbMatch] = useState<CodeMatchItem | null>(null);
  const [uploadNotice, setUploadNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const uploadedFiles = requirementFiles ?? localFiles;
  const updateUploadedFiles = (
    updater: (prev: RequirementAttachment[]) => RequirementAttachment[]
  ) => {
    const next = updater(uploadedFiles);
    if (onRequirementFilesChange) {
      onRequirementFilesChange(next);
    } else {
      setLocalFiles(next);
    }
  };
  const rounds = clarification?.rounds ?? [];
  const roundCount = rounds.length;
  const totalQuestions = rounds.reduce((sum, round) => sum + round.length, 0);
  const answeredQuestions = rounds.reduce(
    (sum, round) => sum + round.filter((q) => q.answer.trim() && !q.skipped).length,
    0
  );
  const hasRequirement = Boolean(requirement.trim() || uploadedFiles.length > 0);
  const clarificationReady = Boolean(clarification?.complete && !clarificationStale);
  const actionLocked = Boolean(busy || readOnly);
  const skipDisabled = Boolean(actionLocked || listening || !hasRequirement);
  const primaryDisabled = Boolean(
    actionLocked || listening || !hasRequirement
  );
  const localKbSearchDisabled = Boolean(
    actionLocked || listening || enabledKnowledgeBaseIds.length === 0 || !hasRequirement
  );

  useEffect(() => {
    setPrevRoundsExpanded(false);
    setCustomOpenKeys({});
  }, [roundCount]);

  useEffect(() => {
    if (clarificationReady) {
      setHistoryExpanded(false);
    }
  }, [clarificationReady]);

  useEffect(() => {
    if (!editorExpanded) return;
    expandedTextareaRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setEditorExpanded(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editorExpanded]);

  useEffect(() => {
    return () => {
      if (uploadNoticeTimerRef.current) {
        clearTimeout(uploadNoticeTimerRef.current);
      }
    };
  }, []);

  function flashUploadNotice(kind: "ok" | "error", text: string) {
    setUploadNotice({ kind, text });
    if (uploadNoticeTimerRef.current) {
      clearTimeout(uploadNoticeTimerRef.current);
    }
    uploadNoticeTimerRef.current = setTimeout(() => {
      setUploadNotice(null);
    }, 4000);
  }

  async function processRequirementFiles(selectedFiles: File[]) {
    if (selectedFiles.length === 0 || actionLocked || uploadingFile) return;

    const remaining = MAX_UPLOAD_FILES - uploadedFiles.length;
    if (remaining <= 0) {
      flashUploadNotice("error", `最多支持上传 ${MAX_UPLOAD_FILES} 个文件`);
      return;
    }

    const filesToProcess = selectedFiles.slice(0, remaining);
    const exceededLimit = selectedFiles.length > remaining;

    setUploadingFile(true);
    const addedEntries: RequirementAttachment[] = [];
    const errors: string[] = [];

    try {
      for (const file of filesToProcess) {
        const lower = file.name.toLowerCase();
        const dot = file.name.lastIndexOf(".");
        const ext = dot >= 0 ? file.name.slice(dot + 1).toLowerCase() : "";
        const isDocx = lower.endsWith(".docx");
        const isPdf = lower.endsWith(".pdf");
        const isText =
          lower.endsWith(".md") || lower.endsWith(".markdown") || lower.endsWith(".txt");

        if (!isDocx && !isPdf && !isText) {
          errors.push(`${file.name}（格式不支持）`);
          continue;
        }
        if (file.size > MAX_UPLOAD_BYTES) {
          errors.push(`${file.name}（超过 10 MB）`);
          continue;
        }

        try {
          let extracted = "";
          if (isDocx || isPdf) {
            const form = new FormData();
            form.append("file", file);
            const res = await fetch("/api/workflow/parse-requirement-file", {
              method: "POST",
              body: form,
            });
            const json = (await res.json()) as { text?: string; error?: string };
            if (!res.ok || !json.text) {
              throw new Error(json.error || "解析失败");
            }
            extracted = json.text;
          } else {
            extracted = (await file.text()).replace(/\r\n/g, "\n").trim();
            if (!extracted) {
              throw new Error("内容为空");
            }
          }

          addedEntries.push({
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            name: file.name,
            size: file.size,
            ext: ext || "txt",
            text: extracted,
          });
        } catch (err) {
          errors.push(
            `${file.name}（${err instanceof Error ? err.message : "解析失败"}）`
          );
        }
      }

      if (addedEntries.length > 0) {
        updateUploadedFiles((prev) => [...prev, ...addedEntries]);
      }

      if (errors.length > 0 || exceededLimit) {
        const parts: string[] = [];
        if (addedEntries.length > 0) parts.push(`已添加 ${addedEntries.length} 个`);
        if (exceededLimit) parts.push(`超出上限（最多 ${MAX_UPLOAD_FILES} 个）`);
        if (errors.length > 0) parts.push(`失败：${errors.join("、")}`);
        flashUploadNotice("error", parts.join("；"));
      } else if (addedEntries.length === 1) {
        flashUploadNotice("ok", `已添加 ${addedEntries[0].name}`);
      } else if (addedEntries.length > 1) {
        flashUploadNotice("ok", `已添加 ${addedEntries.length} 个文件`);
      }
    } finally {
      setUploadingFile(false);
    }
  }

  async function handleRequirementFileChange(
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    const selectedFiles = Array.from(event.target.files ?? []);
    event.target.value = "";
    await processRequirementFiles(selectedFiles);
  }

  function hasDraggedFiles(event: React.DragEvent): boolean {
    return !actionLocked && Array.from(event.dataTransfer?.types ?? []).includes("Files");
  }

  function handleFileDragEnter(event: React.DragEvent) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current += 1;
    setIsDraggingFile(true);
  }

  function handleFileDragOver(event: React.DragEvent) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
  }

  function handleFileDragLeave(event: React.DragEvent) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFile(false);
    }
  }

  function handleFileDrop(event: React.DragEvent) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);
    const dropped = Array.from(event.dataTransfer?.files ?? []);
    if (dropped.length > 0) {
      void processRequirementFiles(dropped);
    }
  }

  function renderUploadControl() {
    const reachedLimit = uploadedFiles.length >= MAX_UPLOAD_FILES;
    return (
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={Boolean(actionLocked || uploadingFile || reachedLimit)}
          title={
            reachedLimit
              ? `最多支持上传 ${MAX_UPLOAD_FILES} 个文件`
              : `点击或拖拽上传 .md / .txt / .docx / .pdf 文件（最多 ${MAX_UPLOAD_FILES} 个）`
          }
          aria-label="上传需求文件"
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-black/[0.08] bg-white/85 px-3 text-xs font-medium text-[#18181b] shadow-sm backdrop-blur-sm transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
        >
          {uploadingFile ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Paperclip className="h-3.5 w-3.5" />
          )}
          <span>{uploadingFile ? "解析中…" : "上传文件"}</span>
          <span className="hidden text-[11px] font-normal text-[#71717a] sm:inline">
            md / txt / docx / pdf
          </span>
          {uploadedFiles.length > 0 && (
            <span className="rounded-full bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-semibold text-[#52525b]">
              {uploadedFiles.length}/{MAX_UPLOAD_FILES}
            </span>
          )}
        </button>
        {uploadNotice && (
          <span
            role="status"
            className={`max-w-[260px] truncate rounded-full px-2.5 py-1 text-[11px] font-medium backdrop-blur-sm ${
              uploadNotice.kind === "ok"
                ? "bg-emerald-50/90 text-emerald-700"
                : "bg-red-50/90 text-red-600"
            }`}
          >
            {uploadNotice.text}
          </span>
        )}
      </div>
    );
  }

  function renderUploadedFilesList() {
    if (uploadedFiles.length === 0) return null;
    return (
      <div className="mt-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#52525b]">
            已上传参考文件（{uploadedFiles.length}/{MAX_UPLOAD_FILES}）
          </span>
          <span className="text-[11px] text-[#71717a]">
            点击卡片可预览内容，生成时自动作为上下文带入
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {uploadedFiles.map((item) => {
            const badge = getFileBadge(item.ext);
            return (
              <div
                key={item.id}
                className="group relative flex items-center gap-3 rounded-xl border border-black/[0.08] bg-white/80 p-3 shadow-[0_1px_4px_rgba(15,23,42,0.04)] transition hover:border-black/[0.16] hover:bg-white"
              >
                <button
                  type="button"
                  onClick={() => setPreviewFile(item)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left focus:outline-none"
                  title={`点击预览：${item.name}`}
                >
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border text-[10px] font-bold tracking-wide ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-[#18181b]">
                      {item.name}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#71717a]">
                      <span>{formatFileSize(item.size)}</span>
                      <span>·</span>
                      <span>{item.text.length.toLocaleString("zh-CN")} 字</span>
                    </div>
                  </div>
                </button>
                {!readOnly && (
                  <button
                    type="button"
                    disabled={actionLocked}
                    onClick={() =>
                      updateUploadedFiles((prev) =>
                        prev.filter((f) => f.id !== item.id)
                      )
                    }
                    title="删除该文件"
                    aria-label={`删除 ${item.name}`}
                    className="shrink-0 rounded-full p-1 text-[#71717a] transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const contextSummaryParts: string[] = [];
  if (enabledMcpIds.length > 0) contextSummaryParts.push(`${enabledMcpIds.length} 个 MCP`);
  if (enabledKnowledgeBaseIds.length > 0) {
    contextSummaryParts.push(`${enabledKnowledgeBaseIds.length} 个知识库`);
  }
  if (localKnowledgeMatch && localKnowledgeMatch.matches.length > 0) {
    contextSummaryParts.push(`保留 ${localKnowledgeMatch.matches.length} 份文档`);
  }

  return (
    <section className="min-w-0 space-y-6">
      {readOnly && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-black/[0.08] bg-white/80 px-4 py-2.5 text-xs text-[#52525b] shadow-2xs"
        >
          <span className="inline-flex items-center gap-2 font-medium text-[#18181b]">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            当前步骤已完成，处于只读回顾模式（可查阅内容与附件，功能按钮已锁定）
          </span>
        </div>
      )}
      {/* 01 Requirement Input Card */}
      <div
        onPointerMove={handleCardLightMove}
        className="mac-card ambra-light-card p-5 sm:p-6"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] pb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#18181b] text-[11px] font-semibold text-white">
              01
            </span>
            <h2 className="text-sm font-semibold text-[#18181b]">需求定义</h2>
            <span className="hidden text-xs text-[#71717a] sm:inline">
              填写需求背景与核心规则，或直接拖入参考文件
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-black/[0.08] bg-white/60 px-2.5 py-0.5 text-xs font-medium text-[#52525b]">
              {requirement.length} 字
              {uploadedFiles.length > 0 ? ` · ${uploadedFiles.length} 个附件` : ""}
            </span>
            <button
              type="button"
              onClick={() => setEditorExpanded(true)}
              title="放大长屏查看与修改"
              aria-label="放大长屏查看与修改需求内容"
              className="mac-btn-subtle inline-flex items-center gap-1.5 px-2.5 py-1 text-xs"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span>放大编辑</span>
            </button>
          </div>
        </div>

        {/* Optional Requirement Title */}
        <div className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="requirement-title" className="text-xs font-semibold text-[#52525b]">
              需求标题
            </label>
            <span className="text-xs text-[#71717a]">选填，用于 PRD 标题与历史记录展示</span>
          </div>
          <input
            id="requirement-title"
            type="text"
            maxLength={80}
            value={title}
            onChange={(event) => onTitleChange(event.target.value)}
            disabled={actionLocked}
            placeholder="例如：订单退款审批流优化（不填将自动提取）"
            className="mac-input mt-2 w-full px-4 py-2.5 text-sm text-[#18181b]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="requirement" className="text-xs font-semibold text-[#52525b]">
            需求内容
          </label>
          <span className="text-xs text-[#71717a]">支持拖拽 .md / .txt / .docx / .pdf 到输入框内上传</span>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.markdown,.txt,.docx,.pdf"
          multiple
          className="hidden"
          onChange={(event) => void handleRequirementFileChange(event)}
        />

        <div
          onDragEnter={handleFileDragEnter}
          onDragOver={handleFileDragOver}
          onDragLeave={handleFileDragLeave}
          onDrop={handleFileDrop}
          className={`mac-input-shell relative mt-3 flex flex-col transition ${
            isDraggingFile
              ? "border-[#007aff]/60 bg-blue-50/35 ring-2 ring-[#007aff]/35"
              : ""
          }`}
        >
          {isDraggingFile && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-2xl bg-white/80 backdrop-blur-[2px]">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#007aff]/35 bg-blue-50/90 px-4 py-2 text-xs font-semibold text-[#0055b3] shadow-sm">
                <Paperclip className="h-3.5 w-3.5" />
                松开即可上传参考文件（md / txt / docx / pdf）
              </div>
            </div>
          )}
          <textarea
            id="requirement"
            rows={7}
            value={requirement}
            readOnly={readOnly}
            onChange={(event) => onRequirementChange(event.target.value)}
            placeholder="描述业务背景、目标、核心功能和已知规则"
            className="block w-full resize-y rounded-t-2xl bg-transparent px-4 pt-4 pb-2 text-[15px] leading-relaxed text-[#18181b] placeholder:text-[#71717a] focus:outline-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-1 pb-3">
            {renderUploadControl()}
            {!readOnly && renderPromptActions("requirement")}
          </div>
        </div>
        {renderUploadedFilesList()}
      </div>

      {/* 02 Context Sources Card (MCP & Knowledge Base) */}
      <div
        onPointerMove={handleCardLightMove}
        className="mac-card ambra-light-card p-5 sm:p-6"
      >
        <div
          className={`flex flex-wrap items-center justify-between gap-3 ${
            contextExpanded ? "border-b border-black/[0.06] pb-3.5" : ""
          }`}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#18181b] text-[11px] font-semibold text-white">
              02
            </span>
            <h2 className="text-sm font-semibold text-[#18181b]">关联上下文</h2>
            <span className="rounded-full border border-black/[0.08] bg-white/65 px-2.5 py-0.5 text-[11px] font-medium text-[#52525b]">
              {contextSummaryParts.length > 0
                ? contextSummaryParts.join(" · ")
                : "可选 · 未启用"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setContextExpanded((prev) => !prev)}
            className="mac-btn-subtle inline-flex items-center gap-1 px-2.5 py-1 text-xs"
          >
            {contextExpanded ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                <span>收起</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                <span>展开配置</span>
              </>
            )}
          </button>
        </div>

        {contextExpanded && (
          <div className="divide-y divide-black/[0.06]">
            {/* Section 1: MCP */}
            <div className="py-4">
              <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-[#18181b]">
                <Plug className="h-3.5 w-3.5 text-[#52525b]" />
                <span>关联 MCP</span>
              </div>

            {mcpServers.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <span className="text-xs text-[#71717a]">暂未配置任何 MCP 服务</span>
                <button
                  type="button"
                  onClick={onOpenMcpSettings}
                  disabled={actionLocked}
                  className="mac-btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  <Settings className="h-3.5 w-3.5" />
                  前往设置添加
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2.5">
                {mcpServers.map((server) => {
                  const enabled = enabledMcpIds.includes(server.id);
                  const connected = Boolean(server.connectedAt || server.toolCount > 0);
                  return (
                    <div
                      key={server.id}
                      title={connected ? "MCP 已连接" : "MCP 未连接或校验失败"}
                      className={`inline-flex items-center gap-2.5 rounded-xl border px-3 py-1.5 transition-colors ${
                        connected
                          ? enabled
                            ? "border-emerald-300 bg-emerald-50/70"
                            : "border-emerald-200/80 bg-emerald-50/35"
                          : "border-red-200/80 bg-red-50/40"
                      }`}
                    >
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          connected ? "bg-emerald-500" : "bg-red-400"
                        }`}
                      />
                      <span
                        className={`text-xs font-medium ${
                          connected ? "text-emerald-950" : "text-red-900"
                        }`}
                      >
                        {server.name}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        aria-label={`是否启用 ${server.name}`}
                        disabled={actionLocked}
                        onClick={() => onToggleMcp(server.id, !enabled)}
                        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-200 focus:outline-none disabled:cursor-not-allowed disabled:opacity-45 ${
                          enabled
                            ? connected
                              ? "bg-emerald-600"
                              : "bg-red-500"
                            : "bg-black/15"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                            enabled ? "translate-x-4" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section 2: Knowledge Base */}
          <div className="py-3.5">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#18181b]">
                <BookOpen className="h-3.5 w-3.5 text-[#52525b]" />
                <span>关联知识库</span>
              </div>
              {knowledgeBases.length > 0 && (
                <button
                  type="button"
                  onClick={onOpenLocalKbSettings}
                  disabled={actionLocked}
                  className="text-[11px] font-medium text-[#71717a] transition hover:text-[#18181b] disabled:opacity-50"
                >
                  管理知识库
                </button>
              )}
            </div>

            {knowledgeBases.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-black/[0.08] bg-white/70 px-3.5 py-2.5 text-xs text-[#52525b]">
                <span>暂未配置知识库，可添加多个本地目录或 Git 仓库并在当前需求中手动启用。</span>
                <button
                  type="button"
                  onClick={onOpenLocalKbSettings}
                  disabled={actionLocked}
                  className="mac-btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  <Settings className="h-3.5 w-3.5" />
                  前往设置添加
                </button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2.5">
                  {knowledgeBases.map((kb) => {
                    const enabled = enabledKnowledgeBaseIds.includes(kb.id);
                    return (
                      <div
                        key={kb.id}
                        title={kb.location}
                        className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 transition-colors ${
                          enabled
                            ? "border-[#18181b]/25 bg-white shadow-2xs"
                            : "border-black/[0.08] bg-white/75"
                        }`}
                      >
                        {kb.type === "git" ? (
                          <GitBranch className="h-3.5 w-3.5 shrink-0 text-[#52525b]" />
                        ) : (
                          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#52525b]" />
                        )}
                        <span className="max-w-[160px] truncate text-xs font-medium text-[#18181b]">
                          {kb.name}
                        </span>
                        <span className="rounded bg-black/[0.05] px-1.5 py-0.5 text-[10px] text-[#71717a]">
                          {kb.type === "git" ? "Git" : "本地"}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          aria-label={`是否启用知识库 ${kb.name}`}
                          disabled={actionLocked}
                          onClick={() => onToggleKnowledgeBase(kb.id, !enabled)}
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-200 focus:outline-none disabled:cursor-not-allowed disabled:opacity-45 ${
                            enabled ? "bg-[#18181b]" : "bg-black/15"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                              enabled ? "translate-x-4" : "translate-x-0"
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {enabledKnowledgeBaseIds.length > 0 && (
                  <div className="mt-3 space-y-2.5 border-t border-black/[0.06] pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-[#52525b]">
                        当前需求已启用 {enabledKnowledgeBaseIds.length} 个知识库
                      </span>
                      <button
                        type="button"
                        onClick={onSearchLocalKnowledge}
                        disabled={localKbSearchDisabled}
                        className="mac-btn-accent px-4 py-2"
                      >
                        {busy === "search-local-kb" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <BookOpen className="h-3.5 w-3.5" />
                        )}
                        检索知识库
                      </button>
                    </div>

                    {localKnowledgeMatch && (
                      <div className="mac-subcard space-y-2.5 p-3.5 text-xs text-[#18181b]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold text-[#18181b]">
                            {localKnowledgeMatch.matches.length
                              ? `已检索到 ${localKnowledgeMatch.matches.length} 份相关文档`
                              : "当前无保留的相关文档（可重新检索）"}
                          </p>
                          {localKnowledgeMatch.matches.length > 0 && (
                            <span className="text-[11px] text-[#71717a]">
                              点击卡片预览，删除无关文档后仅带入保留项
                            </span>
                          )}
                        </div>
                        {localKnowledgeMatch.matches.length > 0 && (
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            {localKnowledgeMatch.matches.map((match) => {
                              const normalizedPath = match.filePath.replace(/\\/g, "/");
                              const slashIdx = normalizedPath.lastIndexOf("/");
                              const fileName =
                                slashIdx >= 0
                                  ? normalizedPath.slice(slashIdx + 1)
                                  : normalizedPath;
                              const folderPath =
                                slashIdx >= 0 ? normalizedPath.slice(0, slashIdx) : "";
                              const dotIdx = fileName.lastIndexOf(".");
                              const ext =
                                dotIdx >= 0 ? fileName.slice(dotIdx + 1).toLowerCase() : "md";
                              const badge = getFileBadge(ext);

                              return (
                                <div
                                  key={match.filePath}
                                  className="group relative flex items-start gap-2.5 rounded-xl border border-black/[0.08] bg-white/85 p-3 shadow-[0_1px_4px_rgba(15,23,42,0.04)] transition hover:border-black/[0.16] hover:bg-white"
                                >
                                  <button
                                    type="button"
                                    onClick={() => setPreviewKbMatch(match)}
                                    title={`点击预览匹配片段：${match.filePath}`}
                                    className="flex min-w-0 flex-1 items-start gap-2.5 text-left focus:outline-none"
                                  >
                                    <span
                                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-[10px] font-bold tracking-wide ${badge.className}`}
                                    >
                                      {badge.label}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="line-clamp-2 text-xs font-semibold leading-snug text-[#18181b]">
                                        {fileName}
                                      </div>
                                      {folderPath && (
                                        <div
                                          className="mt-1 truncate text-[11px] text-[#71717a]"
                                          title={folderPath}
                                        >
                                          {folderPath}
                                        </div>
                                      )}
                                    </div>
                                  </button>
                                  {!readOnly && onRemoveLocalKnowledgeMatch && (
                                    <button
                                      type="button"
                                      disabled={actionLocked}
                                      onClick={() =>
                                        onRemoveLocalKnowledgeMatch(match.filePath)
                                      }
                                      title="移除此文档（不带入本次需求）"
                                      aria-label={`移除 ${fileName}`}
                                      className="shrink-0 rounded-full p-1 text-[#71717a] transition hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
            </div>
          </div>
        )}
      </div>

      {/* 03 AI Clarification Card */}
      <div
        onPointerMove={handleCardLightMove}
        className="mac-card ambra-light-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#18181b] text-[11px] font-semibold text-white">
              03
            </span>
            <h2 className="text-sm font-semibold text-[#18181b]">AI 需求澄清</h2>
            {clarificationReady ? (
              <span className="inline-flex items-center gap-1 rounded-[6px] border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                <CheckCircle2 className="h-3 w-3" />
                已完成澄清
              </span>
            ) : (
              <p role="status" className="text-xs text-[#52525b]">
                {busy === "clarify"
                  ? "正在检查还有哪些问题需要确认…"
                  : roundCount > 0
                    ? "未填项将自动按默认处理，可继续追问或直接进入下一步。"
                    : needsLocalKnowledgeDir
                      ? "请先在「设置 → 知识库」中选择本地知识库目录，或关闭关联开关后再开始澄清。"
                      : "可选 · 只问阻断方案的核心决策项"}
              </p>
            )}
          </div>
          {!clarificationReady && roundCount === 0 && (
            <button
              type="button"
              onClick={onClarify}
              disabled={primaryDisabled}
              className="mac-btn-primary px-4 py-2"
            >
              {busy === "clarify" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CircleHelp className="h-3.5 w-3.5" />
              )}
              询问我
            </button>
          )}
        </div>

        {clarificationReady && (
          <div
            role="status"
            className="mt-3.5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-emerald-500/30 bg-emerald-50/75 px-4 py-3 text-xs text-emerald-950"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <div className="font-semibold text-emerald-950">
                  {roundCount > 0 ? "需求澄清已完成，无更多待确认项" : "当前需求描述已足够清晰"}
                </div>
                <p className="mt-0.5 text-emerald-900/80">
                  {roundCount > 0
                    ? `共完成 ${roundCount} 轮澄清（已答 ${answeredQuestions}/${totalQuestions} 题），规则已明确，可直接在下方选择下一步。`
                    : "AI 评估暂无必须追问的遗漏项，你可以直接在下方选择下一步。"}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {roundCount > 0 && (
                <button
                  type="button"
                  onClick={() => setHistoryExpanded((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-[8px] border border-emerald-600/25 bg-white/80 px-2.5 py-1.5 text-[11px] font-medium text-emerald-900 transition hover:bg-white"
                >
                  {historyExpanded ? (
                    <>
                      <ChevronUp className="h-3.5 w-3.5" />
                      收起问答记录
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3.5 w-3.5" />
                      查看全部 {roundCount} 轮问答
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onResetClarification}
                disabled={Boolean(actionLocked || listening)}
                className="inline-flex items-center gap-1 rounded-[8px] border border-emerald-600/25 bg-white/70 px-2.5 py-1.5 text-[11px] font-medium text-emerald-900 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3" />
                重新澄清
              </button>
            </div>
          </div>
        )}

        {clarificationStale && roundCount > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-amber-400/45 bg-amber-50/80 px-3.5 py-2 text-xs text-amber-900">
            <span>需求内容已微调，历史问答已保留，可直接继续或重新澄清</span>
            <button
              type="button"
              onClick={onResetClarification}
              disabled={Boolean(actionLocked || listening)}
              className="inline-flex items-center gap-1 rounded-[8px] border border-amber-500/35 bg-white/80 px-2.5 py-1 text-[11px] font-medium text-amber-900 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" />
              清空重问
            </button>
          </div>
        )}

        {roundCount > 0 && (!clarificationReady || historyExpanded) && (() => {
          const activeRoundIndex = clarification?.complete ? -1 : roundCount - 1;
          const previousRounds =
            activeRoundIndex > 0 ? rounds.slice(0, activeRoundIndex) : [];
          const activeRound =
            activeRoundIndex >= 0 ? rounds[activeRoundIndex] : null;
          const activeHasPendingRecommended = Boolean(
            activeRound?.some(
              (item) =>
                !item.skipped &&
                !item.answer.trim() &&
                (item.options?.length ?? 0) > 0
            )
          );

          function handleAdoptRecommended() {
            if (!activeRound || activeRoundIndex < 0) return;
            activeRound.forEach((item, qIdx) => {
              const firstOption = item.options?.[0]?.trim();
              if (!firstOption) return;
              if (!item.skipped && !item.answer.trim()) {
                onUpdateAnswer(activeRoundIndex, qIdx, {
                  answer: firstOption,
                  skipped: false,
                });
              }
            });
          }

          function renderCompletedRound(
            round: ClarificationAnswer[],
            rIdx: number
          ) {
            return (
              <div
                key={rIdx}
                className="space-y-3 rounded-2xl border border-black/[0.08] bg-white/55 p-4 sm:p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#52525b]">
                    第 {rIdx + 1} 轮
                  </span>
                  <span className="rounded-full bg-[#18181b] px-2.5 py-0.5 text-[11px] font-medium text-white">
                    已完成
                  </span>
                </div>
                <div className="space-y-2.5">
                  {round.map((item, qIdx) => {
                    const isSkipped = Boolean(item.skipped);
                    return (
                      <div
                        key={qIdx}
                        className="rounded-xl border border-black/[0.06] bg-white/75 px-3.5 py-2.5"
                      >
                        <div className="text-sm font-medium leading-relaxed text-[#18181b]">
                          {qIdx + 1}. {item.question}
                        </div>
                        <div className="mt-1 text-sm leading-relaxed text-[#52525b]">
                          {isSkipped || !item.answer.trim()
                            ? "已跳过（按常规默认规则处理）"
                            : item.answer}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          }

          return (
            <div className="mt-4 space-y-3.5">
              {/* Previous completed rounds while still clarifying */}
              {previousRounds.length > 0 && (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setPrevRoundsExpanded((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-black/[0.08] bg-white/65 px-3 py-1.5 text-xs font-medium text-[#52525b] transition hover:bg-white hover:text-[#18181b]"
                  >
                    {prevRoundsExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                    {prevRoundsExpanded
                      ? "收起前几轮问答"
                      : `查看前 ${previousRounds.length} 轮已答记录`}
                  </button>
                  {prevRoundsExpanded && (
                    <div className="space-y-3">
                      {previousRounds.map((round, rIdx) =>
                        renderCompletedRound(round, rIdx)
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* All completed rounds when clarification is finished and expanded */}
              {clarificationReady &&
                historyExpanded &&
                rounds.map((round, rIdx) => renderCompletedRound(round, rIdx))}

              {/* Active editable round — full-width, large readable font & option cards */}
              {activeRound && (
                <section
                  aria-labelledby={`round-${activeRoundIndex}`}
                  className="space-y-5 rounded-2xl border border-black/[0.12] bg-white/85 p-5 shadow-[0_8px_24px_rgba(15,23,42,0.05)] sm:p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] pb-3.5">
                    <div className="flex items-center gap-2.5">
                      <h3
                        id={`round-${activeRoundIndex}`}
                        className="text-sm font-semibold text-[#18181b]"
                      >
                        第 {activeRoundIndex + 1} 轮待拍板（共 {activeRound.length} 题）
                      </h3>
                      <span className="rounded-full bg-black/[0.06] px-2.5 py-0.5 text-xs font-medium text-[#52525b]">
                        仅阻断决策项
                      </span>
                    </div>
                    {activeHasPendingRecommended && (
                      <button
                        type="button"
                        disabled={actionLocked}
                        onClick={handleAdoptRecommended}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-black/[0.12] bg-white px-3 py-1.5 text-xs font-medium text-[#18181b] shadow-xs transition hover:border-black/[0.24] hover:bg-[#fafafa] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-[#18181b]" />
                        全部按推荐选择
                      </button>
                    )}
                  </div>

                  <div className="space-y-6">
                    {activeRound.map((item, questionIndex) => {
                      const isSkipped = Boolean(item.skipped);
                      const quickOptions = item.options?.slice(0, 3) ?? [];
                      const inputId = `clarify-q-${activeRoundIndex}-${questionIndex}`;
                      const key = `${activeRoundIndex}-${questionIndex}`;
                      const matchedPreset =
                        !isSkipped &&
                        quickOptions.some(
                          (opt) => opt.trim() === item.answer.trim()
                        );
                      const hasCustomAnswer =
                        !isSkipped && Boolean(item.answer.trim()) && !matchedPreset;
                      const showCustomInput =
                        !isSkipped &&
                        (quickOptions.length === 0 ||
                          Boolean(customOpenKeys[key]) ||
                          hasCustomAnswer);

                      return (
                        <div key={questionIndex} className="space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <label
                              htmlFor={inputId}
                              className="text-[15px] font-semibold leading-relaxed text-[#18181b]"
                            >
                              {questionIndex + 1}. {item.question}
                            </label>
                            <button
                              type="button"
                              aria-pressed={isSkipped}
                              disabled={actionLocked}
                              onClick={() =>
                                onUpdateAnswer(activeRoundIndex, questionIndex, {
                                  skipped: !isSkipped,
                                })
                              }
                              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                                isSkipped
                                  ? "border-[#18181b]/30 bg-[#18181b] text-white"
                                  : "border-black/[0.1] bg-white text-[#52525b] hover:border-black/[0.2] hover:text-[#18181b]"
                              }`}
                            >
                              {isSkipped ? "已跳过（按默认）" : "跳过"}
                            </button>
                          </div>

                          {!isSkipped && quickOptions.length > 0 && (
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {quickOptions.map((option, optIdx) => {
                                const selected =
                                  item.answer.trim() === option.trim();
                                return (
                                  <button
                                    key={option}
                                    type="button"
                                    disabled={actionLocked}
                                    onClick={() => {
                                      setCustomOpenKeys((prev) => ({
                                        ...prev,
                                        [key]: false,
                                      }));
                                      onUpdateAnswer(activeRoundIndex, questionIndex, {
                                        answer: option,
                                        skipped: false,
                                      });
                                    }}
                                    className={`flex items-center justify-between gap-2.5 rounded-xl border px-4 py-3 text-left text-sm font-medium leading-snug transition disabled:cursor-not-allowed disabled:opacity-60 ${
                                      selected
                                        ? "border-[#18181b] bg-[#18181b] text-white shadow-sm"
                                        : "border-black/[0.1] bg-white text-[#18181b] hover:border-black/[0.26] hover:bg-[#fafafa]"
                                    }`}
                                  >
                                    <span className="flex min-w-0 items-center gap-2.5">
                                      <span
                                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                                          selected
                                            ? "bg-white/20 text-white"
                                            : "bg-black/[0.06] text-[#52525b]"
                                        }`}
                                      >
                                        {optIdx + 1}
                                      </span>
                                      <span className="break-words">{option}</span>
                                    </span>
                                    {optIdx === 0 && (
                                      <span
                                        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                          selected
                                            ? "bg-white/20 text-white"
                                            : "bg-emerald-50 text-emerald-700"
                                        }`}
                                      >
                                        推荐
                                      </span>
                                    )}
                                  </button>
                                );
                              })}

                              <button
                                type="button"
                                disabled={actionLocked}
                                onClick={() => {
                                  setCustomOpenKeys((prev) => ({
                                    ...prev,
                                    [key]: !showCustomInput,
                                  }));
                                  if (matchedPreset) {
                                    onUpdateAnswer(activeRoundIndex, questionIndex, {
                                      answer: "",
                                      skipped: false,
                                    });
                                  }
                                }}
                                className={`flex items-center gap-2.5 rounded-xl border border-dashed px-4 py-3 text-left text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${
                                  showCustomInput
                                    ? "border-[#18181b]/40 bg-[#f4f4f5] text-[#18181b]"
                                    : "border-black/[0.16] bg-white/60 text-[#52525b] hover:border-black/[0.3] hover:bg-white hover:text-[#18181b]"
                                }`}
                              >
                                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-black/[0.06] text-[11px] font-semibold text-[#52525b]">
                                  +
                                </span>
                                <span>自定义补充…</span>
                              </button>
                            </div>
                          )}

                          {showCustomInput && (
                            <textarea
                              id={inputId}
                              rows={2}
                              value={item.answer}
                              readOnly={actionLocked}
                              onChange={(event) =>
                                onUpdateAnswer(activeRoundIndex, questionIndex, {
                                  answer: event.target.value,
                                  skipped: false,
                                })
                              }
                              placeholder="直接输入你的决定或补充规则（留空则按默认规则处理）"
                              className="mac-input block w-full p-3 text-sm font-normal leading-relaxed text-[#18181b]"
                            />
                          )}

                          {isSkipped && (
                            <p className="text-xs text-[#71717a]">
                              已跳过本题，后续将按常规默认规则处理。
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          );
        })()}

        {!clarificationReady && roundCount > 0 && (
          <div className="mt-4 flex justify-end border-t border-black/[0.08] pt-4">
            <button
              type="button"
              onClick={onClarify}
              disabled={primaryDisabled}
              className="mac-btn-primary px-5 py-2.5"
            >
              {busy === "clarify" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CircleHelp className="h-3.5 w-3.5" />
              )}
              继续询问
            </button>
          </div>
        )}
      </div>

      {/* 04 Standalone Next Step Selection Card — 3 unified interactive choices */}
      <div
        onPointerMove={handleCardLightMove}
        className="mac-card ambra-light-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] pb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#18181b] text-[11px] font-semibold text-white">
              04
            </span>
            <h2 className="text-sm font-semibold text-[#18181b]">选择下一步</h2>
            {clarificationReady && (
              <span className="inline-flex items-center gap-1 rounded-[6px] bg-[#18181b] px-2 py-0.5 text-[11px] font-medium text-white">
                已就绪
              </span>
            )}
          </div>
          <span className="text-xs text-[#52525b]">按本次需求复杂度，任选一条路径继续</span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <button
            type="button"
            onClick={onGenerateFlowchart}
            disabled={primaryDisabled}
            className="group flex flex-col justify-between gap-3 rounded-[10px] border border-white/85 bg-white/55 p-4 text-left shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition hover:-translate-y-0.5 hover:border-black/20 hover:bg-white/85 hover:shadow-[0_8px_22px_rgba(15,23,42,0.08)] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-y-0 disabled:hover:border-white/85 disabled:hover:bg-white/55 disabled:hover:shadow-none"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[#18181b] text-white">
                {busy === "flowchart" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <GitBranch className="h-4 w-4" />
                )}
              </span>
              <ArrowRight className="h-4 w-4 text-[#71717a] transition group-hover:translate-x-0.5 group-hover:text-[#18181b]" />
            </div>
            <div>
              <div className="text-[13.5px] font-semibold text-[#18181b]">
                {busy === "flowchart" ? "正在生成流程图…" : "生成业务流程图"}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#52525b]">
                梳理完整业务节点、判断分支与异常流向
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onJumpToPrototype}
            disabled={skipDisabled}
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
                跳过流程图，生成交互
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#52525b]">
                已有清晰思路，直接基于需求或截图出可点击原型
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onJumpToPrd}
            disabled={skipDisabled}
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
                适合小改动需求，一步直出规范 PRD 文档并导出
              </p>
            </div>
          </button>
        </div>
      </div>

      {editorExpanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="放大编辑需求内容"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setEditorExpanded(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-3 backdrop-blur-md sm:p-6"
        >
          <div className="mac-card flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden bg-white/92 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.08] px-5 py-3.5 sm:px-6">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="text-sm font-semibold text-[#18181b]">需求内容</span>
                {title.trim() && (
                  <span className="hidden max-w-[360px] truncate text-xs text-[#71717a] sm:inline">
                    · {title.trim()}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full border border-black/[0.08] bg-white/70 px-2.5 py-0.5 text-xs font-medium text-[#52525b]">
                  {requirement.length} 字
                </span>
                <button
                  type="button"
                  onClick={() => setEditorExpanded(false)}
                  title="退出放大 (ESC)"
                  aria-label="退出放大"
                  className="mac-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span>收起</span>
                </button>
              </div>
            </div>

            <div
              onDragEnter={handleFileDragEnter}
              onDragOver={handleFileDragOver}
              onDragLeave={handleFileDragLeave}
              onDrop={handleFileDrop}
              className={`relative flex min-h-0 flex-1 flex-col transition ${
                isDraggingFile ? "bg-blue-50/35" : ""
              }`}
            >
              {isDraggingFile && (
                <div className="pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-[#007aff]/50 bg-white/85 backdrop-blur-[2px]">
                  <div className="inline-flex items-center gap-2 rounded-full border border-[#007aff]/35 bg-blue-50/90 px-4 py-2 text-xs font-semibold text-[#0055b3] shadow-sm">
                    <Paperclip className="h-3.5 w-3.5" />
                    松开即可上传参考文件（md / txt / docx / pdf）
                  </div>
                </div>
              )}
              <textarea
                ref={expandedTextareaRef}
                value={requirement}
                readOnly={readOnly}
                onChange={(event) => onRequirementChange(event.target.value)}
                placeholder="描述业务背景、目标、核心功能和已知规则"
                className="min-h-0 w-full flex-1 resize-none bg-transparent px-5 pt-4 pb-2 text-[15px] leading-relaxed text-[#18181b] placeholder:text-[#71717a] focus:outline-none sm:px-6 sm:pt-5"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-1 pb-3 sm:px-6">
                {renderUploadControl()}
                {!readOnly && renderPromptActions("requirement")}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.08] bg-white/60 px-5 py-3 sm:px-6">
              <span className="text-xs text-[#71717a]">内容实时同步 · 按 ESC 退出放大</span>
              <button
                type="button"
                onClick={() => setEditorExpanded(false)}
                className="mac-btn-secondary h-9 px-3.5 text-xs"
              >
                完成
              </button>
            </div>
          </div>
        </div>
      )}
      {previewKbMatch && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`预览知识库文档：${previewKbMatch.filePath}`}
          onClick={(event) => {
            if (event.target === event.currentTarget) setPreviewKbMatch(null);
          }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/25 p-4 backdrop-blur-md"
        >
          <div className="mac-card flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden bg-white/95 shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-black/[0.08] px-5 py-3.5">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[#18181b]">
                  {previewKbMatch.filePath.replace(/\\/g, "/").split("/").pop()}
                </div>
                <div
                  className="mt-0.5 truncate text-[11px] text-[#71717a]"
                  title={previewKbMatch.filePath}
                >
                  {previewKbMatch.filePath}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {!readOnly && onRemoveLocalKnowledgeMatch && (
                  <button
                    type="button"
                    onClick={() => {
                      onRemoveLocalKnowledgeMatch(previewKbMatch.filePath);
                      setPreviewKbMatch(null);
                    }}
                    className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-600 transition hover:bg-red-100"
                  >
                    移除此文档
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewKbMatch(null)}
                  aria-label="关闭预览"
                  className="mac-btn-icon h-8 w-8 shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap px-5 py-4 text-sm leading-relaxed text-[#18181b]">
              {previewKbMatch.snippet || "（无可用摘要片段）"}
            </div>
          </div>
        </div>
      )}

      {previewFile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`预览文件：${previewFile.name}`}
          onClick={(event) => {
            if (event.target === event.currentTarget) setPreviewFile(null);
          }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/25 p-4 backdrop-blur-md"
        >
          <div className="mac-card flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden bg-white/95 shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-black/[0.08] px-5 py-3.5">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[#18181b]">
                  {previewFile.name}
                </div>
                <div className="mt-0.5 text-[11px] text-[#71717a]">
                  {formatFileSize(previewFile.size)} ·{" "}
                  {previewFile.text.length.toLocaleString("zh-CN")} 字（已提取纯文本）
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewFile(null)}
                aria-label="关闭预览"
                className="mac-btn-icon h-8 w-8 shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap px-5 py-4 text-sm leading-relaxed text-[#18181b]">
              {previewFile.text}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
