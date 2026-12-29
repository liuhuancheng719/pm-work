"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Undo2,
  Wand2,
} from "lucide-react";
import type {
  PrdFixOption,
  PrdReviewIssue,
  PrdReviewRound,
  PrdReviewSeverity,
} from "@/types/workbench";

export interface PrdReviewPanelProps {
  variant?: "standard" | "gate";
  rounds: PrdReviewRound[];
  isReviewing: boolean;
  elapsedMs?: number;
  outputChars?: number;
  onCancel?: () => void;
  disabled: boolean;
  activeIssueId: string | null;
  locateNotice: string;
  applyingIssueId?: string | null;
  generatingOptionsIssueId?: string | null;
  undoableIssueIds?: Set<string>;
  onRunReview: () => void;
  onLocateIssue: (issue: PrdReviewIssue) => void;
  onToggleIssueResolved: (roundNumber: number, issueId: string) => void;
  onGenerateFixOptions?: (roundNumber: number, issue: PrdReviewIssue) => void;
  onApplyFix?: (roundNumber: number, issue: PrdReviewIssue, option: PrdFixOption) => void;
  onApplyCustomFix?: (
    roundNumber: number,
    issue: PrdReviewIssue,
    instruction: string
  ) => void;
  onUndoFix?: (roundNumber: number, issueId: string) => void;
}

const STANDARD_SEVERITY_META: Record<
  PrdReviewSeverity,
  { label: string; badgeClass: string }
> = {
  high: {
    label: "必改",
    badgeClass: "border-red-200 bg-red-50 text-red-700",
  },
  medium: {
    label: "建议",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-700",
  },
  low: {
    label: "细节",
    badgeClass: "border-black/[0.08] bg-black/[0.04] text-[#52525b]",
  },
};

const GATE_SEVERITY_META: Record<
  PrdReviewSeverity,
  { label: string; badgeClass: string }
> = {
  high: {
    label: "P0 阻塞",
    badgeClass: "border-red-200 bg-red-50 text-red-700",
  },
  medium: {
    label: "P1 建议",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-700",
  },
  low: {
    label: "细节",
    badgeClass: "border-black/[0.08] bg-black/[0.04] text-[#52525b]",
  },
};

export function PrdReviewPanel({
  variant = "standard",
  rounds,
  isReviewing,
  elapsedMs,
  outputChars,
  onCancel,
  disabled,
  activeIssueId,
  locateNotice,
  applyingIssueId = null,
  generatingOptionsIssueId = null,
  undoableIssueIds,
  onRunReview,
  onLocateIssue,
  onToggleIssueResolved,
  onGenerateFixOptions,
  onApplyFix,
  onApplyCustomFix,
  onUndoFix,
}: PrdReviewPanelProps) {
  const [open, setOpen] = useState(true);
  const [selectedRoundIdx, setSelectedRoundIdx] = useState<number>(
    Math.max(0, rounds.length - 1)
  );
  const [severityFilter, setSeverityFilter] = useState<PrdReviewSeverity>("high");
  const [customDrafts, setCustomDrafts] = useState<Record<string, string>>({});
  const [optionDrafts, setOptionDrafts] = useState<Record<string, string>>({});

  function pickDefaultSeverity(round: PrdReviewRound | undefined): PrdReviewSeverity {
    if (!round) return "high";
    if (round.issues.some((i) => i.severity === "high")) return "high";
    if (round.issues.some((i) => i.severity === "medium")) return "medium";
    return "low";
  }

  useEffect(() => {
    if (rounds.length > 0) {
      const latestIdx = rounds.length - 1;
      setSelectedRoundIdx(latestIdx);
      setSeverityFilter(pickDefaultSeverity(rounds[latestIdx]));
      setOpen(true);
    }
  }, [rounds.length]);

  useEffect(() => {
    if (isReviewing) setOpen(true);
  }, [isReviewing]);

  if (!rounds.length && !isReviewing) return null;

  const isGate = variant === "gate";
  const severityMeta = isGate ? GATE_SEVERITY_META : STANDARD_SEVERITY_META;
  const activeRound = rounds[selectedRoundIdx] ?? rounds[rounds.length - 1] ?? null;
  const isLatestRound = activeRound ? activeRound.round === rounds.length : true;
  const unresolvedCount = activeRound
    ? activeRound.issues.filter((item) => !item.resolved).length
    : 0;
  const totalCount = activeRound?.issues.length ?? 0;
  const issueCounts = {
    high: activeRound?.issues.filter((i) => i.severity === "high").length ?? 0,
    medium: activeRound?.issues.filter((i) => i.severity === "medium").length ?? 0,
    low: activeRound?.issues.filter((i) => i.severity === "low").length ?? 0,
  };
  const filteredIssues = activeRound
    ? isGate
      ? activeRound.issues.filter((item) => item.severity === severityFilter)
      : activeRound.issues
    : [];
  const HeaderIcon = isGate ? ShieldCheck : Sparkles;

  const panelShellClass =
    isGate && !isReviewing && activeRound
      ? activeRound.passed
        ? "border-emerald-200/90 bg-emerald-50/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),0_2px_10px_rgba(16,185,129,0.06)]"
        : "border-red-200/90 bg-red-50/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),0_2px_10px_rgba(239,68,68,0.06)]"
      : "border-black/[0.10] bg-[#e9ecf1]/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),0_2px_10px_rgba(15,23,42,0.05)]";

  const panelBodyClass =
    isGate && !isReviewing && activeRound
      ? activeRound.passed
        ? "border-emerald-200/60 bg-emerald-50/45"
        : "border-red-200/60 bg-red-50/40"
      : "border-black/[0.08] bg-[#eef0f5]/95";

  return (
    <div className={`mt-4 overflow-hidden rounded-[12px] border ${panelShellClass}`}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <HeaderIcon className="h-4 w-4 shrink-0 text-[#18181b]" />
          <span className="font-semibold text-[#18181b]">
            {isGate
              ? isReviewing
                ? `需求门禁 · 正在第 ${rounds.length + 1} 轮核验`
                : `需求门禁 · 第 ${activeRound?.round ?? 1} 轮核验`
              : isReviewing
                ? `AI 审查 · 正在第 ${rounds.length + 1} 轮核对`
                : `AI 审查 · 第 ${activeRound?.round ?? 1} 轮核对`}
          </span>

          {isReviewing ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/[0.05] px-2.5 py-0.5 text-[11px] text-[#52525b]">
              <Loader2 className="h-3 w-3 animate-spin" />
              {isGate
                ? "按 K-15 定级与五维门禁清单核验中…"
                : "按编写规范逐项核对中…"}
            </span>
          ) : activeRound?.passed ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
              <CheckCircle2 className="h-3 w-3" />
              {isGate ? "已通过需求门禁" : "已通过 AI 审查"}
            </span>
          ) : activeRound ? (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                unresolvedCount === 0
                  ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                  : isGate && (activeRound.chainMetrics?.p0Count ?? 0) > 0
                    ? "border border-red-200 bg-red-50 text-red-700"
                    : "border border-amber-200 bg-amber-50 text-amber-700"
              }`}
            >
              {unresolvedCount === 0
                ? isGate
                  ? "本轮项已全部处理，可发起下一轮门禁核验"
                  : "本轮建议已全部处理，可发起下一轮核对"
                : isGate
                  ? `未通过门禁 · 待处理 ${unresolvedCount}/${totalCount} 项`
                  : `待处理 ${unresolvedCount}/${totalCount} 项`}
            </span>
          ) : null}

          {rounds.length > 1 && !isReviewing && (
            <div className="ml-1 flex items-center gap-1">
              {rounds.map((r, idx) => (
                <button
                  key={r.round}
                  type="button"
                  onClick={() => {
                    setSelectedRoundIdx(idx);
                    setSeverityFilter(pickDefaultSeverity(rounds[idx]));
                  }}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                    idx === selectedRoundIdx
                      ? "bg-[#18181b] text-white"
                      : "bg-black/[0.04] text-[#52525b] hover:bg-black/[0.08] hover:text-[#18181b]"
                  }`}
                >
                  第 {r.round} 轮
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isReviewing && typeof elapsedMs === "number" && (
            <span className="text-[11px] tabular-nums text-[#71717a]">
              已耗时 {Math.max(0, Math.floor(elapsedMs / 1000))}s
              {typeof outputChars === "number" && outputChars > 0
                ? ` · 已接收 ${outputChars} 字`
                : ""}
            </span>
          )}
          {isReviewing && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-black/[0.1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#52525b] transition hover:bg-[#f4f4f5] hover:text-[#18181b]"
            >
              取消
            </button>
          )}
          <button
            type="button"
            onClick={onRunReview}
            disabled={disabled || Boolean(applyingIssueId) || Boolean(generatingOptionsIssueId)}
            title="将修改后的最新正文与前几轮记录一并交由 AI 核对"
            className={`${
              activeRound && !activeRound.passed && unresolvedCount === 0
                ? "mac-btn-primary"
                : "mac-btn-secondary"
            } h-7 px-2.5 text-[11px]`}
          >
            {isReviewing ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            {isReviewing
              ? isGate
                ? "门禁核验中…"
                : "核对中…"
              : isGate
                ? `发起第 ${rounds.length + 1} 轮核验`
                : `发起第 ${rounds.length + 1} 轮核对`}
          </button>

          {activeRound && (
            <button
              type="button"
              onClick={() => setOpen((prev) => !prev)}
              className="inline-flex h-7 items-center gap-1 rounded-[8px] border border-black/[0.08] bg-white/60 px-2.5 text-[11px] font-medium text-[#3f3f46] transition hover:bg-white"
            >
              {open ? (
                <>
                  收起
                  <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  展开
                  <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      {open && activeRound && (
        <div className={`border-t px-4 py-3.5 ${panelBodyClass}`}>
              {!isGate && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#3f3f46]">
                  <p className="font-medium text-[#18181b]">{activeRound.summary}</p>
                  {activeRound.time && (
                    <span className="text-[11px] text-[#71717a]">{activeRound.time}</span>
                  )}
                </div>
              )}

              {isGate && !activeRound.passed && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        ...(issueCounts.high > 0
                          ? [
                              {
                                key: "high" as const,
                                label: "P0 阻塞",
                                count: issueCounts.high,
                                activeClass:
                                  "border-red-500 bg-red-600 text-white shadow-sm",
                                idleClass:
                                  "border-red-200/90 bg-red-50/70 text-red-700 hover:border-red-300 hover:bg-red-50",
                                countClass: "text-inherit",
                              },
                            ]
                          : []),
                        ...(issueCounts.medium > 0
                          ? [
                              {
                                key: "medium" as const,
                                label: "P1 建议",
                                count: issueCounts.medium,
                                activeClass:
                                  "border-amber-500 bg-amber-500 text-white shadow-sm",
                                idleClass:
                                  "border-amber-200/90 bg-amber-50/70 text-amber-800 hover:border-amber-300 hover:bg-amber-50",
                                countClass: "text-inherit",
                              },
                            ]
                          : []),
                        ...(issueCounts.low > 0
                          ? [
                              {
                                key: "low" as const,
                                label: "细节",
                                count: issueCounts.low,
                                activeClass:
                                  "border-[#52525b] bg-[#52525b] text-white shadow-sm",
                                idleClass:
                                  "border-black/[0.08] bg-white text-[#52525b] hover:border-black/20",
                                countClass: "text-inherit",
                              },
                            ]
                          : []),
                      ]
                    ).map((card) => {
                      const active = severityFilter === card.key;
                      return (
                        <button
                          key={card.key}
                          type="button"
                          onClick={() => setSeverityFilter(card.key)}
                          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                            active ? card.activeClass : card.idleClass
                          }`}
                        >
                          <span>{card.label}</span>
                          <span className={`text-xs font-semibold tabular-nums ${card.countClass}`}>
                            {card.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {locateNotice && (
                <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-1.5 text-[11px] text-amber-800">
                  {locateNotice}
                </p>
              )}

              {activeRound.passed ? (
                <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3.5 py-2.5 text-xs text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    {isGate
                      ? "当前版本已通过需求门禁核验（0 个 P0 阻塞项）；如果后续继续调整了正文，可随时重新发起门禁核验。"
                      : "当前版本未发现需要阻塞修改的规范缺项；如果后续继续手动调整了正文，可随时点击「复审」再次核验。"}
                  </span>
                </div>
              ) : (
                <div className="mt-3 max-h-[540px] space-y-3 overflow-y-auto pr-0.5">
                  {filteredIssues.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-black/[0.1] bg-white/60 px-4 py-6 text-center text-xs text-[#71717a]">
                      当前筛选级别下暂无问题项。
                    </div>
                  ) : (
                    filteredIssues.map((issue) => {
                    const idx = activeRound.issues.findIndex((i) => i.id === issue.id);
                    const sev = severityMeta[issue.severity];
                    const isActive = activeIssueId === issue.id;
                    const isApplying = applyingIssueId === issue.id;
                    const isGeneratingOptions = generatingOptionsIssueId === issue.id;
                    const canUndo = Boolean(undoableIssueIds?.has(issue.id) && onUndoFix);
                    const appliedOption = issue.appliedFixId
                      ? issue.fixOptions?.find((opt) => opt.id === issue.appliedFixId)
                      : undefined;
                    const hasFixOptions = Boolean(issue.fixOptions && issue.fixOptions.length > 0);
                    const showGenerateAction = Boolean(
                      isGate &&
                        isLatestRound &&
                        !issue.resolved &&
                        !hasFixOptions &&
                        onGenerateFixOptions
                    );
                    return (
                      <div
                        key={issue.id}
                        className={`rounded-xl border px-3.5 py-2.5 transition ${
                          issue.resolved
                            ? "border-black/[0.06] bg-black/[0.015] opacity-70"
                            : isActive
                              ? "border-amber-300 bg-amber-50/40 shadow-[0_2px_10px_rgba(245,158,11,0.08)]"
                              : "border-black/[0.08] bg-white/90 hover:border-black/[0.15]"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-semibold text-[#71717a]">
                              #{idx + 1}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${sev.badgeClass}`}
                            >
                              {sev.label}
                            </span>
                            {!isGate && (
                              <span className="truncate rounded-md bg-black/[0.045] px-2 py-0.5 text-[11px] font-medium text-[#27272a]">
                                {issue.section}
                              </span>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {showGenerateAction && (
                              <button
                                type="button"
                                disabled={
                                  disabled ||
                                  isGeneratingOptions ||
                                  Boolean(generatingOptionsIssueId) ||
                                  Boolean(applyingIssueId)
                                }
                                onClick={() =>
                                  onGenerateFixOptions?.(activeRound.round, issue)
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-[#18181b] px-2.5 py-1 text-[11px] font-medium text-white shadow-xs transition hover:bg-[#27272a] disabled:opacity-50"
                              >
                                {isGeneratingOptions ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Wand2 className="h-3 w-3" />
                                )}
                                {isGeneratingOptions ? "AI 解决中…" : "AI 解决"}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onLocateIssue(issue)}
                              className="inline-flex items-center gap-1 rounded-md border border-black/[0.1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#18181b] transition hover:border-black/25 hover:bg-black/[0.03]"
                            >
                              <Crosshair className="h-3 w-3" />
                              定位原文
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleIssueResolved(activeRound.round, issue.id)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                                issue.resolved
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                  : "border-black/[0.08] bg-white/80 text-[#71717a] hover:border-black/20 hover:text-[#18181b]"
                              }`}
                            >
                              <Check className="h-3 w-3" />
                              {issue.resolved ? "已处理" : "标已处理"}
                            </button>
                          </div>
                        </div>

                        <p
                          className={`mt-2 text-xs leading-relaxed text-[#18181b] ${
                            issue.resolved ? "line-through decoration-black/30" : ""
                          }`}
                        >
                          <span className="font-semibold text-[#52525b]">问题：</span>
                          {issue.issue}
                        </p>

                        {!isGate && issue.suggestion && (
                          <p className="mt-1 text-xs leading-relaxed text-[#3f3f46]">
                            <span className="font-semibold text-[#18181b]">建议：</span>
                            {issue.suggestion}
                          </p>
                        )}

                        {!isGate && issue.anchorText && (
                          <p className="mt-1 truncate text-[11px] text-[#71717a]">
                            定位原文：「{issue.anchorText}」
                          </p>
                        )}

                        {isGate &&
                          isLatestRound &&
                          ((issue.resolved && issue.appliedFixId) || hasFixOptions) && (
                            <div className="mt-2.5 border-t border-black/[0.06] pt-2.5">
                            {issue.resolved && issue.appliedFixId ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200/80 bg-emerald-50/70 px-2.5 py-1.5 text-[11px] text-emerald-800">
                                <span className="inline-flex items-center gap-1.5 font-medium">
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                  已按你选择的{appliedOption ? `「${appliedOption.label}」` : "处理方案"}改写正文
                                </span>
                                {canUndo && (
                                  <button
                                    type="button"
                                    onClick={() => onUndoFix?.(activeRound.round, issue.id)}
                                    disabled={Boolean(applyingIssueId) || Boolean(generatingOptionsIssueId)}
                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-800 transition hover:bg-emerald-100/60 disabled:opacity-50"
                                  >
                                    <Undo2 className="h-3 w-3" />
                                    撤销修改
                                  </button>
                                )}
                              </div>
                            ) : hasFixOptions ? (
                              <div>
                                <div className="mb-2 flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#3f3f46]">
                                    <Wand2 className="h-3 w-3 text-[#18181b]" />
                                    处理方案（请查看以下 {issue.fixOptions!.length} 个方案并选择其一应用到 PRD）
                                  </span>
                                </div>
                                <div
                                  className={`grid gap-2 ${
                                    issue.fixOptions!.length === 1
                                      ? "grid-cols-1"
                                      : issue.fixOptions!.length === 2
                                        ? "grid-cols-1 md:grid-cols-2"
                                        : "grid-cols-1 md:grid-cols-3"
                                  }`}
                                >
                                  {issue.fixOptions!.map((opt, optIdx) => {
                                    const draftKey = `${activeRound.round}:${issue.id}:${opt.id}`;
                                    const draftReplacement = optionDrafts[draftKey] ?? opt.replacement;
                                    const isEdited =
                                      draftKey in optionDrafts &&
                                      optionDrafts[draftKey] !== opt.replacement;
                                    return (
                                    <div
                                      key={opt.id}
                                      className={`flex flex-col justify-between rounded-xl border p-2.5 transition ${
                                        opt.recommended
                                          ? "border-[#18181b]/25 bg-[#f8fafc] shadow-[0_1px_4px_rgba(15,23,42,0.05)]"
                                          : "border-black/[0.08] bg-white"
                                      }`}
                                    >
                                      <div>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="text-[10px] font-semibold text-[#71717a]">
                                            方案 {optIdx + 1}
                                          </span>
                                          {opt.recommended && (
                                            <span className="rounded bg-[#18181b] px-1.5 py-0.5 text-[10px] font-medium text-white">
                                              推荐
                                            </span>
                                          )}
                                          <span className="rounded bg-black/[0.045] px-1.5 py-0.5 text-[10px] text-[#52525b]">
                                            {opt.mode === "append" ? "补充条款" : "替换原文"}
                                          </span>
                                        </div>

                                        <p className="mt-1.5 text-xs font-semibold leading-snug text-[#18181b]">
                                          {opt.label}
                                        </p>

                                        {opt.rationale && (
                                          <p className="mt-1 text-[11px] leading-relaxed text-[#52525b]">
                                            {opt.rationale}
                                          </p>
                                        )}

                                        <div className="mt-2 rounded-lg border border-black/[0.08] bg-white px-2 py-1.5 focus-within:border-[#18181b]/35">
                                          <div className="mb-1 flex items-center justify-between gap-2">
                                            <span className="text-[10px] font-medium text-[#71717a]">
                                              拟写入内容（可直接修改）：
                                            </span>
                                            {isEdited && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setOptionDrafts((prev) => {
                                                    const next = { ...prev };
                                                    delete next[draftKey];
                                                    return next;
                                                  })
                                                }
                                                className="text-[10px] font-medium text-[#52525b] underline-offset-2 hover:text-[#18181b] hover:underline"
                                              >
                                                恢复原文案
                                              </button>
                                            )}
                                          </div>
                                          <textarea
                                            value={draftReplacement}
                                            onChange={(e) =>
                                              setOptionDrafts((prev) => ({
                                                ...prev,
                                                [draftKey]: e.target.value,
                                              }))
                                            }
                                            rows={4}
                                            disabled={disabled || isApplying}
                                            aria-label={`方案 ${optIdx + 1} 拟写入内容`}
                                            className="min-h-[88px] w-full resize-y bg-transparent font-sans text-[11px] leading-relaxed text-[#27272a] outline-none placeholder:text-[#a1a1aa] disabled:opacity-60"
                                          />
                                        </div>
                                      </div>

                                      <button
                                        type="button"
                                        disabled={
                                          disabled ||
                                          isApplying ||
                                          Boolean(applyingIssueId) ||
                                          Boolean(generatingOptionsIssueId) ||
                                          !onApplyFix ||
                                          !draftReplacement.trim()
                                        }
                                        onClick={() =>
                                          onApplyFix?.(activeRound.round, issue, {
                                            ...opt,
                                            replacement: draftReplacement,
                                          })
                                        }
                                        className={`mt-2.5 inline-flex w-full items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition disabled:opacity-50 ${
                                          opt.recommended
                                            ? "bg-[#18181b] text-white hover:bg-[#27272a]"
                                            : "border border-black/[0.12] bg-white text-[#18181b] hover:border-black/30 hover:bg-black/[0.03]"
                                        }`}
                                      >
                                        {isApplying ? (
                                          <>
                                            <Loader2 className="h-3 w-3 animate-spin" />
                                            正在按此方案改写…
                                          </>
                                        ) : isEdited ? (
                                          "按修改后内容写入"
                                        ) : (
                                          "选择此方案并修改"
                                        )}
                                      </button>
                                    </div>
                                    );
                                  })}
                                </div>

                                {onApplyCustomFix && (
                                  <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-black/[0.07] bg-black/[0.02] p-1.5">
                                    <input
                                      type="text"
                                      value={customDrafts[issue.id] ?? ""}
                                      onChange={(e) =>
                                        setCustomDrafts((prev) => ({
                                          ...prev,
                                          [issue.id]: e.target.value,
                                        }))
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          e.preventDefault();
                                          const text = (customDrafts[issue.id] ?? "").trim();
                                          if (
                                            text &&
                                            !disabled &&
                                            !isApplying &&
                                            !applyingIssueId &&
                                            !generatingOptionsIssueId
                                          ) {
                                            onApplyCustomFix(activeRound.round, issue, text);
                                          }
                                        }
                                      }}
                                      disabled={
                                        disabled ||
                                        isApplying ||
                                        Boolean(applyingIssueId) ||
                                        Boolean(generatingOptionsIssueId)
                                      }
                                      placeholder="三个方案都不满意？输入你的改法或口径，直接按你的要求修改 PRD…"
                                      className="h-7 min-w-[220px] flex-1 rounded-md border border-black/[0.08] bg-white px-2.5 text-xs text-[#18181b] placeholder:text-[#a1a1aa] focus:border-[#18181b]/40 focus:outline-none disabled:opacity-50"
                                    />
                                    <button
                                      type="button"
                                      disabled={
                                        disabled ||
                                        isApplying ||
                                        Boolean(applyingIssueId) ||
                                        Boolean(generatingOptionsIssueId) ||
                                        !(customDrafts[issue.id] ?? "").trim()
                                      }
                                      onClick={() => {
                                        const text = (customDrafts[issue.id] ?? "").trim();
                                        if (!text) return;
                                        onApplyCustomFix(activeRound.round, issue, text);
                                      }}
                                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-[#18181b] px-3 text-[11px] font-medium text-white transition hover:bg-[#27272a] disabled:opacity-40"
                                    >
                                      {isApplying ? (
                                        <>
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                          修改中…
                                        </>
                                      ) : (
                                        "按我的要求修改"
                                      )}
                                    </button>
                                  </div>
                                )}
                              </div>
                            ) : null}
                            </div>
                          )}
                      </div>
                    );
                  })
                  )}
                </div>
              )}

              {!isGate && isLatestRound && !activeRound.passed && (
                <p className="mt-3 border-t border-black/[0.06] pt-2.5 text-[11px] text-[#71717a]">
                  点击「定位修改」将自动跳转并打开对应段落编辑；改完保存后可继续多轮复审直至通过。
                </p>
              )}
        </div>
      )}
    </div>
  );
}
