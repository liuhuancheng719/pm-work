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
  busy: string;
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

export function Step3Prototype({
  requirement,
  flowchartMermaid,
  selectedScreenshots,
  prototypeHtml,
  prototypePreviewUrl,
  prototypeCaptures,
  prototypeDescription,
  prototypeEditPrompt,
  busy,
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
  const [capturesOpen, setCapturesOpen] = useState(false);

  const hasPrototype = Boolean(prototypeHtml);
  const isPreviewExpanded = expandedModule === "step3-preview";

  const canGenerate = hasPrototype
    ? !busy && Boolean(prototypeEditPrompt.trim())
    : !busy &&
      Boolean(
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
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length > 0) {
      onAddScreenshots(files, false);
    }
  }

  function handlePaste(event: React.ClipboardEvent<HTMLDivElement>) {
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
      <input
        ref={fileInputRef}
        type="file"
        accept={Object.keys(PROTOTYPE_IMAGE_TYPES).join(",")}
        disabled={Boolean(busy)}
        multiple
        onChange={handleFileChange}
        className="hidden"
        aria-label="选择参考截图"
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Reference screenshots + optional instructions + actions */}
        {!isPreviewExpanded && (
          <section
            onPointerMove={handleCardLightMove}
            className="mac-card ambra-light-card flex flex-col justify-between p-5 sm:p-6 lg:col-span-5"
          >
            <div className="space-y-5">
              {/* Compact reference screenshots */}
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
                      className="mac-subcard relative overflow-hidden"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.previewUrl}
                        alt={`图 ${item.figure}：${item.name}`}
                        className="h-20 w-full bg-white/85 object-contain"
                      />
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
                      <button
                        type="button"
                        onClick={() => onRemoveScreenshot(item.id)}
                        aria-label={`移除图 ${item.figure}`}
                        disabled={Boolean(busy)}
                        className="absolute right-1.5 top-1.5 rounded-full bg-[#18181b]/80 p-1 text-white ring-1 ring-white/40 transition hover:bg-red-600/90 disabled:opacity-45"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={
                      Boolean(busy) ||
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
                </div>
              </div>

              {/* Optional description / iteration prompt */}
              <div>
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
                  disabled={Boolean(busy)}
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
              </div>
            </div>

            {/* Next step selection — unified card style with Step 1 & Step 2 */}
            <div className="mt-5 border-t border-black/[0.08] pt-4">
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
                  disabled={Boolean(busy)}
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
            </div>
          </section>
        )}

        {/* Right: Inline live interactive prototype preview */}
        <section
          onPointerMove={handleCardLightMove}
          className={`mac-card ambra-light-card flex min-w-0 flex-col p-5 sm:p-6 ${
            isPreviewExpanded
              ? "ambra-expand-enter min-h-[75vh] lg:col-span-12"
              : "lg:col-span-7"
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
              {hasPrototype && (
                <button
                  type="button"
                  onClick={onClearPrototype}
                  disabled={Boolean(busy)}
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

          <div className="mt-4 flex-1">
            {hasPrototype ? (
              <iframe
                key={prototypePreviewUrl || "inline"}
                srcDoc={prototypeHtml}
                sandbox="allow-scripts"
                title="交互原型预览"
                className={`${
                  isPreviewExpanded ? "h-[70vh]" : "h-[560px]"
                } w-full rounded-2xl border border-black/[0.08] bg-white`}
              />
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
            <div className="flex items-center gap-2.5 text-sm font-medium text-[#18181b]">
              <Camera className="h-4 w-4 shrink-0 text-[#52525b]" />
              <span>
                自动截取的交互原型图（{prototypeCaptures.length} 张）·{" "}
                {busy === "prototype-capture"
                  ? "正在自动截屏..."
                  : "已就绪，将自动嵌入 PRD"}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRecapturePrototype}
                disabled={Boolean(busy)}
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
                <span>{capturesOpen ? "收起" : "展开微调"}</span>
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
                      className="mac-subcard relative flex flex-col overflow-hidden"
                    >
                      <div className="relative h-40 w-full bg-white/85">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={cap.dataUrl}
                          alt={cap.title || `原型图 ${index + 1}`}
                          className="h-full w-full object-contain"
                        />
                        <button
                          type="button"
                          aria-label={`移除原型图 ${index + 1}`}
                          disabled={Boolean(busy)}
                          onClick={() => onRemoveCapture(cap.id)}
                          className="absolute right-2 top-2 rounded-full bg-[#18181b]/80 p-1 text-white ring-1 ring-white/40 transition hover:bg-red-600/90 disabled:opacity-45"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="space-y-2 p-3">
                        <input
                          value={cap.title}
                          disabled={Boolean(busy)}
                          onChange={(event) =>
                            onUpdateCapture(cap.id, {
                              title: event.target.value,
                            })
                          }
                          placeholder="界面名称"
                          className="mac-input w-full rounded-lg px-2.5 py-1.5 text-xs font-medium"
                        />
                        <textarea
                          rows={2}
                          value={cap.note}
                          disabled={Boolean(busy)}
                          onChange={(event) =>
                            onUpdateCapture(cap.id, {
                              note: event.target.value,
                            })
                          }
                          placeholder="界面交互说明（用于自动匹配 PRD 章节及图下说明）"
                          className="mac-input w-full resize-y rounded-lg px-2.5 py-1.5 text-xs"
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
    </div>
  );
}
