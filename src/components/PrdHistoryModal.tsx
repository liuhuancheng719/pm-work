"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Eye,
  FileText,
  History,
  Loader2,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { PrdPreview } from "@/components/PrdPreview";
import { readImageFileAsDataUrl } from "@/lib/prd-image-upload";
import { exportPrdMarkdownWithInlineImages } from "@/lib/prd-markdown-export";
import type { AvailableMarker, PrdHistoryMeta, PrdHistoryRecord } from "@/types/workbench";

export interface PrdHistoryModalProps {
  open: boolean;
  items: PrdHistoryMeta[];
  loadingList: boolean;
  blockEscape?: boolean;
  busy?: boolean;
  onClose: () => void;
  onRefresh: () => void;
  onUpdated?: (meta: PrdHistoryMeta, prdMarkdown: string) => void;
  onDeleted: (id: string) => void;
  onLoadToWorkbench?: (record: PrdHistoryRecord) => void;
  onPreviewImage: (img: { src: string; title: string; token: string }) => void;
}

type DocViewMode = "preview" | "source";
type SaveState = "idle" | "dirty" | "saving" | "saved";

const PAGE_SIZE = 6;

function extractTitleFromMarkdown(markdown: string, fallback: string): string {
  const match = markdown.match(/^#\s+(.+)$/m);
  const extracted = match?.[1]?.replace(/[*_`~]/g, "").trim();
  return extracted ? extracted.slice(0, 120) : fallback;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function PrdHistoryModal({
  open,
  items,
  loadingList,
  blockEscape = false,
  busy = false,
  onClose,
  onRefresh,
  onUpdated,
  onDeleted,
  onLoadToWorkbench,
  onPreviewImage,
}: PrdHistoryModalProps) {
  const [activeRecord, setActiveRecord] = useState<PrdHistoryRecord | null>(null);
  const activeMarkersRef = useRef<AvailableMarker[]>([]);
  activeMarkersRef.current = activeRecord?.markers ?? [];
  const [draftTitle, setDraftTitle] = useState("");
  const [draftMarkdown, setDraftMarkdown] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<DocViewMode>("preview");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);

  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = items.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  useEffect(() => {
    if (!open) {
      setActiveRecord(null);
      setDraftTitle("");
      setDraftMarkdown("");
      setSaveState("idle");
      setLoadingDetailId(null);
      setConfirmDeleteId(null);
      setViewMode("preview");
      setCopied(false);
      setError("");
      setPage(1);
      return;
    }
    onRefresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function handleUploadHistoryImages(files: File[]): Promise<AvailableMarker[]> {
    if (!activeRecord) return [];
    const imageFiles = files.filter((f) => f.type.startsWith("image/"));
    if (imageFiles.length === 0) return [];

    let maxFigure = 0;
    for (const m of activeMarkersRef.current) {
      const match = /^ref-(\d+)$/.exec(m.id);
      if (match) {
        const n = Number.parseInt(match[1], 10);
        if (Number.isFinite(n) && n > maxFigure) maxFigure = n;
      }
    }
    for (const match of draftMarkdown.matchAll(/\{\{\s*IMAGE\s*:\s*ref-(\d+)\s*\}\}/g)) {
      const n = Number.parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxFigure) maxFigure = n;
    }

    const added: AvailableMarker[] = [];
    for (const file of imageFiles) {
      const dataUrl = await readImageFileAsDataUrl(file).catch(() => "");
      if (!dataUrl) continue;
      maxFigure += 1;
      added.push({
        id: `ref-${maxFigure}`,
        label: file.name
          ? `参考截图 ${maxFigure}（${file.name.replace(/\.[^.]+$/, "").slice(0, 24)}）`
          : `参考截图 ${maxFigure}`,
        src: dataUrl,
      });
    }
    if (added.length === 0) return [];

    const nextMarkers = [...activeMarkersRef.current, ...added];
    activeMarkersRef.current = nextMarkers;
    setActiveRecord((prev) => (prev ? { ...prev, markers: nextMarkers } : prev));
    return added;
  }

  async function persistChanges(
    markdownToSave: string,
    titleOverride?: string
  ): Promise<boolean> {
    if (!activeRecord) return true;
    if (!markdownToSave.trim()) {
      setError("PRD 文档内容不能为空");
      return false;
    }

    const trimmedDraftTitle = (titleOverride ?? draftTitle).trim();
    const nextTitle =
      trimmedDraftTitle && trimmedDraftTitle !== activeRecord.title
        ? trimmedDraftTitle.slice(0, 120)
        : markdownToSave !== activeRecord.prdMarkdown
          ? extractTitleFromMarkdown(markdownToSave, activeRecord.title)
          : activeRecord.title;
    if (
      markdownToSave === activeRecord.prdMarkdown &&
      nextTitle === activeRecord.title
    ) {
      setSaveState("idle");
      return true;
    }

    setSaveState("saving");
    setError("");
    try {
      const res = await fetch("/api/history", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: activeRecord.id,
          title: nextTitle,
          prdMarkdown: markdownToSave,
          markers: activeMarkersRef.current,
        }),
      });
      const json = (await res.json()) as { meta?: PrdHistoryMeta; error?: string };
      if (!res.ok || !json.meta) {
        throw new Error(json.error || "保存文档失败");
      }
      const updatedMeta = json.meta;
      setActiveRecord((prev) =>
        prev && prev.id === updatedMeta.id
          ? {
              ...prev,
              title: updatedMeta.title,
              updatedAt: updatedMeta.updatedAt,
              ...(updatedMeta.completedAt ? { completedAt: updatedMeta.completedAt } : {}),
              prdMarkdown: markdownToSave,
            }
          : prev
      );
      setDraftTitle(updatedMeta.title);
      setSaveState("saved");
      onUpdated?.(updatedMeta, markdownToSave);
      return true;
    } catch (err) {
      setSaveState("dirty");
      setError(err instanceof Error ? err.message : "保存文档失败");
      return false;
    }
  }

  useEffect(() => {
    if (!open || !activeRecord || saveState !== "dirty") return;
    const timer = window.setTimeout(() => {
      void persistChanges(draftMarkdown, draftTitle);
    }, 800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeRecord?.id, draftMarkdown, draftTitle, saveState]);

  async function handleBackToList() {
    if (saveState === "dirty") {
      await persistChanges(draftMarkdown, draftTitle);
    }
    setActiveRecord(null);
    setDraftTitle("");
    setDraftMarkdown("");
    setSaveState("idle");
    setConfirmDeleteId(null);
    setError("");
  }

  async function handleCloseModal() {
    if (saveState === "dirty") {
      await persistChanges(draftMarkdown);
    }
    onClose();
  }

  async function handleLoadActiveToWorkbench() {
    if (!activeRecord || !onLoadToWorkbench || busy) return;
    if (saveState === "dirty") {
      const ok = await persistChanges(draftMarkdown);
      if (!ok) return;
    }
    onLoadToWorkbench({
      ...activeRecord,
      markers: activeMarkersRef.current,
      prdMarkdown: draftMarkdown,
      ...(activeRecord.snapshot
        ? {
            snapshot: {
              ...activeRecord.snapshot,
              prdMarkdown: draftMarkdown,
            },
          }
        : {}),
    });
  }

  useEffect(() => {
    if (!open || blockEscape) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (activeRecord) {
        void handleBackToList();
      } else {
        void handleCloseModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, blockEscape, activeRecord, saveState, draftMarkdown]);

  if (!open) return null;

  async function handleOpenRecord(id: string) {
    setLoadingDetailId(id);
    setConfirmDeleteId(null);
    setError("");
    try {
      const res = await fetch(`/api/history/${encodeURIComponent(id)}`);
      const json = (await res.json()) as { record?: PrdHistoryRecord; error?: string };
      if (!res.ok || !json.record) {
        throw new Error(json.error || "加载文档失败");
      }
      setActiveRecord(json.record);
      setDraftTitle(json.record.title);
      setDraftMarkdown(json.record.prdMarkdown);
      setSaveState("idle");
      setViewMode("preview");
      setCopied(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载文档失败");
    } finally {
      setLoadingDetailId(null);
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    setError("");
    try {
      const res = await fetch(`/api/history/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        throw new Error(json?.error || "删除失败");
      }
      if (activeRecord?.id === id) {
        setActiveRecord(null);
      }
      setConfirmDeleteId(null);
      onDeleted(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleCopyMarkdown() {
    if (!activeRecord) return;
    try {
      await navigator.clipboard.writeText(draftMarkdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("无法写入剪贴板，请切换到源码视图手动复制");
    }
  }

  async function handleDownloadMd() {
    if (!activeRecord) return;
    const markdown = await exportPrdMarkdownWithInlineImages(draftMarkdown, activeRecord.markers);
    const file = new Blob([markdown], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${activeRecord.title || "PRD"}.md`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-md"
      onClick={() => void handleCloseModal()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={activeRecord ? activeRecord.title : "历史需求文档"}
        className={`mac-modal flex flex-col overflow-hidden transition-all ${
          activeRecord
            ? "h-[min(86vh,820px)] w-full max-w-5xl"
            : "h-[min(560px,78vh)] w-full max-w-2xl"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.08] px-5 py-3.5">
          {activeRecord ? (
            <>
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleBackToList()}
                  className="mac-btn-subtle shrink-0 px-2.5 py-1.5 text-xs"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  返回列表
                </button>
                <input
                  type="text"
                  maxLength={120}
                  value={draftTitle}
                  aria-label="编辑文档标题"
                  title="点击直接修改标题"
                  onChange={(e) => {
                    const next = e.target.value;
                    setDraftTitle(next);
                    const unchanged =
                      next.trim() === activeRecord.title &&
                      draftMarkdown === activeRecord.prdMarkdown;
                    setSaveState(unchanged ? "idle" : "dirty");
                  }}
                  onBlur={() => {
                    if (draftTitle.trim() && draftTitle.trim() !== activeRecord.title) {
                      void persistChanges(draftMarkdown, draftTitle);
                    } else if (!draftTitle.trim()) {
                      setDraftTitle(activeRecord.title);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.currentTarget.blur();
                    } else if (e.key === "Escape") {
                      e.stopPropagation();
                      setDraftTitle(activeRecord.title);
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="输入文档标题"
                  className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-[#18181b] transition hover:border-black/[0.1] hover:bg-white/60 focus:border-[#007aff]/40 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {saveState === "dirty" && (
                  <button
                    type="button"
                    onClick={() => void persistChanges(draftMarkdown)}
                    className="mac-btn-primary h-8 px-2.5 text-xs"
                  >
                    <Save className="h-3.5 w-3.5" />
                    保存
                  </button>
                )}
                {saveState === "saving" && (
                  <span className="inline-flex items-center gap-1 px-2 text-xs text-[#71717a]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    保存中…
                  </span>
                )}
                {saveState === "saved" && (
                  <span className="inline-flex items-center gap-1 px-2 text-xs font-medium text-emerald-700">
                    <Check className="h-3.5 w-3.5" />
                    已保存
                  </span>
                )}

                <div className="mac-segmented" role="tablist" aria-label="历史文档视图">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === "preview"}
                    onClick={() => {
                      if (saveState === "dirty") void persistChanges(draftMarkdown);
                      setViewMode("preview");
                    }}
                    className={`inline-flex items-center gap-1 ${
                      viewMode === "preview"
                        ? "mac-segmented-item-active"
                        : "mac-segmented-item"
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    预览
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === "source"}
                    onClick={() => setViewMode("source")}
                    className={`inline-flex items-center gap-1 ${
                      viewMode === "source"
                        ? "mac-segmented-item-active"
                        : "mac-segmented-item"
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    编辑源码
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyMarkdown()}
                  className="mac-btn-secondary h-8 px-2.5 text-xs"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? "已复制" : "复制"}
                </button>

                <button
                  type="button"
                  onClick={handleDownloadMd}
                  className="mac-btn-secondary h-8 px-2.5 text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  导出 .md
                </button>

                {onLoadToWorkbench && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleLoadActiveToWorkbench()}
                    title={
                      activeRecord.hasSnapshot
                        ? "恢复该需求的原始描述、澄清问答、流程图、交互原型与 PRD 到工作台继续迭代"
                        : "将该历史 PRD 载入工作台第 4 步继续审查、修改或导出"
                    }
                    className="mac-btn-primary h-8 px-3 text-xs"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5" />
                    重新修改
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleCloseModal()}
                  className="mac-btn-icon p-1.5"
                  aria-label="关闭弹窗"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[#18181b]" />
                <h2 className="text-sm font-semibold text-[#18181b]">历史需求文档</h2>
                <span className="rounded-full border border-black/[0.08] bg-white/70 px-2 py-0.5 text-[11px] font-medium text-[#52525b]">
                  {items.length}
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="mac-btn-icon p-1.5"
                aria-label="关闭弹窗"
              >
                <X className="h-4 w-4" />
              </button>
            </>
          )}
        </div>

        {error && (
          <div className="border-b border-red-200 bg-red-50/90 px-5 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        {/* Body */}
        {activeRecord ? (
          <div
            className={
              viewMode === "preview"
                ? "flex flex-1 flex-col overflow-hidden bg-white/85"
                : "flex flex-1 flex-col overflow-y-auto bg-white/75 p-5 sm:p-8"
            }
          >
            {viewMode === "preview" ? (
              <PrdPreview
                markdown={draftMarkdown}
                markers={activeRecord.markers}
                onPreviewImage={onPreviewImage}
                editable
                onChange={(next) => {
                  setDraftMarkdown(next);
                  setSaveState(next === activeRecord.prdMarkdown ? "idle" : "dirty");
                }}
                onCommit={(next) => {
                  setDraftMarkdown(next);
                  if (next !== activeRecord.prdMarkdown) {
                    void persistChanges(next);
                  }
                }}
                onUploadImages={handleUploadHistoryImages}
              />
            ) : (
              <textarea
                value={draftMarkdown}
                onChange={(e) => {
                  const next = e.target.value;
                  setDraftMarkdown(next);
                  setSaveState(next === activeRecord.prdMarkdown ? "idle" : "dirty");
                }}
                onBlur={() => {
                  if (saveState === "dirty") void persistChanges(draftMarkdown);
                }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                    e.preventDefault();
                    void persistChanges(draftMarkdown);
                  }
                }}
                placeholder="在这里编辑 PRD Markdown 正文..."
                className="mac-input min-h-[420px] w-full flex-1 resize-none p-4 font-mono text-[13px] leading-relaxed text-[#18181b]"
              />
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            {loadingList && items.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-16 text-sm text-[#52525b]">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在加载历史记录…
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-black/[0.05] text-[#71717a]">
                  <FileText className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-medium text-[#18181b]">暂无历史需求文档</p>
                <p className="mt-1 text-xs text-[#71717a]">
                  生成 PRD 文档后将自动收录到这里，方便随时查看
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {pageItems.map((item) => {
                  const isLoadingThis = loadingDetailId === item.id;
                  const isDeletingThis = deletingId === item.id;
                  const isConfirming = confirmDeleteId === item.id;

                  return (
                    <li
                      key={item.id}
                      className="group flex items-center justify-between gap-3 rounded-xl border border-black/[0.07] bg-white/75 px-3.5 py-2.5 transition hover:border-black/[0.16] hover:bg-white"
                    >
                      <button
                        type="button"
                        onClick={() => void handleOpenRecord(item.id)}
                        disabled={Boolean(loadingDetailId || deletingId)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-60"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#18181b]/[0.06] text-[#18181b]">
                          {isLoadingThis ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <FileText className="h-4 w-4" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium text-[#18181b]">
                              {item.title}
                            </span>
                            {item.completed && (
                              <span className="shrink-0 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                已完结
                              </span>
                            )}
                            {item.hasSnapshot && (
                              <span className="shrink-0 rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">
                                含全流程上下文
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#71717a]">
                            {formatTime(item.completedAt || item.updatedAt)}
                          </div>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isConfirming ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleDelete(item.id)}
                              disabled={isDeletingThis}
                              className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-red-700 disabled:opacity-50"
                            >
                              {isDeletingThis && (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              )}
                              确认删除
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              disabled={isDeletingThis}
                              className="mac-btn-subtle px-2 py-1 text-xs"
                            >
                              取消
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            disabled={Boolean(deletingId)}
                            aria-label={`删除 ${item.title}`}
                            title="删除"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#71717a] transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* Fixed Pagination Footer (List View Only) */}
        {!activeRecord && totalPages > 1 && (
          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-black/[0.08] bg-white/50 px-5 py-2.5 text-xs text-[#52525b]">
            <span>
              共 {items.length} 条 · 第 {safePage} / {totalPages} 页
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteId(null);
                  setPage((p) => Math.max(1, p - 1));
                }}
                disabled={safePage <= 1}
                className="mac-btn-secondary h-7 px-2.5 text-xs disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                上一页
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteId(null);
                  setPage((p) => Math.min(totalPages, p + 1));
                }}
                disabled={safePage >= totalPages}
                className="mac-btn-secondary h-7 px-2.5 text-xs disabled:opacity-40"
              >
                下一页
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
