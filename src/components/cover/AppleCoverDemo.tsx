"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, RotateCcw } from "lucide-react";
import {
  AutoCaptureLensVisual,
  ClarifyBubblesVisual,
  CodeKnowledgeVisual,
  PrdStackVisual,
  PrototypeTableVisual,
  WorkbenchControlsVisual,
} from "@/components/cover/CoverBentoVisuals";

const STAGE_W = 1292;
const STAGE_H = 726.75;
const DURATION = 2.22;
const REST = Math.exp(-2.02 * DURATION);

// Exact Hero center on 1292 x 726.75 slide so camera zooms smoothly out from Hero
const HERO_ORIGIN_X = 593;
const HERO_ORIGIN_Y = 269;

const clamp = (v: number, min = 0, max = 1) => Math.max(min, Math.min(max, v));

interface TileSpec {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  dx: number;
  dy: number;
  delay: number;
  content: React.ReactNode;
}

const OUTER_TILES: TileSpec[] = [
  {
    id: "prd-stack",
    x: 16,
    y: 15,
    w: 306,
    h: 342,
    dx: -155,
    dy: -28,
    delay: 0.28,
    content: (
      <div className="flex h-full w-full flex-col items-center justify-between px-4 py-4 text-center">
        <div className="flex w-full flex-1 items-center justify-center">
          <PrdStackVisual />
        </div>
        <div className="mt-2.5">
          <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[#18191d]">
            规范 PRD 成稿
          </h2>
          <p className="mt-0.5 text-[11.5px] font-medium text-[#86868b]">
            中文规范 · Word 导出
          </p>
        </div>
      </div>
    ),
  },
  {
    id: "clarify",
    x: 334,
    y: 15,
    w: 306,
    h: 154,
    dx: 0,
    dy: -145,
    delay: 0.16,
    content: (
      <div className="flex h-full w-full flex-col items-center justify-between px-4 py-3.5 text-center">
        <div className="flex w-full flex-1 items-center justify-center">
          <ClarifyBubblesVisual />
        </div>
        <h2 className="mt-1.5 text-[17px] font-bold tracking-[-0.02em] text-[#18191d]">
          需求澄清
        </h2>
      </div>
    ),
  },
  {
    id: "knowledge",
    x: 652,
    y: 15,
    w: 306,
    h: 154,
    dx: 0,
    dy: -145,
    delay: 0.24,
    content: (
      <div className="flex h-full w-full flex-col items-center justify-between px-4 py-3 text-center">
        <div className="flex w-full flex-1 items-center justify-center">
          <CodeKnowledgeVisual />
        </div>
        <h2 className="mt-1.5 text-[17px] font-bold tracking-[-0.02em] text-[#18191d]">
          代码知识库
        </h2>
      </div>
    ),
  },
  {
    id: "capture",
    x: 970,
    y: 15,
    w: 306,
    h: 154,
    dx: 140,
    dy: -90,
    delay: 0.52,
    content: (
      <div className="flex h-full w-full flex-col items-center justify-between px-4 py-3 text-center">
        <div className="flex w-full flex-1 items-center justify-center">
          <AutoCaptureLensVisual />
        </div>
        <h2 className="mt-1.5 text-[17px] font-bold tracking-[-0.02em] text-[#18191d]">
          自动截图标注
        </h2>
      </div>
    ),
  },
  {
    id: "workbench",
    x: 864,
    y: 181,
    w: 412,
    h: 354,
    dx: 160,
    dy: 0,
    delay: 0.34,
    content: (
      <div className="flex h-full w-full flex-col items-center justify-between px-5 py-4 text-center">
        <div className="flex w-full flex-1 items-center justify-center">
          <WorkbenchControlsVisual />
        </div>
        <div className="mt-2.5">
          <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[#18191d]">
            智能工作台
          </h2>
          <p className="mt-0.5 text-[11.5px] font-medium text-[#86868b]">
            语音 · 匹配 · 草稿保存
          </p>
        </div>
      </div>
    ),
  },
  {
    id: "prototype",
    x: 16,
    y: 369,
    w: 306,
    h: 342,
    dx: -155,
    dy: 45,
    delay: 0.46,
    content: (
      <div className="flex h-full w-full flex-col items-center justify-between px-4 py-4 text-center">
        <div className="flex w-full flex-1 items-center justify-center">
          <PrototypeTableVisual />
        </div>
        <div className="mt-2.5">
          <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[#18191d]">
            交互原型
          </h2>
          <p className="mt-0.5 text-[11.5px] font-medium text-[#86868b]">
            可点击预览 · 参考图精修
          </p>
        </div>
      </div>
    ),
  },
  {
    id: "flowchart",
    x: 334,
    y: 369,
    w: 518,
    h: 166,
    dx: 0,
    dy: 135,
    delay: 0.18,
    content: (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3.5 px-5 text-center">
        <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[#18191d]">
          业务流程图
        </h2>
        <div className="flex items-center justify-center gap-3">
          <span className="rounded-xl bg-[#f1f2f5] px-4 py-2 text-[13.5px] font-semibold text-[#18191d]">
            自然语言描述
          </span>
          <span className="text-[12px] font-semibold text-[#6e56cf]">
            Mermaid 推演 →
          </span>
          <span className="rounded-xl bg-[#f1f2f5] px-4 py-2 text-[13.5px] font-semibold text-[#18191d]">
            高清图入稿
          </span>
        </div>
      </div>
    ),
  },
  {
    id: "memory",
    x: 334,
    y: 547,
    w: 412,
    h: 164,
    dx: 0,
    dy: 148,
    delay: 0.42,
    content: (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-5 text-center">
        <div className="text-[34px] font-extrabold leading-tight tracking-[-0.03em] text-[#7059c4]">
          接着写。
        </div>
        <p className="text-[12px] text-[#6e6e73]">
          一键挂起至需求池，随时恢复进度。
        </p>
        <h2 className="mt-1 text-[16px] font-bold tracking-[-0.02em] text-[#18191d]">
          持续的需求记忆
        </h2>
      </div>
    ),
  },
  {
    id: "pipeline",
    x: 758,
    y: 547,
    w: 518,
    h: 164,
    dx: 115,
    dy: 135,
    delay: 0.58,
    content: (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-5 text-center">
        <div className="grid w-full grid-cols-4 gap-2">
          {[
            ["Step 01", "澄清"],
            ["Step 02", "绘图"],
            ["Step 03", "原型"],
            ["Step 04", "成稿"],
          ].map(([step, label]) => (
            <div
              key={step}
              className="flex flex-col items-center justify-center rounded-xl bg-[#f2f3f6] px-2 py-2.5"
            >
              <span className="text-[10px] font-medium text-[#86868b]">{step}</span>
              <span className="mt-0.5 text-[15px] font-bold text-[#18191d]">{label}</span>
            </div>
          ))}
        </div>
        <h2 className="text-[17px] font-bold tracking-[-0.02em] text-[#18191d]">
          全链路闭环交付
        </h2>
      </div>
    ),
  },
];

export function AppleCoverDemo() {
  const stageRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const tileRefs = useRef<(HTMLElement | null)[]>([]);
  const rafRef = useRef<number>(0);
  const [finished, setFinished] = useState(false);

  const paint = useCallback((t: number) => {
    const board = boardRef.current;
    if (!board) return;
    const zoom =
      1 + (0.512 * (Math.exp(-2.02 * Math.min(DURATION, t)) - REST)) / (1 - REST);
    board.style.transform = `scale(${zoom})`;

    OUTER_TILES.forEach((tile, i) => {
      const el = tileRefs.current[i];
      if (!el) return;
      const p = clamp((t - tile.delay) / 0.91);
      const travel = (1 - p) ** 3;
      el.style.opacity = String(p * p * (3 - 2 * p));
      el.style.transform =
        p === 1
          ? "none"
          : `translate3d(${tile.dx * travel}px, ${tile.dy * travel}px, 0)`;
    });
  }, []);

  const play = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    setFinished(false);
    paint(0);
    let start: number | undefined;
    const tick = (now: number) => {
      if (start === undefined) start = now;
      const t = (now - start) / 1000;
      paint(t);
      if (t < DURATION) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setFinished(true);
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [paint]);

  // Fit 1292x726.75 Keynote stage responsively into viewport (matches visionOS-摘要页.html)
  useEffect(() => {
    const stage = stageRef.current;
    const frame = frameRef.current;
    if (!stage || !frame) return;
    const fit = () => {
      frame.style.transform = `scale(${stage.clientWidth / STAGE_W})`;
    };
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    fit();
    return () => ro.disconnect();
  }, []);

  // Run opening Keynote pullback animation on mount
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      paint(DURATION);
      setFinished(true);
    } else {
      play();
    }
    return () => cancelAnimationFrame(rafRef.current);
  }, [paint, play]);

  // Press Space to replay animation
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Space" && !event.repeat) {
        event.preventDefault();
        play();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [play]);

  return (
    <div className="grid h-screen w-screen place-items-center overflow-hidden bg-[#e7e7e9] text-[#18191d] select-none">
      <main
        ref={stageRef}
        aria-label="PM Work 功能摘要封面"
        onClick={play}
        title="点击空白处或按空格键重播动效"
        className="relative isolate aspect-video overflow-hidden"
        style={{ width: "min(100vw, 177.77778dvh)" }}
      >
        <div
          ref={frameRef}
          className="absolute top-0 left-0 origin-top-left"
          style={{ width: STAGE_W, height: STAGE_H }}
        >
          <div
            ref={boardRef}
            className="absolute top-0 left-0 will-change-transform"
            style={{
              width: STAGE_W,
              height: STAGE_H,
              transformOrigin: `${HERO_ORIGIN_X}px ${HERO_ORIGIN_Y}px`,
            }}
          >
            {/* Center Hero Iridescent Card (exact visionOS Keynote mesh gradient) */}
            <Link
              href="/workbench"
              onClick={(e) => e.stopPropagation()}
              className="absolute flex flex-col items-center justify-center overflow-hidden rounded-[24px] text-center text-white shadow-[0_14px_38px_rgba(77,98,200,0.22)] transition-shadow duration-300 hover:shadow-[0_20px_48px_rgba(77,98,200,0.32)]"
              style={{
                left: 334,
                top: 181,
                width: 518,
                height: 176,
                background:
                  "radial-gradient(ellipse 75% 108% at 70% -53%, transparent 97%, #ffffff1a 99%, transparent 100%), radial-gradient(ellipse 72% 115% at 35% 145%, #53589d 0%, #645b9f 38%, #79669c6b 87%, transparent 89%), radial-gradient(ellipse 60% 96% at 84% 9%, #8dd7c8 0%, #81b4ba 38%, transparent 86%), radial-gradient(ellipse 58% 90% at 100% 95%, #dfb389 0%, #c4b09e 40%, transparent 91%), linear-gradient(153deg, #90adeb 4%, #8392c9 37%, #9c90b0 70%, #c6ac9e)",
              }}
            >
              <h1
                className="m-0 text-[46px] font-semibold leading-none tracking-[-0.035em] text-white whitespace-nowrap"
                style={{ textShadow: "0 3px 12px #27335340" }}
              >
                从想法到 PRD。
              </h1>
              <p className="mt-3.5 flex items-center gap-6 text-[15px] font-medium tracking-[0.08em] text-white/92">
                <span>澄清</span>
                <span>流程</span>
                <span>原型</span>
                <span>交付</span>
              </p>
            </Link>

            {/* 9 Surrounding Animated Bento Cards */}
            {OUTER_TILES.map((tile, index) => (
              <article
                key={tile.id}
                ref={(el) => {
                  tileRefs.current[index] = el;
                }}
                className="absolute isolate overflow-hidden rounded-[24px] bg-white opacity-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)] will-change-transform"
                style={{
                  left: tile.x,
                  top: tile.y,
                  width: tile.w,
                  height: tile.h,
                }}
              >
                {tile.content}
              </article>
            ))}
          </div>
        </div>
      </main>

      {/* Subtle Floating Keynote Controls (fade in cleanly after pullback settles) */}
      <div
        className={`fixed bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 transition-all duration-500 ${
          finished
            ? "translate-y-0 opacity-100"
            : "pointer-events-none translate-y-2 opacity-0"
        }`}
      >
        <Link
          href="/workbench"
          className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-[#1d1d1f]/84 px-5 py-2 text-[13px] font-medium text-white shadow-[0_10px_28px_rgba(0,0,0,0.2)] backdrop-blur-xl transition hover:bg-[#1d1d1f] active:scale-[0.98]"
        >
          <span>进入 PM Work</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
        <button
          type="button"
          onClick={play}
          aria-label="重播动画"
          title="重播动画（空格）"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-[#1d1d1f]/78 text-white shadow-[0_10px_28px_rgba(0,0,0,0.18)] backdrop-blur-xl transition hover:bg-[#1d1d1f] active:scale-95"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
