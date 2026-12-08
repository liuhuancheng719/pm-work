"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, RotateCcw } from "lucide-react";
import {
  CodeAndKbVisual,
  InboundMcpVisual,
  IntakeLaneVisual,
  IntakeSourcesVisual,
  PrdGateStackVisual,
  PrototypeTableVisual,
} from "@/components/cover/CoverBentoVisuals";

const STAGE_W = 1292;
const STAGE_H = 726.75;
const DURATION = 2.22;
const REST = Math.exp(-2.02 * DURATION);

// Exact Hero center on 1292 x 726.75 slide so camera zooms smoothly out from Hero
const HERO_ORIGIN_X = 593;
const HERO_ORIGIN_Y = 269;

const clamp = (v: number, min = 0, max = 1) => Math.max(min, Math.min(max, v));

function DeskPill({ kind }: { kind: "intake" | "workbench" | "both" }) {
  const styles =
    kind === "intake"
      ? "bg-[#e8f1ff] text-[#1d4ed8]"
      : kind === "workbench"
        ? "bg-[#f1f2f5] text-[#3f3f46]"
        : "bg-[#ede9fe] text-[#6d28d9]";
  const label =
    kind === "intake" ? "接单台" : kind === "workbench" ? "工作台" : "双台联动";
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-normal ${styles}`}
    >
      {label}
    </span>
  );
}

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
    id: "prd-gate",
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
          <PrdGateStackVisual />
        </div>
        <div className="mt-2.5">
          <div className="flex items-center justify-center gap-1.5">
            <h2 className="text-[17.5px] font-bold tracking-[-0.02em] text-[#18191d]">
              PRD 成稿与门禁
            </h2>
            <DeskPill kind="workbench" />
          </div>
          <p className="mt-0.5 text-[11px] font-medium text-[#86868b]">
            AI 审查 · 五维门禁 · Word 导出
          </p>
        </div>
      </div>
    ),
  },
  {
    id: "intake-sources",
    x: 334,
    y: 15,
    w: 306,
    h: 154,
    dx: 0,
    dy: -145,
    delay: 0.16,
    content: (
      <div className="flex h-full w-full flex-col items-center justify-between px-4 py-3 text-center">
        <div className="flex w-full flex-1 items-center justify-center">
          <IntakeSourcesVisual />
        </div>
        <div className="mt-1.5 flex items-center justify-center gap-1.5">
          <h2 className="text-[16.5px] font-bold tracking-[-0.02em] text-[#18191d]">
            多源需求入池
          </h2>
          <DeskPill kind="intake" />
        </div>
      </div>
    ),
  },
  {
    id: "code-kb",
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
          <CodeAndKbVisual />
        </div>
        <div className="mt-1.5 flex items-center justify-center gap-1.5">
          <h2 className="text-[16.5px] font-bold tracking-[-0.02em] text-[#18191d]">
            代码与知识库
          </h2>
          <DeskPill kind="both" />
        </div>
      </div>
    ),
  },
  {
    id: "inbound-mcp",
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
          <InboundMcpVisual />
        </div>
        <div className="mt-1.5 flex items-center justify-center gap-1.5">
          <h2 className="text-[16.5px] font-bold tracking-[-0.02em] text-[#18191d]">
            对外 MCP 接单
          </h2>
          <DeskPill kind="intake" />
        </div>
      </div>
    ),
  },
  {
    id: "intake-desk",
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
          <IntakeLaneVisual />
        </div>
        <div className="mt-2.5">
          <div className="flex items-center justify-center gap-1.5">
            <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[#18191d]">
              接单台泳道
            </h2>
            <DeskPill kind="intake" />
          </div>
          <p className="mt-0.5 text-[11.5px] font-medium text-[#86868b]">
            工单状态管理 · 代码预检 · 一键流向工作台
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
          <div className="flex items-center justify-center gap-1.5">
            <h2 className="text-[17.5px] font-bold tracking-[-0.02em] text-[#18191d]">
              交互原型与标注
            </h2>
            <DeskPill kind="workbench" />
          </div>
          <p className="mt-0.5 text-[11px] font-medium text-[#86868b]">
            可点击预览 · 参考图精修 · 自动截屏
          </p>
        </div>
      </div>
    ),
  },
  {
    id: "clarify-flow",
    x: 334,
    y: 369,
    w: 518,
    h: 166,
    dx: 0,
    dy: 135,
    delay: 0.18,
    content: (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 px-5 text-center">
        <div className="flex items-center justify-center gap-2">
          <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[#18191d]">
            AI 澄清与业务流程图
          </h2>
          <DeskPill kind="workbench" />
        </div>
        <div className="flex items-center justify-center gap-2.5">
          <span className="rounded-xl bg-[#f1f2f5] px-3.5 py-2 text-[13px] font-semibold text-[#18191d]">
            多轮边界澄清
          </span>
          <span className="text-[12px] font-semibold text-[#6e56cf]">
            Mermaid 推演 →
          </span>
          <span className="rounded-xl bg-[#f1f2f5] px-3.5 py-2 text-[13px] font-semibold text-[#18191d]">
            流程图微调与入稿
          </span>
        </div>
        <p className="text-[11px] text-[#86868b]">
          支持语音录入 · 历史版本回溯 · 高清 PNG 自动嵌入
        </p>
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
          接着做。
        </div>
        <p className="text-[11.5px] text-[#6e6e73]">
          工单与草稿随时挂起恢复，历史 PRD 自动归档。
        </p>
        <div className="mt-1 flex items-center justify-center gap-1.5">
          <h2 className="text-[16px] font-bold tracking-[-0.02em] text-[#18191d]">
            需求池与历史归档
          </h2>
          <DeskPill kind="both" />
        </div>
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
            ["接单台", "多源入池"],
            ["接单台", "预检澄清"],
            ["工作台", "图与原型"],
            ["工作台", "成稿门禁"],
          ].map(([desk, label]) => (
            <div
              key={label}
              className="flex flex-col items-center justify-center rounded-xl bg-[#f2f3f6] px-2 py-2.5"
            >
              <span
                className={`text-[10px] font-semibold ${
                  desk === "接单台" ? "text-[#1d4ed8]" : "text-[#6e6e73]"
                }`}
              >
                {desk}
              </span>
              <span className="mt-0.5 text-[14px] font-bold text-[#18191d]">
                {label}
              </span>
            </div>
          ))}
        </div>
        <h2 className="text-[17px] font-bold tracking-[-0.02em] text-[#18191d]">
          接单台 × 工作台全链路闭环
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

  // Fit 1292x726.75 Keynote stage responsively into viewport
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
        className="pointer-events-none relative isolate aspect-video overflow-hidden"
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
            {/* Center Hero Iridescent Card */}
            <div
              className="absolute flex flex-col items-center justify-center overflow-hidden rounded-[24px] text-center text-white shadow-[0_14px_38px_rgba(77,98,200,0.22)]"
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
                从接单到 PRD。
              </h1>
              <p className="mt-3.5 flex items-center gap-5 text-[15px] font-medium tracking-[0.06em] text-white/92">
                <span>接单台</span>
                <span className="opacity-55">·</span>
                <span>工作台</span>
                <span className="opacity-55">·</span>
                <span>AI 门禁</span>
              </p>
            </div>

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

      {/* Single Entry + Replay Floating Keynote Controls */}
      <div
        className={`fixed bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 transition-all duration-500 ${
          finished
            ? "translate-y-0 opacity-100"
            : "pointer-events-none translate-y-2 opacity-0"
        }`}
      >
        <Link
          href="/workbench?mode=intake"
          className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-[#1d1d1f]/88 px-5 py-2 text-[13px] font-medium text-white shadow-[0_10px_28px_rgba(0,0,0,0.2)] backdrop-blur-xl transition hover:bg-[#1d1d1f] active:scale-[0.98]"
        >
          <span>点击进入</span>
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
