"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, SkipForward } from "lucide-react";

export interface LiquidStepItem<T extends number = number> {
  step: T;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  disabled?: boolean;
  skipped?: boolean;
}

interface LiquidStepperProps<T extends number> {
  steps: LiquidStepItem<T>[];
  currentStep: T;
  onSelect: (step: T) => void;
}

interface PillRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function LiquidStepper<T extends number>({
  steps,
  currentStep,
  onSelect,
}: LiquidStepperProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<T, HTMLButtonElement>>(new Map());
  const prevStepRef = useRef<T>(currentStep);
  const [rect, setRect] = useState<PillRect | null>(null);
  const [stretching, setStretching] = useState(false);

  const measure = () => {
    const container = containerRef.current;
    const activeBtn = itemRefs.current.get(currentStep);
    if (!container || !activeBtn) return;
    const cBox = container.getBoundingClientRect();
    const bBox = activeBtn.getBoundingClientRect();
    setRect({
      left: bBox.left - cBox.left,
      top: bBox.top - cBox.top,
      width: bBox.width,
      height: bBox.height,
    });
  };

  useLayoutEffect(() => {
    measure();
    if (prevStepRef.current !== currentStep) {
      prevStepRef.current = currentStep;
      setStretching(true);
      const timer = window.setTimeout(() => setStretching(false), 240);
      return () => window.clearTimeout(timer);
    }
  }, [currentStep]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(container);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStep]);

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label="工作流步骤"
      className="relative grid w-full grid-cols-2 gap-2 rounded-[14px] border border-white/80 bg-white/30 p-1.5 backdrop-blur-xl sm:grid-cols-4"
      style={{
        boxShadow:
          "inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 8px 24px rgba(15, 23, 42, 0.05)",
      }}
    >
      {/* 01 Liquid frosted-glass sliding pill with directional stretch & spring settle */}
      {rect && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-0 rounded-[10px] border border-white/95 bg-gradient-to-b from-white/92 via-white/76 to-white/60"
          style={{
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            transform: stretching ? "scaleX(1.06) scaleY(0.94)" : "scaleX(1) scaleY(1)",
            transition:
              "left 440ms cubic-bezier(0.34, 1.38, 0.64, 1), top 440ms cubic-bezier(0.34, 1.38, 0.64, 1), width 440ms cubic-bezier(0.34, 1.38, 0.64, 1), height 440ms cubic-bezier(0.34, 1.38, 0.64, 1), transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
            boxShadow:
              "inset 0 1px 0 rgba(255, 255, 255, 1), 0 8px 22px rgba(15, 23, 42, 0.09), 0 1px 4px rgba(15, 23, 42, 0.05)",
          }}
        />
      )}

      {steps.map((s) => {
        const Icon = s.icon;
        const active = currentStep === s.step;
        const skipped = !active && Boolean(s.skipped);
        const passed = !skipped && currentStep > s.step;
        return (
          <button
            key={s.step}
            ref={(el) => {
              if (el) itemRefs.current.set(s.step, el);
              else itemRefs.current.delete(s.step);
            }}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={s.disabled}
            title={skipped ? `${s.shortLabel}（已跳过）` : undefined}
            onClick={() => onSelect(s.step)}
            className={`relative z-10 flex min-w-0 items-center gap-2.5 rounded-[10px] px-3.5 py-2.5 text-left transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-45 sm:px-4 ${
              active
                ? "text-[#18181b]"
                : skipped
                  ? "text-[#71717a]"
                  : passed
                    ? "text-[#3f3f46] hover:text-[#18181b]"
                    : "text-[#71717a] hover:text-[#18181b]"
            }`}
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-all duration-200 ${
                active
                  ? "bg-[#18181b] text-white shadow-[0_3px_10px_rgba(15,23,42,0.22)]"
                  : skipped
                    ? "border border-dashed border-black/25 bg-black/[0.04] text-[#71717a]"
                    : passed
                      ? "bg-[#27272a] text-white/90"
                      : "bg-black/[0.06] text-[#52525b]"
              }`}
            >
              {skipped ? (
                <SkipForward className="h-3.5 w-3.5 stroke-[2.2]" />
              ) : passed ? (
                <Check className="h-3.5 w-3.5 stroke-[2.5]" />
              ) : (
                `0${s.step}`
              )}
            </span>
            <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold sm:text-[13.5px]">
              <Icon
                className={`hidden h-3.5 w-3.5 shrink-0 lg:block ${
                  active ? "text-[#18181b]" : passed ? "text-[#52525b]" : "text-[#71717a]"
                }`}
              />
              <span className="min-w-0 truncate">{s.shortLabel}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
