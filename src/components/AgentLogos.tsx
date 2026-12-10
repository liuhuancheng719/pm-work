"use client";

import React from "react";
import type { AgentCliId } from "@/types/workbench";

interface AgentLogoProps {
  agentId: AgentCliId;
  className?: string;
}

const AGENT_LOGO_META: Record<
  AgentCliId,
  { src: string; imgClass: string }
> = {
  codex: {
    src: "/agent-logos/openai.svg",
    imgClass: "h-[60%] w-[60%]",
  },
  qoderclicn: {
    src: "/agent-logos/qoder-cn.svg",
    imgClass: "h-[60%] w-[60%]",
  },
  qodercli: {
    src: "/agent-logos/qoder.svg",
    imgClass: "h-[60%] w-[60%]",
  },
  antigravity: {
    src: "/agent-logos/antigravity.svg",
    imgClass: "h-[62%] w-[62%]",
  },
  codebuddy: {
    src: "/agent-logos/codebuddy.svg",
    imgClass: "h-[74%] w-[74%] rounded-[5px]",
  },
  claude: {
    src: "/agent-logos/claude.svg",
    imgClass: "h-[62%] w-[62%]",
  },
  gemini: {
    src: "/agent-logos/gemini.svg",
    imgClass: "h-[62%] w-[62%]",
  },
  grok: {
    src: "/agent-logos/grok.svg",
    imgClass: "h-[60%] w-[60%]",
  },
  minimax: {
    src: "/agent-logos/minimax.svg",
    imgClass: "h-[62%] w-[62%]",
  },
  deepseek: {
    src: "/agent-logos/deepseek.svg",
    imgClass: "h-[64%] w-[64%]",
  },
  glm: {
    src: "/agent-logos/glm.svg",
    imgClass: "h-[64%] w-[64%]",
  },
  trae: {
    src: "/agent-logos/trae.svg",
    imgClass: "h-[64%] w-[64%]",
  },
  hermes: {
    src: "/agent-logos/hermes.svg",
    imgClass: "h-[64%] w-[64%]",
  },
  cursor: {
    src: "/agent-logos/cursor.svg",
    imgClass: "h-[62%] w-[62%]",
  },
  opencode: {
    src: "/agent-logos/opencode.svg",
    imgClass: "h-[60%] w-[60%]",
  },
  copilot: {
    src: "/agent-logos/copilot.svg",
    imgClass: "h-[62%] w-[62%]",
  },
  qwen: {
    src: "/agent-logos/qwen.svg",
    imgClass: "h-[62%] w-[62%]",
  },
  kimi: {
    src: "/agent-logos/kimi.svg",
    imgClass: "h-[62%] w-[62%]",
  },
};

export function AgentLogo({ agentId, className = "h-8 w-8" }: AgentLogoProps) {
  const meta = AGENT_LOGO_META[agentId];
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-[10px] border border-black/[0.08] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={meta.src}
        alt=""
        aria-hidden="true"
        draggable={false}
        className={`select-none object-contain ${meta.imgClass}`}
      />
    </span>
  );
}
