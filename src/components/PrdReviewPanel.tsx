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
} from "lucide-react";
import type {
  PrdReviewIssue,
  PrdReviewRound,
  PrdReviewSeverity,
} from "@/types/workbench";

export interface PrdReviewPanelProps {
  variant?: "standard" | "gate";
  rounds: PrdReviewRound[];
  isReviewing: boolean;
  disabled: boolean;
  activeIssueId: string | null;
  locateNotice: string;
  onRunReview: () => void;
  onLocateIssue: (issue: PrdReviewIssue) => void;
  onToggleIssueResolved: (roundNumber: number, issueId: string) => void;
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
  disabled,
  activeIssueId,
  locateNotice,
  onRunReview,
  onLocateIssue,
  onToggleIssueResolved,
}: PrdReviewPanelProps) {
  const [open, setOpen] = useState(true);
  const [selectedRoundIdx, setSelectedRoundIdx] = useState<number>(
    Math.max(0, rounds.length - 1)
  );

  useEffect(() => {
    if (rounds.length > 0) {
      setSelectedRoundIdx(rounds.length - 1);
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
  const HeaderIcon = isGate ? ShieldCheck : Sparkles;

  return (
    <div className="mt-4 overflow-hidden rounded-[12px] border border-black/[0.10] bg-[#e9ecf1]/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.75),0_2px_10px_rgba(15,23,42,0.05)]">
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
                  onClick={() => setSelectedRoundIdx(idx)}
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
          <button
            type="button"
            onClick={onRunReview}
            disabled={disabled}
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
        <div className="border-t border-black/[0.08] bg-[#eef0f5]/95 px-4 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#3f3f46]">
                <p className="font-medium text-[#18181b]">{activeRound.summary}</p>
                {activeRound.time && (
                  <span className="text-[11px] text-[#71717a]">{activeRound.time}</span>
                )}
              </div>

              {isGate && activeRound.chainMetrics && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="rounded-md border border-black/[0.08] bg-white px-2 py-0.5 font-semibold text-[#18181b]">
                    等级 {activeRound.chainMetrics.grade} 级
                    {activeRound.chainMetrics.baseScore !== undefined
                      ? `（${activeRound.chainMetrics.baseScore} 分）`
                      : ""}
                  </span>
                  <span
                    className={`rounded-md border px-2 py-0.5 font-medium ${
                      activeRound.chainMetrics.p0Count > 0
                        ? "border-red-200 bg-red-50 text-red-700"
                        : "border-emerald-200 bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    P0 阻塞 {activeRound.chainMetrics.p0Count}
                  </span>
                  <span className="rounded-md border border-black/[0.08] bg-white px-2 py-0.5 text-[#52525b]">
                    P1 建议 {activeRound.chainMetrics.p1Count}
                  </span>
                  {activeRound.chainMetrics.completenessRating && (
                    <span className="rounded-md border border-black/[0.08] bg-white px-2 py-0.5 text-[#52525b]">
                      完整性 {activeRound.chainMetrics.completenessRating}
                    </span>
                  )}
                  {activeRound.chainMetrics.clarityDefects !== undefined && (
                    <span className="rounded-md border border-black/[0.08] bg-white px-2 py-0.5 text-[#52525b]">
                      模糊缺陷 {activeRound.chainMetrics.clarityDefects}
                    </span>
                  )}
                  {activeRound.chainMetrics.logicConclusion && (
                    <span className="rounded-md border border-black/[0.08] bg-white px-2 py-0.5 text-[#52525b]">
                      逻辑：{activeRound.chainMetrics.logicConclusion}
                    </span>
                  )}
                  {activeRound.chainMetrics.mappingRate && (
                    <span
                      className={`rounded-md border px-2 py-0.5 font-medium ${
                        activeRound.chainMetrics.mappingPass === false
                          ? "border-red-200 bg-red-50 text-red-700"
                          : "border-black/[0.08] bg-white text-[#52525b]"
                      }`}
                    >
                      测试映射 {activeRound.chainMetrics.mappingRate}
                    </span>
                  )}
                  {activeRound.chainMetrics.pitfallHits?.length ? (
                    <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-800">
                      陷阱命中：{activeRound.chainMetrics.pitfallHits.join("、")}
                    </span>
                  ) : null}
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
                <div className="mt-3 max-h-[300px] space-y-2.5 overflow-y-auto pr-0.5">
                  {activeRound.issues.map((issue, idx) => {
                    const sev = severityMeta[issue.severity];
                    const isActive = activeIssueId === issue.id;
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
                            <span className="truncate rounded-md bg-black/[0.045] px-2 py-0.5 text-[11px] font-medium text-[#27272a]">
                              {issue.section}
                            </span>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onLocateIssue(issue)}
                              className="inline-flex items-center gap-1 rounded-md border border-black/[0.1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#18181b] transition hover:border-black/25 hover:bg-black/[0.03]"
                            >
                              <Crosshair className="h-3 w-3" />
                              定位修改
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

                        <p className="mt-1 text-xs leading-relaxed text-[#3f3f46]">
                          <span className="font-semibold text-[#18181b]">建议：</span>
                          {issue.suggestion}
                        </p>

                        {issue.anchorText && (
                          <p className="mt-1.5 truncate text-[11px] text-[#71717a]">
                            定位原文：「{issue.anchorText}」
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {isLatestRound && !activeRound.passed && (
                <p className="mt-3 border-t border-black/[0.06] pt-2.5 text-[11px] text-[#71717a]">
                  点击「定位修改」将自动跳转并打开对应段落编辑；改完保存后可继续多轮复审直至通过。
                </p>
              )}
        </div>
      )}
    </div>
  );
}
