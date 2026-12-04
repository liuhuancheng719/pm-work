"use client";

import React from "react";
import { Maximize2, Minimize2, X } from "lucide-react";

export interface ExpandableModuleMeta {
  id: string;
  label: string;
  summary: string;
  icon: React.ComponentType<{ className?: string }>;
}

export function handleCardLightMove(event: React.PointerEvent<HTMLElement>) {
  const el = event.currentTarget;
  const rect = el.getBoundingClientRect();
  el.style.setProperty("--mx", `${event.clientX - rect.left}px`);
  el.style.setProperty("--my", `${event.clientY - rect.top}px`);
}

interface ExpandToggleButtonProps {
  expanded: boolean;
  onToggle: () => void;
  label?: string;
}

export function ExpandToggleButton({
  expanded,
  onToggle,
  label,
}: ExpandToggleButtonProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      title={expanded ? "退出放大 (ESC)" : `就地放大${label ? `「${label}」` : ""}`}
      aria-label={expanded ? "退出放大" : `就地放大${label ?? "模块"}`}
      className={
        expanded
          ? "mac-btn-secondary gap-1.5 px-3 py-1.5 text-xs"
          : "mac-btn-icon h-8 w-8 shrink-0"
      }
    >
      {expanded ? (
        <>
          <X className="h-3.5 w-3.5 text-[#18181b]" />
          <span>退出放大</span>
        </>
      ) : (
        <Maximize2 className="h-3.5 w-3.5" />
      )}
    </button>
  );
}

interface ExpandThumbnailDockProps {
  modules: ExpandableModuleMeta[];
  expandedId: string | null;
  onSelect: (id: string) => void;
  onExit: () => void;
}

export function ExpandThumbnailDock({
  modules,
  expandedId,
  onSelect,
  onExit,
}: ExpandThumbnailDockProps) {
  if (!expandedId || modules.length < 2) return null;
  const others = modules.filter((m) => m.id !== expandedId);

  return (
    <div
      role="region"
      aria-label="已收起的模块缩略条"
      className="ambra-dock-enter fixed bottom-5 left-1/2 z-40 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-white/85 bg-white/65 px-3 py-2 backdrop-blur-2xl"
      style={{
        boxShadow:
          "inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 16px 40px rgba(15, 23, 42, 0.12)",
      }}
    >
      <span className="hidden pl-1.5 text-[11px] font-medium text-[#71717a] sm:inline">
        切换模块
      </span>
      {others.map((mod) => {
        const Icon = mod.icon;
        return (
          <button
            key={mod.id}
            type="button"
            onClick={() => onSelect(mod.id)}
            className="flex min-w-0 items-center gap-2.5 rounded-full border border-white/85 bg-white/60 px-3.5 py-1.5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:bg-white/90"
            style={{
              boxShadow: "0 4px 12px rgba(15, 23, 42, 0.06)",
            }}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-black/[0.06] text-[#18181b]">
              <Icon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-[#18181b]">
                {mod.label}
              </div>
              <div className="hidden max-w-[140px] truncate text-[10px] text-[#71717a] md:block">
                {mod.summary}
              </div>
            </div>
          </button>
        );
      })}
      <button
        type="button"
        onClick={onExit}
        title="恢复全部视图 (ESC)"
        className="mac-btn-subtle flex items-center gap-1 px-3 py-1.5 text-[11px]"
      >
        <Minimize2 className="h-3 w-3" />
        <span>恢复布局</span>
      </button>
    </div>
  );
}
