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
  Plug,
  RotateCcw,
  Settings,
  Sparkles,
} from "lucide-react";
import { handleCardLightMove } from "@/components/ExpandDock";
import type {
  ClarificationAnswer,
  CodeMatchItem,
  KnowledgeBaseItem,
  PromptField,
  PublicMcpServerConfig,
  WorkflowState,
} from "@/types/workbench";

export interface Step1RequirementProps {
  title: string;
  onTitleChange: (value: string) => void;
  requirement: string;
  onRequirementChange: (value: string) => void;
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
}

export function Step1Requirement({
  title,
  onTitleChange,
  requirement,
  onRequirementChange,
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
}: Step1RequirementProps) {
  const roundTrack = useRef<HTMLDivElement | null>(null);
  const expandedTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [editorExpanded, setEditorExpanded] = useState(false);
  const rounds = clarification?.rounds ?? [];
  const roundCount = rounds.length;
  const totalQuestions = rounds.reduce((sum, round) => sum + round.length, 0);
  const answeredQuestions = rounds.reduce(
    (sum, round) => sum + round.filter((q) => q.answer.trim() && !q.skipped).length,
    0
  );
  const hasRequirement = Boolean(requirement.trim());
  const clarificationReady = Boolean(clarification?.complete && !clarificationStale);
  const skipDisabled = Boolean(busy || listening || !hasRequirement);
  const primaryDisabled = Boolean(
    busy || listening || !hasRequirement
  );
  const localKbSearchDisabled = Boolean(
    busy || listening || enabledKnowledgeBaseIds.length === 0 || !hasRequirement
  );

  useEffect(() => {
    const track = roundTrack.current;
    if (track) track.scrollLeft = track.scrollWidth;
  }, [roundCount, historyExpanded]);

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

  return (
    <section className="min-w-0 space-y-5">
      {/* Requirement Input Card */}
      <div
        onPointerMove={handleCardLightMove}
        className="mac-card ambra-light-card p-5 sm:p-6"
      >
        {/* Optional Requirement Title */}
        <div className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="requirement-title" className="text-sm font-semibold text-[#18181b]">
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
            disabled={Boolean(busy)}
            placeholder="例如：订单退款审批流优化（不填将自动提取）"
            className="mac-input mt-2 w-full px-4 py-2.5 text-sm text-[#18181b]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="requirement" className="text-sm font-semibold text-[#18181b]">
            需求内容
          </label>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-black/[0.08] bg-white/60 px-2.5 py-0.5 text-xs font-medium text-[#52525b]">
              {requirement.length} 字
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

        <div className="mac-input-shell relative mt-3">
          <textarea
            id="requirement"
            rows={7}
            value={requirement}
            onChange={(event) => onRequirementChange(event.target.value)}
            placeholder="描述业务背景、目标、核心功能和已知规则"
            className="block w-full resize-y rounded-2xl bg-transparent p-4 pb-12 text-[15px] leading-relaxed text-[#18181b] placeholder:text-[#71717a] focus:outline-none"
          />
          <div className="absolute right-3 bottom-3 z-10">
            {renderPromptActions("requirement")}
          </div>
        </div>

        {/* MCP & Local Knowledge Base Switches Card */}
        <div className="mac-subcard mt-4 divide-y divide-black/[0.06] px-3.5 sm:px-4">
          {/* Section 1: MCP */}
          <div className="py-3.5">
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
                  disabled={Boolean(busy)}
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
                        disabled={Boolean(busy)}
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
                  disabled={Boolean(busy)}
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
                  disabled={Boolean(busy)}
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
                          disabled={Boolean(busy)}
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
                      <div className="mac-subcard p-3 text-xs text-[#18181b]">
                        <p className="font-semibold text-[#18181b]">
                          {localKnowledgeMatch.matches.length
                            ? `已检索到 ${localKnowledgeMatch.matches.length} 份相关文档`
                            : "未在所选知识库中检索到相关文档"}
                        </p>
                        {localKnowledgeMatch.matches.length > 0 && (
                          <ul className="mt-2 flex flex-wrap gap-1.5 font-mono text-[11px] text-[#3f3f46]">
                            {localKnowledgeMatch.matches.map(({ filePath }) => (
                              <li
                                key={filePath}
                                className="break-all rounded-lg border border-black/[0.08] bg-white/75 px-2.5 py-1"
                              >
                                {filePath}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* AI Clarification Card */}
      <div
        onPointerMove={handleCardLightMove}
        className="mac-card ambra-light-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#18181b]">
              <Sparkles className="h-4 w-4 text-[#52525b]" />
              <span>AI 需求澄清</span>
            </div>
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
                      : "可选：让 AI 帮你查漏补缺，理清边界规则。"}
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
                disabled={Boolean(busy || listening)}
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
              disabled={Boolean(busy || listening)}
              className="inline-flex items-center gap-1 rounded-[8px] border border-amber-500/35 bg-white/80 px-2.5 py-1 text-[11px] font-medium text-amber-900 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" />
              清空重问
            </button>
          </div>
        )}

        {roundCount > 0 && (!clarificationReady || historyExpanded) && (
          <div
            ref={roundTrack}
            role="region"
            aria-label="澄清轮次"
            tabIndex={0}
            className="mt-4 flex max-w-full snap-x snap-proximity items-start gap-3.5 overflow-x-auto pb-2 focus-visible:outline-2 focus-visible:outline-black/30"
          >
            {rounds.map((round, roundIndex) => {
              const editable = !clarification?.complete && roundIndex === roundCount - 1;
              return (
                <section
                  key={roundIndex}
                  aria-labelledby={`round-${roundIndex}`}
                  className={`w-[min(24rem,76vw)] shrink-0 snap-start space-y-3 rounded-2xl border p-4 transition ${
                    editable
                      ? "border-black/[0.16] bg-white/75 shadow-[0_8px_24px_rgba(15,23,42,0.06)]"
                      : "border-white/75 bg-white/45"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h3 id={`round-${roundIndex}`} className="text-xs font-semibold text-[#18181b]">
                      第 {roundIndex + 1} 轮
                    </h3>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                        editable
                          ? "bg-black/[0.07] text-[#18181b]"
                          : "bg-[#18181b] text-white"
                      }`}
                    >
                      {editable ? "待填写" : "已完成"}
                    </span>
                  </div>

                  {round.map((item, questionIndex) => {
                    const isSkipped = Boolean(item.skipped);
                    const quickOptions = item.options?.slice(0, 4) ?? [];
                    const inputId = `clarify-q-${roundIndex}-${questionIndex}`;

                    return (
                      <div key={questionIndex} className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <label
                            htmlFor={inputId}
                            className="text-xs font-medium leading-snug text-[#18181b]"
                          >
                            {questionIndex + 1}. {item.question}
                          </label>
                          {editable ? (
                            <button
                              type="button"
                              aria-pressed={isSkipped}
                              disabled={busy === "clarify"}
                              onClick={() =>
                                onUpdateAnswer(roundIndex, questionIndex, {
                                  skipped: !isSkipped,
                                })
                              }
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                                isSkipped
                                  ? "border-[#18181b]/25 bg-[#18181b]/10 text-[#18181b]"
                                  : "border-black/[0.08] bg-white/65 text-[#52525b] hover:border-black/[0.16] hover:bg-white hover:text-[#18181b]"
                              }`}
                            >
                              {isSkipped ? "已跳过" : "跳过（按默认）"}
                            </button>
                          ) : (
                            isSkipped && (
                              <span className="shrink-0 rounded-full bg-black/[0.06] px-2 py-0.5 text-[10px] font-medium text-[#52525b]">
                                已跳过
                              </span>
                            )
                          )}
                        </div>

                        {quickOptions.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {quickOptions.map((option) => {
                              const selected =
                                !isSkipped && item.answer.trim() === option.trim();
                              return (
                                <button
                                  key={option}
                                  type="button"
                                  disabled={!editable || busy === "clarify"}
                                  onClick={() =>
                                    onUpdateAnswer(roundIndex, questionIndex, {
                                      answer: option,
                                      skipped: false,
                                    })
                                  }
                                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition disabled:cursor-default ${
                                    selected
                                      ? "border-[#18181b] bg-[#18181b] text-white"
                                      : "border-black/[0.10] bg-white/75 text-[#3f3f46] hover:border-black/[0.22] hover:bg-white disabled:opacity-65"
                                  }`}
                                >
                                  {option}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <textarea
                          id={inputId}
                          rows={2}
                          value={isSkipped ? "" : item.answer}
                          readOnly={!editable || busy === "clarify" || isSkipped}
                          onChange={(event) =>
                            onUpdateAnswer(roundIndex, questionIndex, {
                              answer: event.target.value,
                              skipped: false,
                            })
                          }
                          placeholder={
                            isSkipped
                              ? "已跳过，按默认规则处理"
                              : "填写你的答案（留空将自动按默认处理）"
                          }
                          className={`mac-input block w-full p-2.5 text-xs font-normal leading-relaxed ${
                            isSkipped ? "opacity-55" : ""
                          }`}
                        />
                      </div>
                    );
                  })}
                </section>
              );
            })}
          </div>
        )}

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

      {/* Standalone Next Step Selection Card — 3 unified interactive choices */}
      <div
        onPointerMove={handleCardLightMove}
        className="mac-card ambra-light-card p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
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

            <div className="relative flex min-h-0 flex-1">
              <textarea
                ref={expandedTextareaRef}
                value={requirement}
                onChange={(event) => onRequirementChange(event.target.value)}
                placeholder="描述业务背景、目标、核心功能和已知规则"
                className="min-h-0 w-full flex-1 resize-none bg-transparent px-5 py-4 pb-14 text-[15px] leading-relaxed text-[#18181b] placeholder:text-[#71717a] focus:outline-none sm:px-6 sm:py-5 sm:pb-14"
              />
              <div className="absolute right-4 bottom-4 z-10 sm:right-5">
                {renderPromptActions("requirement")}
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
    </section>
  );
}
