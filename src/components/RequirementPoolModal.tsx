"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Loader2,
  PauseCircle,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { RequirementPoolMeta, WorkflowStep } from "@/types/workbench";

export interface RequirementPoolModalProps {
  open: boolean;
  items: RequirementPoolMeta[];
  loadingList: boolean;
  activePoolId: string;
  hasUnsuspendedWork: boolean;
  currentWorkLabel: string;
  busy: boolean;
  onClose: () => void;
  onRefresh: () => void;
  onCreated: (meta: RequirementPoolMeta) => void;
  onDeleted: (id: string) => void;
  onLoadItem: (
    item: RequirementPoolMeta,
    mode: "direct" | "suspend-first" | "overwrite"
  ) => Promise<void>;
}

const STEP_LABELS: Record<WorkflowStep, string> = {
  1: "需求澄清",
  2: "业务流程图",
  3: "交互原型",
  4: "PRD 文档",
};

const PAGE_SIZE = 6;

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function RequirementPoolModal({
  open,
  items,
  loadingList,
  activePoolId,
  hasUnsuspendedWork,
  currentWorkLabel,
  busy,
  onClose,
  onRefresh,
  onCreated,
  onDeleted,
  onLoadItem,
}: RequirementPoolModalProps) {
  const [newTitle, setNewTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [conflictTarget, setConflictTarget] = useState<RequirementPoolMeta | null>(null);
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
      setNewTitle("");
      setConfirmDeleteId(null);
      setConflictTarget(null);
      setLoadingId(null);
      setError("");
      setPage(1);
      return;
    }
    onRefresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (conflictTarget) {
        setConflictTarget(null);
      } else if (!loadingId && !adding) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, conflictTarget, loadingId, adding, onClose]);

  if (!open) return null;

  async function handleAddPending(e: React.FormEvent) {
    e.preventDefault();
    const clean = newTitle.trim();
    if (!clean || adding) return;
    setAdding(true);
    setError("");
    try {
      const res = await fetch("/api/pool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: clean, status: "pending" }),
      });
      const json = (await res.json()) as { meta?: RequirementPoolMeta; error?: string };
      if (!res.ok || !json.meta) {
        throw new Error(json.error || "添加失败");
      }
      setNewTitle("");
      setPage(1);
      onCreated(json.meta);
    } catch (err) {
      setError(err instanceof Error ? err.message : "添加失败");
    } finally {
      setAdding(false);
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    setError("");
    try {
      const res = await fetch(`/api/pool/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        throw new Error(json?.error || "删除失败");
      }
      setConfirmDeleteId(null);
      onDeleted(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    } finally {
      setDeletingId(null);
    }
  }

  async function executeLoad(
    item: RequirementPoolMeta,
    mode: "direct" | "suspend-first" | "overwrite"
  ) {
    setLoadingId(item.id);
    setError("");
    try {
      await onLoadItem(item, mode);
      setConflictTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取需求失败");
    } finally {
      setLoadingId(null);
    }
  }

  function handleClickLoad(item: RequirementPoolMeta) {
    if (busy || loadingId || deletingId) return;
    setConfirmDeleteId(null);
    setError("");
    if (hasUnsuspendedWork) {
      setConflictTarget(item);
      return;
    }
    void executeLoad(item, "direct");
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-md"
      onClick={() => {
        if (!loadingId && !adding) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="需求池"
        className="mac-modal relative flex h-[min(600px,80vh)] w-full max-w-2xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-black/[0.08] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Inbox className="h-4 w-4 text-[#18181b]" />
            <h2 className="text-sm font-semibold text-[#18181b]">需求池</h2>
            <span className="rounded-full border border-black/[0.08] bg-white/70 px-2 py-0.5 text-[11px] font-medium text-[#52525b]">
              {items.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(loadingId || adding)}
            className="mac-btn-icon p-1.5 disabled:opacity-40"
            aria-label="关闭需求池"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick Add Pending Requirement */}
        <form
          onSubmit={(e) => void handleAddPending(e)}
          className="flex items-center gap-2 border-b border-black/[0.06] bg-white/40 px-5 py-3"
        >
          <input
            type="text"
            maxLength={80}
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            disabled={adding || Boolean(loadingId)}
            placeholder="快速新增待开始需求，仅需输入需求标题…"
            className="mac-input min-w-0 flex-1 px-3.5 py-2 text-xs text-[#18181b]"
          />
          <button
            type="submit"
            disabled={!newTitle.trim() || adding || Boolean(loadingId)}
            className="mac-btn-primary shrink-0 px-3.5 py-2 text-xs"
          >
            {adding ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            新增
          </button>
        </form>

        {error && (
          <div className="border-b border-red-200 bg-red-50/90 px-5 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        {/* List Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {loadingList && items.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-[#52525b]">
              <Loader2 className="h-4 w-4 animate-spin" />
              正在加载需求池…
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-black/[0.05] text-[#71717a]">
                <Inbox className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-medium text-[#18181b]">需求池为空</p>
              <p className="mt-1 text-xs text-[#71717a]">
                可在上方直接添加待开始需求，或在工作台随时点击「挂起」暂存当前进度
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {pageItems.map((item) => {
                const isActive = item.id === activePoolId;
                const isLoadingThis = loadingId === item.id;
                const isDeletingThis = deletingId === item.id;
                const isConfirming = confirmDeleteId === item.id;

                return (
                  <li
                    key={item.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition ${
                      isActive
                        ? "border-black/[0.18] bg-white shadow-[0_4px_14px_rgba(15,23,42,0.05)]"
                        : "border-black/[0.07] bg-white/75 hover:border-black/[0.15] hover:bg-white"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-[#18181b]">
                          {item.title}
                        </span>
                        <span
                          className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                            item.status === "suspended"
                              ? "border border-amber-500/30 bg-amber-500/10 text-amber-800"
                              : "border border-black/[0.08] bg-black/[0.04] text-[#52525b]"
                          }`}
                        >
                          {item.status === "suspended" ? "挂起" : "待开始"}
                        </span>
                        {item.source === "mcp" && (
                          <span className="inline-flex shrink-0 items-center rounded-md border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[11px] font-medium text-sky-800">
                            MCP
                          </span>
                        )}
                        {isActive && (
                          <span className="inline-flex shrink-0 items-center rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800">
                            当前处理中
                          </span>
                        )}
                      </div>
                      {item.contentPreview && (
                        <p className="mt-1 truncate text-xs text-[#52525b]">
                          {item.contentPreview}
                        </p>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#71717a]">
                        {item.status === "suspended" && item.currentStep && (
                          <>
                            <span>
                              进度：步骤 {item.currentStep} · {STEP_LABELS[item.currentStep]}
                            </span>
                            <span>·</span>
                          </>
                        )}
                        <span>{formatTime(item.updatedAt)}</span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleDelete(item.id)}
                            disabled={isDeletingThis}
                            className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-red-700 disabled:opacity-50"
                          >
                            {isDeletingThis && <Loader2 className="h-3 w-3 animate-spin" />}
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
                        <>
                          <button
                            type="button"
                            onClick={() => handleClickLoad(item)}
                            disabled={
                              isActive || Boolean(busy || loadingId || deletingId)
                            }
                            className="mac-btn-secondary h-8 px-3 text-xs disabled:opacity-45"
                          >
                            {isLoadingThis ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ArrowDownToLine className="h-3.5 w-3.5" />
                            )}
                            {isActive ? "已读取" : "读取"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            disabled={Boolean(loadingId || deletingId)}
                            aria-label={`删除 ${item.title}`}
                            title="删除"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#71717a] transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Fixed Pagination Footer */}
        {totalPages > 1 && (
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

        {/* Unsuspended Work Conflict Overlay */}
        {conflictTarget && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/25 p-4 backdrop-blur-sm">
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="pool-conflict-title"
              className="w-full max-w-md rounded-2xl border border-white/90 bg-white/95 p-5 shadow-2xl"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700">
                  <AlertTriangle className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3
                    id="pool-conflict-title"
                    className="text-sm font-semibold text-[#18181b]"
                  >
                    当前需求尚未挂起
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#52525b]">
                    工作台正在推进「{currentWorkLabel}」，未挂起直接读取「
                    {conflictTarget.title}」将覆盖当前内容。是否先将当前需求挂起至需求池？
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setConflictTarget(null)}
                  disabled={Boolean(loadingId)}
                  className="mac-btn-secondary px-3.5 py-2 text-xs"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => void executeLoad(conflictTarget, "overwrite")}
                  disabled={Boolean(loadingId)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-45"
                >
                  直接覆盖
                </button>
                <button
                  type="button"
                  onClick={() => void executeLoad(conflictTarget, "suspend-first")}
                  disabled={Boolean(loadingId)}
                  className="mac-btn-primary px-3.5 py-2 text-xs"
                >
                  {loadingId ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <PauseCircle className="h-3.5 w-3.5" />
                  )}
                  先挂起并读取
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
