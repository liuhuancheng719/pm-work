"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Camera,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Layout,
  Loader2,
  Maximize2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { ExpandToggleButton, handleCardLightMove } from "@/components/ExpandDock";
import {
  MAX_PROTOTYPE_IMAGES,
  PROTOTYPE_IMAGE_TYPES,
} from "@/lib/prototype-images";
import type { PrototypeCaptureItem, WorkflowState } from "@/types/workbench";

export interface Step3PrototypeProps {
  requirement: string;
  flowchartMermaid: string;
  selectedScreenshots: WorkflowState["selectedScreenshots"];
  prototypeHtml: string;
  prototypePreviewUrl: string;
  prototypeCaptures: PrototypeCaptureItem[];
  prototypeDescription: string;
  prototypeEditPrompt: string;
  prototypeHistory?: { round: number; note: string; time: string }[];
  busy: string;
  readOnly?: boolean;
  expandedModule: string | null;
  onToggleExpand: (moduleId: string) => void;
  onAddScreenshots: (files: File[], pasted?: boolean) => void;
  onRemoveScreenshot: (id: string) => void;
  onDescriptionChange: (value: string) => void;
  onEditPromptChange: (value: string) => void;
  onGeneratePrototype: () => void;
  onClearPrototype: () => void;
  onRecapturePrototype: () => void;
  onUpdateCapture: (
    id: string,
    patch: Partial<Pick<PrototypeCaptureItem, "title" | "note">>
  ) => void;
  onRemoveCapture: (id: string) => void;
  onNextToPrd: () => void;
}

const PROTOTYPE_STAGE_WIDTH = 1440;
const PROTOTYPE_STAGE_HEIGHT = 900;

export function Step3Prototype({
  requirement,
  flowchartMermaid,
  selectedScreenshots,
  prototypeHtml,
  prototypePreviewUrl,
  prototypeCaptures,
  prototypeDescription,
  prototypeEditPrompt,
  prototypeHistory = [],
  busy,
  readOnly = false,
  expandedModule,
  onToggleExpand,
  onAddScreenshots,
  onRemoveScreenshot,
  onDescriptionChange,
  onEditPromptChange,
  onGeneratePrototype,
  onClearPrototype,
  onRecapturePrototype,
  onUpdateCapture,
  onRemoveCapture,
  onNextToPrd,
}: Step3PrototypeProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const [capturesOpen, setCapturesOpen] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [previewImage, setPreviewImage] = useState<{ src: string; title: string } | null>(null);
  const [previewWidth, setPreviewWidth] = useState(0);

  const hasPrototype = Boolean(prototypeHtml);
  const isPreviewExpanded = expandedModule === "step3-preview";
  const actionLocked = Boolean(busy || readOnly);
  const showLeftPanel =
    !isPreviewExpanded &&
    (!readOnly ||
      selectedScreenshots.length > 0 ||
      (hasPrototype && prototypeHistory.length > 0));

  useEffect(() => {
    if (!hasPrototype || isPreviewExpanded) return;
    const el = previewContainerRef.current;
    if (!el) return;
    const updateWidth = () => {
      setPreviewWidth(el.clientWidth);
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasPrototype, isPreviewExpanded]);

  const thumbScale =
    previewWidth > 0 ? Math.min(1, previewWidth / PROTOTYPE_STAGE_WIDTH) : 0.48;
  const thumbHeight = Math.round(PROTOTYPE_STAGE_HEIGHT * thumbScale);

  const canGenerate = actionLocked
    ? false
    : hasPrototype
      ? Boolean(prototypeEditPrompt.trim())
      : Boolean(
          requirement.trim() ||
            flowchartMermaid.trim() ||
            prototypeDescription.trim() ||
            selectedScreenshots.length > 0
        );

  const carryOverHint = hasPrototype
    ? prototypeCaptures.length > 0
      ? `将携带交互原型与 ${prototypeCaptures.length} 张自动截屏`
      : "将携带当前交互原型"
    : selectedScreenshots.length > 0
      ? `将携带 ${selectedScreenshots.length} 张参考截图`
      : "将直接按需求与流程图编写";

  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true });
  }, []);

  async function handleOpenPrototype() {
    // Reserve the tab during the click, before checking the preview URL.
    const previewWindow = window.open("", "_blank");
    if (!previewWindow) return;
    previewWindow.opener = null;
    previewWindow.document.title = "交互原型预览";
    previewWindow.document.body.textContent = "正在打开交互原型…";

    if (prototypePreviewUrl) {
      try {
        const url = new URL(prototypePreviewUrl, window.location.origin);
        if (url.pathname === "/api/workflow/prototype") {
          const previewUrl = new URL(url.pathname + url.search, window.location.origin);
          const response = await fetch(previewUrl, {
            method: "HEAD",
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(5000),
          });
          if (response.status === 200) {
            if (!previewWindow.closed) previewWindow.location.replace(previewUrl.href);
            return;
          }
        }
      } catch {
        // A failed check can still use the HTML saved with the draft.
      }
    }

    if (previewWindow.closed) return;
    if (!hasPrototype) {
      previewWindow.document.body.textContent = "原型链接已失效，草稿中也没有保存原型 HTML。";
      return;
    }

    // Keep generated scripts in an opaque-origin sandbox inside the Blob document.
    const frame = document.createElement("iframe");
    frame.title = "交互原型预览";
    frame.sandbox.add("allow-scripts");
    frame.srcdoc = prototypeHtml;
    frame.style.cssText = "display:block;width:100%;height:100vh;border:0";
    const blob = new Blob([
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>交互原型预览</title><body style="margin:0">${frame.outerHTML}</body>`,
    ], { type: "text/html;charset=utf-8" });
    const blobUrl = URL.createObjectURL(blob);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    previewWindow.location.replace(blobUrl);
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    if (actionLocked) return;
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length > 0) {
      onAddScreenshots(files, false);
    }
  }

  function handlePaste(event: React.ClipboardEvent<HTMLDivElement>) {
    if (actionLocked) return;
    const fromFiles = Array.from(event.clipboardData.files).filter((file) =>
      file.type.startsWith("image/")
    );
    const images =
      fromFiles.length > 0
        ? fromFiles
        : Array.from(event.clipboardData.items)
            .filter(
              (item) => item.kind === "file" && item.type.startsWith("image/")
            )
            .map((item) => item.getAsFile())
            .filter((file): file is File => file !== null);

    if (images.length === 0) return;
    event.preventDefault();
    onAddScreenshots(images, true);
  }

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      onPaste={handlePaste}
      className="space-y-6 focus:outline-none"
    >
      {readOnly && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-black/[0.08] bg-white/80 px-4 py-2.5 text-xs text-[#52525b] shadow-2xs"
        >
          <span className="font-medium text-[#18181b]">
            当前步骤已完成，处于只读回顾模式（可放大体验原型、查阅截屏与迭代记录，功能按钮已锁定）
          </span>
        </div>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept={Object.keys(PROTOTYPE_IMAGE_TYPES).join(",")}
        disabled={actionLocked}
        multiple
        onChange={handleFileChange}
        className="hidden"
        aria-label="选择参考截图"
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Reference screenshots + optional instructions (Card 1) & Next Step (Card 2) */}
        {showLeftPanel && (
          <div className="space-y-5 lg:col-span-5">
            <section
              onPointerMove={handleCardLightMove}
              className="mac-card ambra-light-card space-y-5 p-5 sm:p-6"
            >
              {/* Compact reference screenshots */}
              {(!readOnly || selectedScreenshots.length > 0) && (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-[#18181b]">
                      参考截图（选填）
                    </h2>
                    {selectedScreenshots.length > 0 && (
                      <span className="rounded-full border border-black/[0.08] bg-white/60 px-2.5 py-0.5 text-xs font-medium text-[#52525b]">
                        {selectedScreenshots.length}/{MAX_PROTOTYPE_IMAGES} 张
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-[#71717a]">
                    支持 Cmd/Ctrl+V 粘贴
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {selectedScreenshots.map((item) => (
                    <div
                      key={item.id}
                      className="mac-subcard group relative overflow-hidden"
                    >
                      <div className="relative h-20 w-full overflow-hidden bg-white/85">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.previewUrl}
                          alt={`图 ${item.figure}：${item.name}`}
                          className="h-full w-full object-contain transition duration-300 ease-out group-hover:scale-[1.04]"
                        />
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 bg-black/0 backdrop-blur-0 transition-[background-color,backdrop-filter] duration-200 ease-out group-hover:pointer-events-auto group-hover:bg-black/45 group-hover:backdrop-blur-[2px] group-focus-within:pointer-events-auto group-focus-within:bg-black/45 group-focus-within:backdrop-blur-[2px]">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewImage({
                                src: item.previewUrl,
                                title: `图 ${item.figure} · ${item.name}`,
                              })
                            }
                            aria-label={`放大查看图 ${item.figure}`}
                            title="放大查看"
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-white/95 px-2.5 text-[11px] font-medium text-[#18181b] opacity-0 shadow-md translate-y-1.5 scale-95 transition-all duration-200 ease-out delay-0 hover:bg-white group-hover:translate-y-0 group-hover:scale-100 group-hover:opacity-100 group-hover:delay-75 group-focus-within:translate-y-0 group-focus-within:scale-100 group-focus-within:opacity-100"
                          >
                            <Maximize2 className="h-3 w-3" />
                            <span>放大</span>
                          </button>
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => onRemoveScreenshot(item.id)}
                              aria-label={`删除图 ${item.figure}`}
                              title="删除此图"
                              disabled={actionLocked}
                              className="inline-flex h-7 items-center gap-1 rounded-full bg-red-600/95 px-2.5 text-[11px] font-medium text-white opacity-0 shadow-md translate-y-1.5 scale-95 transition-all duration-200 ease-out delay-0 hover:bg-red-600 group-hover:translate-y-0 group-hover:scale-100 group-hover:opacity-100 group-hover:disabled:opacity-45 group-hover:delay-150 group-focus-within:translate-y-0 group-focus-within:scale-100 group-focus-within:opacity-100"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>删除</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 px-2 py-1.5 text-[11px]">
                        <span className="shrink-0 font-mono font-semibold text-[#18181b]">
                          图 {item.figure}
                        </span>
                        <span
                          title={item.name}
                          className="truncate text-[#52525b]"
                        >
                          {item.name}
                        </span>
                      </div>
                    </div>
                  ))}

                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={
                        actionLocked ||
                        selectedScreenshots.length >= MAX_PROTOTYPE_IMAGES
                      }
                    className={`flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-black/20 bg-white/40 p-3 text-xs font-medium text-[#3f3f46] transition hover:border-black/40 hover:bg-white/75 disabled:opacity-45 ${
                      selectedScreenshots.length === 0
                        ? "col-span-2 sm:col-span-3"
                        : ""
                    }`}
                  >
                    {busy === "screenshots" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                      <span>
                        {busy === "screenshots"
                          ? "正在读取截图..."
                          : "添加或粘贴截图"}
                      </span>
                    </button>
                  )}
                </div>
              </div>
              )}

              {/* Optional description / iteration prompt */}
              <div>
                {!readOnly && (
                  <>
                    <label
                      htmlFor="prototype-instructions"
                      className="text-sm font-semibold text-[#18181b]"
                    >
                      {hasPrototype ? "本轮修改意见" : "界面与交互说明（选填）"}
                    </label>
                    <textarea
                      id="prototype-instructions"
                      rows={5}
                      value={hasPrototype ? prototypeEditPrompt : prototypeDescription}
                      disabled={actionLocked}
                      readOnly={readOnly}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (hasPrototype) {
                          onEditPromptChange(value);
                        } else {
                          onDescriptionChange(value);
                        }
                      }}
                      placeholder={
                        hasPrototype
                          ? "例如：把右上角按钮改成「提交审核」，点击后弹出确认框"
                          : "选填：补充界面布局或交互细节，例如“在图 1 列表右上角新增按钮”；留空将直接按需求和流程图生成"
                      }
                      className="mac-input mt-2.5 block w-full resize-y p-3.5 text-sm leading-relaxed"
                    />
                  </>
                )}

                {hasPrototype && prototypeHistory.length > 0 && (() => {
                  const recentHistory = [...prototypeHistory].reverse().slice(0, 3);
                  return (
                    <div className="mt-3 rounded-xl border border-black/[0.08] bg-white/65 px-3 py-2.5">
                      <button
                        type="button"
                        aria-expanded={historyExpanded}
                        onClick={() => setHistoryExpanded((prev) => !prev)}
                        className="flex w-full items-center justify-between gap-2 text-left"
                      >
                        <span className="text-xs font-semibold text-[#18181b]">
                          迭代沟通记录（共 {prototypeHistory.length} 轮）
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#52525b] transition hover:text-[#18181b]">
                          <span>
                            {historyExpanded
                              ? "收起"
                              : prototypeHistory.length > 3
                                ? "展开近 3 轮"
                                : "展开查看"}
                          </span>
                          {historyExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </span>
                      </button>
                      {historyExpanded && (
                        <div className="mt-2.5 max-h-56 space-y-2 overflow-y-auto border-t border-black/[0.06] pt-2.5 pr-0.5">
                          {recentHistory.map((item) => (
                            <div
                              key={`${item.round}-${item.time}`}
                              className="rounded-lg border border-black/[0.06] bg-white/85 px-3 py-2 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px] text-[#71717a]">
                                <span className="font-semibold text-[#52525b]">
                                  第 {item.round} 轮
                                </span>
                                <span className="tabular-nums">{item.time}</span>
                              </div>
                              <p className="mt-1 whitespace-pre-wrap leading-relaxed text-[#18181b]">
                                {item.note}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </section>

            {/* Standalone Next Step Selection Card — unified with Step 1 & Step 2 */}
            {!readOnly && (
              <section
                onPointerMove={handleCardLightMove}
                className="mac-card ambra-light-card p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#18181b]">选择下一步</h3>
                  <span className="text-xs text-[#52525b]">可先生成原型，或直接进入 PRD</span>
                </div>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={onGeneratePrototype}
                  disabled={!canGenerate}
                  className="group flex flex-col justify-between gap-3 rounded-[10px] border border-white/85 bg-white/55 p-4 text-left shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition hover:-translate-y-0.5 hover:border-black/20 hover:bg-white/85 hover:shadow-[0_8px_22px_rgba(15,23,42,0.08)] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-y-0 disabled:hover:border-white/85 disabled:hover:bg-white/55 disabled:hover:shadow-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-[#18181b] text-white">
                      {busy === "prototype" ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                    </span>
                    <ArrowRight className="h-4 w-4 text-[#71717a] transition group-hover:translate-x-0.5 group-hover:text-[#18181b]" />
                  </div>
                  <div>
                    <div className="text-[13.5px] font-semibold text-[#18181b]">
                      {hasPrototype
                        ? busy === "prototype"
                          ? "正在更新原型"
                          : "更新交互原型"
                        : busy === "prototype"
                          ? "正在生成交互原型"
                          : "生成交互原型"}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#52525b]">
                      {hasPrototype
                        ? "按修改意见迭代当前可点击原型"
                        : "基于需求、流程图与参考图生成原型"}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={onNextToPrd}
                  disabled={actionLocked}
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
                      {hasPrototype ? "携带交互原型生成 PRD" : "仅携带参考内容生成 PRD"}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#52525b]">
                      {carryOverHint}
                    </p>
                  </div>
                </button>
              </div>
              </section>
            )}
          </div>
        )}

        {/* Right: Inline live interactive prototype preview */}
        <section
          onPointerMove={handleCardLightMove}
          className={`mac-card ambra-light-card flex min-w-0 flex-col p-5 sm:p-6 ${
            isPreviewExpanded
              ? "ambra-expand-enter min-h-[75vh] lg:col-span-12"
              : showLeftPanel
                ? "lg:col-span-7"
                : "lg:col-span-12"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#18181b]">
              交互原型实时预览
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {(hasPrototype || prototypePreviewUrl) && (
                <button
                  type="button"
                  onClick={handleOpenPrototype}
                  className="mac-btn-subtle px-3 py-1.5 text-xs"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>新窗口打开</span>
                </button>
              )}
              {hasPrototype && !readOnly && (
                <button
                  type="button"
                  onClick={onClearPrototype}
                  disabled={actionLocked}
                  title="清空当前交互原型"
                  className="mac-btn-subtle px-3 py-1.5 text-xs"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>清空原型</span>
                </button>
              )}
              <ExpandToggleButton
                expanded={isPreviewExpanded}
                onToggle={() => onToggleExpand("step3-preview")}
                label="交互原型实时预览"
              />
            </div>
          </div>

          <div ref={previewContainerRef} className="mt-4 flex-1">
            {hasPrototype ? (
              isPreviewExpanded ? (
                <iframe
                  key={prototypePreviewUrl || "inline"}
                  srcDoc={prototypeHtml}
                  sandbox="allow-scripts"
                  title="交互原型预览"
                  className="h-[78vh] w-full rounded-2xl border border-black/[0.08] bg-white"
                />
              ) : (
                <div className="space-y-2.5">
                  <div
                    className="group relative w-full overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-[0_4px_16px_rgba(15,23,42,0.05)]"
                    style={{ height: thumbHeight }}
                  >
                    <iframe
                      key={prototypePreviewUrl || "inline"}
                      srcDoc={prototypeHtml}
                      sandbox="allow-scripts"
                      title="交互原型等比缩略预览"
                      tabIndex={-1}
                      style={{
                        width: PROTOTYPE_STAGE_WIDTH,
                        height: PROTOTYPE_STAGE_HEIGHT,
                        transform: `scale(${thumbScale})`,
                        transformOrigin: "top left",
                      }}
                      className="pointer-events-none block border-0 bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => onToggleExpand("step3-preview")}
                      aria-label="放大体验交互原型"
                      title="点击放大以全尺寸体验可点击交互原型"
                      className="absolute inset-0 flex cursor-zoom-in items-center justify-center bg-black/0 transition duration-200 hover:bg-black/[0.14] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#18181b]"
                    >
                      <span className="inline-flex items-center gap-2 rounded-full border border-white/80 bg-[#18181b]/88 px-4 py-2 text-xs font-semibold text-white opacity-0 shadow-lg backdrop-blur-md transition duration-200 group-hover:scale-100 group-hover:opacity-100 group-focus-visible:opacity-100">
                        <Maximize2 className="h-3.5 w-3.5" />
                        点击放大体验交互原型
                      </span>
                    </button>
                    <span className="pointer-events-none absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white/90 px-3 py-1 text-[11px] font-medium text-[#18181b] shadow-sm backdrop-blur-md transition group-hover:opacity-0">
                      <Maximize2 className="h-3 w-3 text-[#52525b]" />
                      点击放大体验（{Math.round(thumbScale * 100)}%）
                    </span>
                  </div>
                  <p className="text-center text-xs text-[#71717a]">
                    已按 {PROTOTYPE_STAGE_WIDTH}×{PROTOTYPE_STAGE_HEIGHT} 桌面尺寸等比缩放预览，避免小窗错位；点击画面或右上角放大即可全尺寸交互体验
                  </p>
                </div>
              )
            ) : (
              <div
                className={`flex ${
                  isPreviewExpanded ? "min-h-[70vh]" : "min-h-[420px] lg:min-h-[560px]"
                } flex-col items-center justify-center rounded-2xl border border-dashed border-black/[0.12] bg-white/45 px-6 py-12 text-center`}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-black/[0.08] bg-white/80 text-[#3f3f46] shadow-xs">
                  {busy === "prototype" ? (
                    <Loader2 className="h-5 w-5 animate-spin text-[#18181b]" />
                  ) : (
                    <Layout className="h-5 w-5" />
                  )}
                </div>
                <p className="mt-4 text-sm font-medium text-[#18181b]">
                  {busy === "prototype"
                    ? "正在生成交互原型..."
                    : "暂无交互原型预览"}
                </p>
                <p className="mt-2 max-w-md text-xs leading-relaxed text-[#71717a]">
                  {busy === "prototype"
                    ? "正在根据需求、流程图与参考信息构建可点击页面，请稍候。"
                    : "点击左侧「生成交互原型」即可在此直接体验可点击原型；若无需交互原型，可直接点「仅携带参考内容生成 PRD」"}
                </p>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Collapsible auto-captured prototype screenshots (default collapsed) */}
      {hasPrototype && !isPreviewExpanded && (
        <section
          onPointerMove={handleCardLightMove}
          className="mac-card ambra-light-card p-4 sm:px-6 sm:py-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#18181b]">
                <Camera className="h-4 w-4 shrink-0 text-[#52525b]" />
                <span>将嵌入 PRD 的原型配图（{prototypeCaptures.length} 张）</span>
              </div>
              <span className="text-xs text-[#71717a]">
                {busy === "prototype-capture"
                  ? "正在自动截屏…"
                  : "生成 PRD 时将自动插入对应章节，可点图放大、修改图注或删除不需要的图"}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRecapturePrototype}
                disabled={actionLocked}
                className="mac-btn-secondary px-3 py-1.5 text-xs"
              >
                {busy === "prototype-capture" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#18181b]" />
                ) : (
                  <Camera className="h-3.5 w-3.5 text-[#18181b]" />
                )}
                <span>重新截屏</span>
              </button>

              <button
                type="button"
                aria-expanded={capturesOpen}
                onClick={() => setCapturesOpen((prev) => !prev)}
                className="mac-btn-subtle px-3 py-1.5 text-xs"
              >
                <span>{capturesOpen ? "收起" : "展开管理"}</span>
                {capturesOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          {capturesOpen && (
            <div className="mt-4 border-t border-black/[0.08] pt-4">
              {prototypeCaptures.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {prototypeCaptures.map((cap, index) => (
                    <div
                      key={cap.id}
                      className="mac-subcard group relative flex flex-col overflow-hidden"
                    >
                      <div className="relative h-40 w-full overflow-hidden bg-white/85">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={cap.dataUrl}
                          alt={cap.title || `原型图 ${index + 1}`}
                          className="h-full w-full object-contain transition duration-300 ease-out group-hover:scale-[1.03]"
                        />
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2.5 bg-black/0 backdrop-blur-0 transition-[background-color,backdrop-filter] duration-200 ease-out group-hover:pointer-events-auto group-hover:bg-black/45 group-hover:backdrop-blur-[2px] group-focus-within:pointer-events-auto group-focus-within:bg-black/45 group-focus-within:backdrop-blur-[2px]">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewImage({
                                src: cap.dataUrl,
                                title: cap.title || `原型图 ${index + 1}`,
                              })
                            }
                            aria-label={`放大查看原型图 ${index + 1}`}
                            title="放大查看"
                            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/95 px-3.5 text-xs font-medium text-[#18181b] opacity-0 shadow-md translate-y-2 scale-95 transition-all duration-200 ease-out delay-0 hover:bg-white group-hover:translate-y-0 group-hover:scale-100 group-hover:opacity-100 group-hover:delay-75 group-focus-within:translate-y-0 group-focus-within:scale-100 group-focus-within:opacity-100"
                          >
                            <Maximize2 className="h-3.5 w-3.5" />
                            <span>放大</span>
                          </button>
                          {!readOnly && (
                            <button
                              type="button"
                              aria-label={`删除原型图 ${index + 1}`}
                              title="删除此配图（不嵌入 PRD）"
                              disabled={actionLocked}
                              onClick={() => onRemoveCapture(cap.id)}
                              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-red-600/95 px-3.5 text-xs font-medium text-white opacity-0 shadow-md translate-y-2 scale-95 transition-all duration-200 ease-out delay-0 hover:bg-red-600 group-hover:translate-y-0 group-hover:scale-100 group-hover:opacity-100 group-hover:disabled:opacity-45 group-hover:delay-150 group-focus-within:translate-y-0 group-focus-within:scale-100 group-focus-within:opacity-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>删除</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="border-t border-black/[0.06] p-2.5">
                        <input
                          value={cap.title}
                          aria-label={`原型图 ${index + 1} 图注名称`}
                          disabled={actionLocked}
                          onChange={(event) =>
                            onUpdateCapture(cap.id, {
                              title: event.target.value,
                            })
                          }
                          placeholder="输入配图标题（将用作 PRD 图注）"
                          className="mac-input w-full rounded-lg px-2.5 py-1.5 text-xs font-medium"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#71717a]">
                  暂无自动截屏结果，可点击右上角「重新截屏」重新抓取交互页面。
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {previewImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={previewImage.title || "查看大图"}
          onClick={(event) => {
            if (event.target === event.currentTarget) setPreviewImage(null);
          }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/35 p-4 backdrop-blur-md"
        >
          <div className="mac-card flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden bg-white/95 shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-black/[0.08] px-5 py-3">
              <span className="truncate text-sm font-semibold text-[#18181b]">
                {previewImage.title || "图片预览"}
              </span>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                aria-label="关闭大图预览"
                className="mac-btn-icon h-8 w-8 shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[#f8f9fb] p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewImage.src}
                alt={previewImage.title || "图片预览"}
                className="max-h-[78vh] w-auto rounded-lg border border-black/[0.08] bg-white object-contain shadow-sm"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
