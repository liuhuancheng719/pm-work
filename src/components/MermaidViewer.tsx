"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import mermaid from "mermaid";
import { Download, ExternalLink, X } from "lucide-react";
import { handleCardLightMove } from "@/components/ExpandDock";
import { svgToPngBlob } from "@/lib/mermaid-export";

interface MermaidViewerProps {
  code: string;
  interactive?: boolean;
  imageDataUrl?: string;
  htmlUrl?: string;
  headerAction?: React.ReactNode;
}

export function MermaidViewer({
  code,
  interactive = false,
  imageDataUrl,
  htmlUrl,
  headerAction,
}: MermaidViewerProps) {
  const uid = useId().replace(/:/g, "_");
  const [svg, setSvg] = useState("");
  const [view, setView] = useState<"diagram" | "source">("diagram");
  const showSource = interactive && Boolean(code.trim()) && view === "source";
  const [error, setError] = useState("");
  const [exportError, setExportError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const Preview = interactive ? "button" : "div";

  const hasSkillImage = Boolean(imageDataUrl && imageDataUrl.startsWith("data:image/"));

  useEffect(() => {
    let cancelled = false;
    async function render() {
      if (!code.trim() || hasSkillImage) {
        setSvg("");
        setError("");
        return;
      }
      try {
        mermaid.initialize({
          startOnLoad: false,
          theme: "default",
          securityLevel: "strict",
          // SVG text stays readable when the diagram is rasterized on canvas.
          htmlLabels: !interactive,
        });
        const { svg: rendered } = await mermaid.render(`mmd_${uid}`, code);
        if (!cancelled) {
          setSvg(rendered);
          setExportError("");
          setError("");
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Mermaid 语法解析失败");
        }
      }
    }
    render();
    return () => {
      cancelled = true;
    };
  }, [code, uid, interactive, hasSkillImage]);

  function download(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadSkillPng() {
    if (!imageDataUrl) return;
    const link = document.createElement("a");
    link.href = imageDataUrl;
    link.download = "flowchart.png";
    link.click();
  }

  async function downloadPng() {
    if (hasSkillImage) {
      downloadSkillPng();
      return;
    }
    setExportError("");
    try {
      const blob = await svgToPngBlob(svg);
      download(blob, "flowchart.png");
    } catch {
      setExportError("PNG 导出失败，请重试");
    }
  }

  const canExport = (hasSkillImage || Boolean(svg)) && !error;
  const largePreviewSrc = hasSkillImage
    ? imageDataUrl
    : svg
      ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
      : "";

  return (
    <div onPointerMove={handleCardLightMove} className="mac-card ambra-light-card flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.08] px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold tracking-wide text-[#18181b]">
            流程图实时预览
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {interactive && code.trim() && (
            <div role="group" aria-label="预览方式" className="mac-segmented">
              {([
                ["diagram", "流程图"],
                ["source", "Mermaid 源码"],
              ] as const).map(([option, label]) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={view === option}
                  onClick={() => setView(option)}
                  className={view === option ? "mac-segmented-item-active" : "mac-segmented-item"}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {htmlUrl && !error && (
            <a
              href={htmlUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mac-btn-secondary h-8 px-3"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[#18181b]" />
              网页打开
            </a>
          )}
          {canExport && (
            <button
              onClick={interactive ? downloadPng : () =>
                download(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), "flowchart.svg")
              }
              className="mac-btn-secondary h-8 px-3"
            >
              <Download className="h-3.5 w-3.5 text-[#18181b]" />
              导出 {interactive ? "PNG" : "SVG"}
            </button>
          )}
          {headerAction}
        </div>
      </div>
      {exportError && <p role="alert" className="px-4 pt-2 text-xs text-red-700">{exportError}</p>}
      <div className="flex flex-1 items-center justify-center overflow-auto p-4">
        {showSource ? (
          <pre
            aria-label="Mermaid 源码"
            tabIndex={0}
            className="mac-input max-h-[65vh] w-full min-w-0 self-start overflow-auto p-4 font-mono text-xs leading-relaxed text-[#18181b] focus-visible:outline-2 focus-visible:outline-black/30"
          >
            {code}
          </pre>
        ) : hasSkillImage ? (
          <Preview
            type={interactive ? "button" : undefined}
            aria-label={interactive ? "放大流程图" : undefined}
            onClick={interactive ? () => dialog.current?.showModal() : undefined}
            className={`max-w-full overflow-auto rounded-2xl border border-white/85 bg-white p-3 shadow-[0_8px_28px_rgba(15,23,42,0.08)] ${interactive ? "cursor-zoom-in focus-visible:outline-2 focus-visible:outline-black/30" : ""}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageDataUrl}
              alt="业务流程图"
              className="max-h-[540px] w-auto max-w-full object-contain"
            />
          </Preview>
        ) : error ? (
          <div className="rounded-xl border border-red-300/80 bg-red-50/85 p-4 text-xs text-red-800">
            <div className="font-semibold">流程图渲染失败，请检查 Mermaid 语法：</div>
            <pre className="mt-1 whitespace-pre-wrap">{error}</pre>
          </div>
        ) : svg ? (
          <Preview
            type={interactive ? "button" : undefined}
            aria-label={interactive ? "放大流程图" : undefined}
            onClick={interactive ? () => dialog.current?.showModal() : undefined}
            className={`max-w-full overflow-auto rounded-2xl border border-white/85 bg-white p-4 shadow-[0_8px_28px_rgba(15,23,42,0.08)] ${interactive ? "cursor-zoom-in focus-visible:outline-2 focus-visible:outline-black/30" : ""}`}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        ) : (
          <span className="text-sm text-[#71717a]">点击「生成流程图」后在此预览</span>
        )}
      </div>
      {interactive && largePreviewSrc && !error && (
        <dialog
          ref={dialog}
          aria-label="流程图大图"
          className="mac-modal m-auto max-h-[92dvh] w-[min(96vw,1200px)] max-w-none overflow-hidden backdrop:bg-black/25 backdrop:backdrop-blur-md"
        >
          <div className="flex items-center justify-between border-b border-black/[0.08] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#18181b]">流程图大图</h2>
            <button
              type="button"
              aria-label="关闭大图"
              onClick={() => dialog.current?.close()}
              className="mac-btn-icon p-1.5"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="max-h-[calc(92dvh-3.5rem)] overflow-auto bg-white p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={largePreviewSrc}
              alt="放大的业务流程图"
              className="mx-auto w-full max-w-full object-contain"
            />
          </div>
        </dialog>
      )}
    </div>
  );
}
