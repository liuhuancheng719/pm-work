"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  FileUp,
  GitBranch,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { ExpandToggleButton, handleCardLightMove } from "@/components/ExpandDock";
import { PrdPreview, type PrdFocusRequest } from "@/components/PrdPreview";
import { PrdReviewPanel } from "@/components/PrdReviewPanel";
import type {
  AvailableMarker,
  PrdFixOption,
  PrdReviewIssue,
  PrdReviewRound,
} from "@/types/workbench";

export interface Step4PrdProps {
  prdMarkdown: string;
  availableMarkers: AvailableMarker[];
  contextSummary: string[];
  busy: string;
  prdElapsedMs?: number;
  prdOutputChars?: number;
  reviewElapsedMs?: number;
  reviewOutputChars?: number;
  gateElapsedMs?: number;
  gateOutputChars?: number;
  onCancelGenerate?: () => void;
  copiedPrd: boolean;
  expandedModule: string | null;
  onToggleExpand: (moduleId: string) => void;
  onGeneratePrd: () => void;
  onPrdChange: (value: string) => void;
  onCopyPrd: () => void;
  onDownloadMd: () => void;
  onDownloadWord: () => void;
  dingtalkMcpConfigured?: boolean;
  importingDingtalk?: boolean;
  dingtalkImportResult?: {
    ok: boolean;
    message: string;
    url?: string;
    pendingAttachments?: Array<{ label: string; path: string; location: string }>;
    warnings?: string[];
  } | null;
  onImportDingtalk?: () => void;
  onDismissDingtalkResult?: () => void;
  archiveOnComplete?: boolean;
  onToggleArchiveOnComplete?: (next: boolean) => void;
  prdArchiveDir?: string;
  onOpenMarkerPreview: (marker: AvailableMarker) => void;
  onUploadPrdImages?: (files: File[]) => Promise<AvailableMarker[]>;
  prdSaveStatus?: "idle" | "dirty" | "saving" | "saved";
  onSavePrdNow?: (overrideMarkdown?: string) => void;
  prdGateRounds?: PrdReviewRound[];
  onGateReviewPrd?: () => void;
  onToggleGateIssueResolved?: (roundNumber: number, issueId: string) => void;
  applyingGateIssueId?: string | null;
  generatingOptionsIssueId?: string | null;
  undoableGateIssueIds?: Set<string>;
  onGenerateGateFixOptions?: (roundNumber: number, issue: PrdReviewIssue) => void;
  onApplyGateFix?: (roundNumber: number, issue: PrdReviewIssue, option: PrdFixOption) => void;
  onApplyCustomGateFix?: (
    roundNumber: number,
    issue: PrdReviewIssue,
    instruction: string
  ) => void;
  onUndoGateFix?: (roundNumber: number, issueId: string) => void;
}

type PrdViewMode = "preview" | "source";

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isMarkerEmbedded(markdown: string, marker: AvailableMarker): boolean {
  if (!markdown) return false;
  const pattern = new RegExp(`\\{\\{\\s*IMAGE\\s*:\\s*${escapeRegExp(marker.id)}\\s*\\}\\}`);
  if (pattern.test(markdown)) return true;
  if (marker.id === "flowchart" && /```mermaid\b/i.test(markdown)) return true;
  return false;
}

export function Step4Prd({
  prdMarkdown,
  availableMarkers,
  contextSummary,
  busy,
  prdElapsedMs,
  prdOutputChars,
  reviewElapsedMs,
  reviewOutputChars,
  gateElapsedMs,
  gateOutputChars,
  onCancelGenerate,
  copiedPrd,
  expandedModule,
  onToggleExpand,
  onGeneratePrd,
  onPrdChange,
  onCopyPrd,
  onDownloadMd,
  onDownloadWord,
  dingtalkMcpConfigured = false,
  importingDingtalk = false,
  dingtalkImportResult = null,
  onImportDingtalk,
  onDismissDingtalkResult,
  archiveOnComplete = false,
  onToggleArchiveOnComplete,
  prdArchiveDir = "",
  onOpenMarkerPreview,
  onUploadPrdImages,
  prdSaveStatus = "idle",
  onSavePrdNow,
  prdGateRounds = [],
  onGateReviewPrd,
  onToggleGateIssueResolved,
  applyingGateIssueId = null,
  generatingOptionsIssueId = null,
  undoableGateIssueIds,
  onGenerateGateFixOptions,
  onApplyGateFix,
  onApplyCustomGateFix,
  onUndoGateFix,
}: Step4PrdProps) {
  const [viewMode, setViewMode] = useState<PrdViewMode>("preview");
  const [previewFullscreen, setPreviewFullscreen] = useState(false);
  const [markersOpen, setMarkersOpen] = useState(false);
  const [justInsertedId, setJustInsertedId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<PrdFocusRequest | null>(null);
  const [activeIssueId, setActiveIssueId] = useState<string | null>(null);
  const [locateNotice, setLocateNotice] = useState("");

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const cursorSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const pendingFocusCursorRef = useRef<number | null>(null);
  const insertedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const locateNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingLocateSectionRef = useRef<string>("");

  const hasPrd = Boolean(prdMarkdown.trim());
  const isExpanded = expandedModule === "step4-editor";
  const isGenerating = busy === "prd";
  const isGateReviewing = busy === "prd-gate-review";
  const isExportingWord = busy === "prd-word";

  const embeddedSet = useMemo(() => {
    const set = new Set<string>();
    for (const marker of availableMarkers) {
      if (isMarkerEmbedded(prdMarkdown, marker)) {
        set.add(marker.id);
      }
    }
    return set;
  }, [availableMarkers, prdMarkdown]);

  const embeddedCount = embeddedSet.size;

  useEffect(() => {
    return () => {
      if (insertedTimerRef.current) {
        clearTimeout(insertedTimerRef.current);
      }
      if (locateNoticeTimerRef.current) {
        clearTimeout(locateNoticeTimerRef.current);
      }
    };
  }, []);

  function handleLocateIssue(issue: PrdReviewIssue) {
    if (viewMode !== "preview") {
      if (prdSaveStatus === "dirty") onSavePrdNow?.();
      setViewMode("preview");
    }
    setActiveIssueId(issue.id);
    setLocateNotice("");
    pendingLocateSectionRef.current = issue.section;
    setFocusRequest({
      token: Date.now(),
      anchorText: issue.anchorText,
      section: issue.section,
    });
  }

  function handleFocusHandled(matched: boolean) {
    if (matched) {
      setLocateNotice("");
      return;
    }
    const section = pendingLocateSectionRef.current;
    setLocateNotice(
      section
        ? `未匹配到精确原文片段（可能已被改写），请在「${section}」附近手动修改。`
        : "未匹配到精确原文片段，请在正文中手动定位修改。"
    );
    if (locateNoticeTimerRef.current) clearTimeout(locateNoticeTimerRef.current);
    locateNoticeTimerRef.current = setTimeout(() => {
      setLocateNotice("");
    }, 4500);
  }

  useEffect(() => {
    if (viewMode !== "source" || pendingFocusCursorRef.current === null) return;
    const targetCursor = pendingFocusCursorRef.current;
    pendingFocusCursorRef.current = null;
    const frame = requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      textarea.focus();
      textarea.setSelectionRange(targetCursor, targetCursor);
    });
    return () => cancelAnimationFrame(frame);
  }, [viewMode, prdMarkdown]);

  function recordCursorPosition() {
    const textarea = textareaRef.current;
    if (!textarea) return;
    cursorSelectionRef.current = {
      start: textarea.selectionStart ?? prdMarkdown.length,
      end: textarea.selectionEnd ?? prdMarkdown.length,
    };
  }

  function handleInsertMarkerAtCursor(marker: AvailableMarker) {
    const snippet = `\n\n{{IMAGE:${marker.id}}}\n\n`;
    const current = prdMarkdown;
    const selection = cursorSelectionRef.current;
    const start =
      selection && selection.start <= current.length ? selection.start : current.length;
    const end =
      selection && selection.end <= current.length ? selection.end : start;

    const nextMarkdown = current.slice(0, start) + snippet + current.slice(end);
    const nextCursor = start + snippet.length;

    cursorSelectionRef.current = { start: nextCursor, end: nextCursor };
    pendingFocusCursorRef.current = nextCursor;

    onPrdChange(nextMarkdown);
    setViewMode("source");

    setJustInsertedId(marker.id);
    if (insertedTimerRef.current) clearTimeout(insertedTimerRef.current);
    insertedTimerRef.current = setTimeout(() => {
      setJustInsertedId(null);
    }, 1800);
  }

  function handlePreviewImage(img: { src: string; title: string; token: string }) {
    const matched = availableMarkers.find((m) => `{{IMAGE:${m.id}}}` === img.token);
    if (matched) {
      onOpenMarkerPreview(matched);
      return;
    }
    const idMatch = /^\{\{\s*IMAGE\s*:\s*([^\s{}]+)\s*\}\}$/.exec(img.token);
    onOpenMarkerPreview({
      id: idMatch?.[1] ?? "image",
      label: img.title,
      src: img.src || undefined,
      isFlowchart: idMatch?.[1] === "flowchart",
    });
  }

  return (
    <div className="space-y-4">
      {/* Empty / generating state (also shown during regeneration) */}
      {!hasPrd || isGenerating ? (
        <section
          onPointerMove={handleCardLightMove}
          className="mac-card ambra-light-card flex min-h-[340px] flex-col items-center justify-center px-6 py-16 text-center sm:px-10"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-[#18181b] text-white shadow-[0_10px_24px_rgba(15,23,42,0.16)]">
            {isGenerating ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <FileText className="h-5 w-5" />
            )}
          </div>
          {isGenerating ? (
            <div className="mt-4 flex flex-col items-center gap-2">
              <p className="text-sm font-medium text-[#18181b]">
                正在生成 PRD，请耐心等候...
              </p>
              {typeof prdElapsedMs === "number" && (
                <span className="text-xs tabular-nums text-[#71717a]">
                  已耗时 {Math.max(0, Math.floor(prdElapsedMs / 1000))}s
                  {typeof prdOutputChars === "number" && prdOutputChars > 0
                    ? ` · 已接收 ${prdOutputChars} 字`
                    : ""}
                </span>
              )}
              {onCancelGenerate && (
                <button
                  type="button"
                  onClick={onCancelGenerate}
                  className="mac-btn-secondary mt-1 px-3.5 py-1.5 text-xs"
                >
                  取消生成
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onGeneratePrd}
              disabled={Boolean(busy)}
              className="mac-btn-primary mt-5 px-6 py-2.5 text-sm"
            >
              <Sparkles className="h-4 w-4" />
              生成 PRD
            </button>
          )}
        </section>
      ) : (
        /* Generated state: single-page preview/editor + instant Word export */
        <section
          onPointerMove={handleCardLightMove}
          style={
            previewFullscreen
              ? { backdropFilter: "none", WebkitBackdropFilter: "none", zIndex: 60 }
              : undefined
          }
          className={`mac-card ambra-light-card flex min-w-0 flex-col p-4 sm:p-6 ${
            isExpanded ? "ambra-expand-enter min-h-[76vh]" : ""
          }`}
        >
          {/* Toolbar */}
          <div className="!z-30 flex flex-wrap items-center justify-between gap-3">
            {/* Left: Preview / Source segmented switch */}
            <div className="mac-segmented" role="tablist" aria-label="PRD 视图切换">
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "preview"}
                onClick={() => {
                  if (prdSaveStatus === "dirty") onSavePrdNow?.();
                  setViewMode("preview");
                }}
                className={`inline-flex items-center gap-1.5 ${
                  viewMode === "preview" ? "mac-segmented-item-active" : "mac-segmented-item"
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                图文预览
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "source"}
                onClick={() => setViewMode("source")}
                className={`inline-flex items-center gap-1.5 ${
                  viewMode === "source" ? "mac-segmented-item-active" : "mac-segmented-item"
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                编辑源码
              </button>
            </div>

            {/* Right: Actions */}
            <div className="flex flex-wrap items-center gap-2">
              {prdSaveStatus === "dirty" && onSavePrdNow && (
                <button
                  type="button"
                  onClick={() => onSavePrdNow()}
                  disabled={Boolean(busy)}
                  className="mac-btn-primary h-8 px-3 text-xs"
                >
                  <Save className="h-3.5 w-3.5" />
                  保存
                </button>
              )}
              {prdSaveStatus === "saving" && (
                <span className="inline-flex items-center gap-1 px-2 text-xs text-[#71717a]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  保存中…
                </span>
              )}
              {prdSaveStatus === "saved" && (
                <span className="inline-flex items-center gap-1 px-2 text-xs font-medium text-emerald-700">
                  <Check className="h-3.5 w-3.5" />
                  已保存
                </span>
              )}

              {onGateReviewPrd && prdGateRounds.length === 0 && (
                <div className="group/gate-tip relative">
                  <button
                    type="button"
                    onClick={() => {
                      if (prdSaveStatus === "dirty") onSavePrdNow?.();
                      onGateReviewPrd();
                    }}
                    disabled={!hasPrd || Boolean(busy)}
                    aria-describedby="prd-gate-review-tooltip"
                    className="mac-btn-secondary h-8 px-3"
                  >
                    {isGateReviewing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#18181b]" />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5 text-[#18181b]" />
                    )}
                    {isGateReviewing ? "门禁检查中…" : "需求门禁"}
                  </button>
                  <div
                    id="prd-gate-review-tooltip"
                    role="tooltip"
                    className="pointer-events-none absolute right-0 top-full z-40 mt-2 w-72 rounded-xl border border-white/10 bg-[#18181b] px-3 py-2.5 text-left text-[11px] leading-relaxed text-white opacity-0 shadow-[0_12px_32px_rgba(15,23,42,0.28)] transition duration-150 group-hover/gate-tip:opacity-100 group-focus-within/gate-tip:opacity-100"
                  >
                    <p className="font-semibold text-white">需求门禁 · 链式五维审查</p>
                    <p className="mt-1 text-white/80">
                      按 K-15 难易度定级、完整性、清晰度、逻辑深度、可测试性映射率及业务陷阱库审查当前 PRD，输出 P0/P1 清单与门禁结论。
                    </p>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={onGeneratePrd}
                disabled={Boolean(busy)}
                className="mac-btn-secondary h-8 px-3"
              >
                {isGenerating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#18181b]" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 text-[#18181b]" />
                )}
                {isGenerating ? "正在重新生成…" : "重新生成"}
              </button>

              {onToggleArchiveOnComplete && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={archiveOnComplete}
                  aria-label="完结时是否自动沉淀到知识库"
                  onClick={() => onToggleArchiveOnComplete(!archiveOnComplete)}
                  disabled={Boolean(busy)}
                  title={
                    !prdArchiveDir
                      ? "尚未配置 PRD 沉淀目录，点击开启将前往设置"
                      : archiveOnComplete
                        ? `已开启：点击右上角「完结」时自动沉淀至 ${prdArchiveDir}`
                        : "已关闭：本次「完结」不会沉淀到知识库（点击开启）"
                  }
                  className={`mac-btn-secondary h-8 gap-2 px-3 ${
                    archiveOnComplete
                      ? "border-emerald-200 bg-emerald-50/80 text-emerald-900"
                      : ""
                  }`}
                >
                  <BookOpen
                    className={`h-3.5 w-3.5 ${
                      archiveOnComplete ? "text-emerald-700" : "text-[#18181b]"
                    }`}
                  />
                  <span>沉淀知识库</span>
                  <span
                    aria-hidden="true"
                    className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ${
                      archiveOnComplete ? "bg-emerald-600" : "bg-black/20"
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                        archiveOnComplete ? "translate-x-3" : "translate-x-0"
                      }`}
                    />
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={onDownloadMd}
                disabled={!hasPrd || Boolean(busy)}
                className="mac-btn-secondary h-8 px-3"
              >
                <Download className="h-3.5 w-3.5 text-[#18181b]" />
                导出 .md
              </button>

              {onImportDingtalk && (
                <button
                  type="button"
                  onClick={onImportDingtalk}
                  disabled={!hasPrd || Boolean(busy) || importingDingtalk}
                  title={
                    dingtalkMcpConfigured
                      ? "通过已配置的钉钉文档 MCP 将最终 PRD 导入至钉钉"
                      : "尚未配置钉钉文档 MCP，点击前往设置"
                  }
                  className="mac-btn-secondary h-8 px-3"
                >
                  {importingDingtalk ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#18181b]" />
                  ) : (
                    <FileUp className="h-3.5 w-3.5 text-[#18181b]" />
                  )}
                  {importingDingtalk ? "正在导入钉钉…" : "导入钉钉"}
                </button>
              )}
            </div>
          </div>

          {dingtalkImportResult && (
            <div
              className={`mt-3 rounded-[10px] border px-3.5 py-2 text-xs ${
                dingtalkImportResult.ok
                  ? "border-emerald-200 bg-emerald-50/90 text-emerald-800"
                  : "border-red-200 bg-red-50/90 text-red-700"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 flex-1 break-words">
                  {dingtalkImportResult.ok ? "已上传成功" : dingtalkImportResult.message}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  {dingtalkImportResult.url && (
                    <a
                      href={dingtalkImportResult.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-medium text-emerald-800 transition hover:bg-emerald-50"
                    >
                      打开钉钉文档
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {onDismissDingtalkResult && (
                    <button
                      type="button"
                      onClick={onDismissDingtalkResult}
                      className="text-[11px] opacity-70 transition hover:opacity-100"
                    >
                      关闭
                    </button>
                  )}
                </div>
              </div>

              {dingtalkImportResult.pendingAttachments &&
                dingtalkImportResult.pendingAttachments.length > 0 && (
                  <div className="mt-2 border-t border-emerald-200/70 pt-2 text-[11px] text-emerald-900">
                    <div className="font-medium">
                      待手动拖入附件清单（已转为纯文本并在对应位置预留空段）：
                    </div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {dingtalkImportResult.pendingAttachments.map((att, idx) => (
                        <li key={`${att.path}-${idx}`}>
                          <span className="font-medium">{att.label}</span>
                          <span className="opacity-75">
                            （路径：{att.path} · 位置：{att.location}）
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

              {dingtalkImportResult.warnings && dingtalkImportResult.warnings.length > 0 && (
                <div className="mt-1.5 border-t border-emerald-200/70 pt-1.5 text-[11px] text-amber-800">
                  {dingtalkImportResult.warnings.map((w, idx) => (
                    <div key={idx}>• {w}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Collapsible image markers manager bar (entire row clickable) */}
          {availableMarkers.length > 0 && (
            <div className="mac-subcard mt-4 overflow-hidden">
              <button
                type="button"
                onClick={() => setMarkersOpen((prev) => !prev)}
                aria-expanded={markersOpen}
                className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-left transition hover:bg-white/45"
              >
                <div className="flex items-center gap-2 text-xs text-[#3f3f46]">
                  <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#18181b]" />
                  <span>
                    配图状态：已自动嵌入{" "}
                    <strong className="font-semibold text-[#18181b]">
                      {embeddedCount}/{availableMarkers.length}
                    </strong>{" "}
                    张
                  </span>
                  {embeddedCount < availableMarkers.length && (
                    <span className="hidden text-[11px] text-[#71717a] sm:inline">
                      （未在正文中引用的配图导出时会自动附在文末）
                    </span>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 rounded-[8px] border border-black/[0.08] bg-white/60 px-3 py-1 text-[11px] font-medium text-[#3f3f46]">
                  {markersOpen ? (
                    <>
                      收起
                      <ChevronUp className="h-3.5 w-3.5" />
                    </>
                  ) : (
                    <>
                      管理配图
                      <ChevronDown className="h-3.5 w-3.5" />
                    </>
                  )}
                </span>
              </button>

              {markersOpen && (
                <div className="border-t border-black/[0.06] bg-white/45 p-3.5">
                  <div className="flex flex-wrap gap-3">
                    {availableMarkers.map((marker) => {
                      const embedded = embeddedSet.has(marker.id);
                      const insertedNow = justInsertedId === marker.id;
                      return (
                        <div
                          key={marker.id}
                          className="group/card flex w-[200px] shrink-0 flex-col overflow-hidden rounded-[10px] border border-black/[0.08] bg-white/80 transition hover:border-black/[0.16] hover:bg-white"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenMarkerPreview(marker)}
                            className="group relative flex h-28 w-full cursor-zoom-in items-center justify-center overflow-hidden bg-[#f8f9fb]/90 p-2.5"
                            title={`点击查看大图：${marker.label}`}
                          >
                            {marker.src ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={marker.src}
                                alt={marker.label}
                                className="h-full w-full object-contain transition duration-200 group-hover:scale-[1.03]"
                              />
                            ) : (
                              <div className="flex flex-col items-center gap-1 text-xs font-medium text-[#52525b]">
                                <GitBranch className="h-5 w-5 text-[#18181b]" />
                                <span>点击查看流程图</span>
                              </div>
                            )}
                            <span className="pointer-events-none absolute right-2 bottom-2 inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#18181b]/70 text-white opacity-0 transition group-hover:opacity-100">
                              <Eye className="h-3.5 w-3.5" />
                            </span>
                          </button>

                          <div className="flex items-center justify-between gap-2 border-t border-black/[0.05] px-3 py-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                  embedded ? "bg-emerald-500" : "bg-amber-500"
                                }`}
                                aria-hidden="true"
                              />
                              <span
                                className="truncate text-xs font-medium text-[#18181b]"
                                title={marker.label}
                              >
                                {marker.label}
                              </span>
                            </div>

                            {insertedNow ? (
                              <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-emerald-700">
                                <Check className="h-3 w-3" />
                                已插入
                              </span>
                            ) : embedded ? (
                              <div className="flex shrink-0 items-center gap-1">
                                <span className="text-[11px] text-[#71717a]">已嵌入</span>
                                <button
                                  type="button"
                                  onClick={() => handleInsertMarkerAtCursor(marker)}
                                  disabled={Boolean(busy)}
                                  title="再次插入到源码光标处"
                                  aria-label={`再次插入 ${marker.label}`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#71717a] opacity-0 transition hover:bg-black/[0.06] hover:text-[#18181b] group-hover/card:opacity-100 focus:opacity-100 disabled:opacity-30"
                                >
                                  <ImagePlus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleInsertMarkerAtCursor(marker)}
                                disabled={Boolean(busy)}
                                className="mac-btn-accent shrink-0 px-2.5 py-1 text-[11px]"
                              >
                                <ImagePlus className="h-3 w-3" />
                                插入
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Multi-round PRD chain gate review panel (/prd-chain-review) */}
          {onGateReviewPrd && (
            <PrdReviewPanel
              variant="gate"
              rounds={prdGateRounds}
              isReviewing={isGateReviewing}
              elapsedMs={gateElapsedMs}
              outputChars={gateOutputChars}
              onCancel={onCancelGenerate}
              disabled={!hasPrd || Boolean(busy)}
              activeIssueId={activeIssueId}
              locateNotice={locateNotice}
              applyingIssueId={applyingGateIssueId}
              generatingOptionsIssueId={generatingOptionsIssueId}
              undoableIssueIds={undoableGateIssueIds}
              onRunReview={() => {
                if (prdSaveStatus === "dirty") onSavePrdNow?.();
                onGateReviewPrd();
              }}
              onLocateIssue={handleLocateIssue}
              onToggleIssueResolved={(roundNumber, issueId) =>
                onToggleGateIssueResolved?.(roundNumber, issueId)
              }
              onGenerateFixOptions={onGenerateGateFixOptions}
              onApplyFix={onApplyGateFix}
              onApplyCustomFix={onApplyCustomGateFix}
              onUndoFix={onUndoGateFix}
            />
          )}

          {/* Body: Rich Preview or Markdown Source */}
          <div
            className="mt-4 flex-1"
            style={previewFullscreen ? { zIndex: 50 } : undefined}
          >
            {viewMode === "preview" ? (
              <div
                className={`flex flex-col overflow-hidden rounded-2xl border border-black/[0.08] bg-white/85 shadow-[inset_0_1px_2px_rgba(15,23,42,0.03)] ${
                  isExpanded ? "h-[72vh] min-h-[60vh]" : "h-[64vh] min-h-[420px]"
                }`}
              >
                <PrdPreview
                  markdown={prdMarkdown}
                  markers={availableMarkers}
                  onPreviewImage={handlePreviewImage}
                  editable={!busy}
                  onChange={onPrdChange}
                  onCommit={(nextMarkdown) => onSavePrdNow?.(nextMarkdown)}
                  onUploadImages={onUploadPrdImages}
                  focusRequest={focusRequest}
                  onFocusHandled={handleFocusHandled}
                  onFullscreenChange={setPreviewFullscreen}
                />
              </div>
            ) : (
              <textarea
                ref={textareaRef}
                rows={isExpanded ? 30 : 22}
                value={prdMarkdown}
                readOnly={Boolean(busy)}
                onChange={(event) => {
                  cursorSelectionRef.current = {
                    start: event.target.selectionStart ?? event.target.value.length,
                    end: event.target.selectionEnd ?? event.target.value.length,
                  };
                  onPrdChange(event.target.value);
                }}
                onSelect={recordCursorPosition}
                onClick={recordCursorPosition}
                onKeyUp={recordCursorPosition}
                onBlur={() => {
                  if (prdSaveStatus === "dirty") onSavePrdNow?.();
                }}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
                    event.preventDefault();
                    onSavePrdNow?.();
                  }
                }}
                placeholder="在这里编辑 PRD Markdown 正文..."
                className="mac-input w-full p-4 font-mono text-[13px] leading-relaxed"
              />
            )}
          </div>
        </section>
      )}
    </div>
  );
}
