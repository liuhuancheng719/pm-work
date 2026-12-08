"use client";

import React from "react";

/** Top-left tall card visual (工作台): 3 stacked cards for PRD Spec, AI Review & Gate Review */
export function PrdGateStackVisual() {
  const layers = [
    {
      tag: "规范成稿",
      tone: "bg-[#f2f3f6] text-[#1d1d1f]",
      title: "中文 PRD 规格文档",
      desc: "自动内嵌流程图与 @图1 原型标注，一键导出标准 Word (.docx)。",
    },
    {
      tag: "AI 审查",
      tone: "bg-[#e8f1ff] text-[#1b56b3]",
      title: "多轮智能核对与定位",
      desc: "按必改 / 建议 / 细节分级标注，点击问题直接定位文档原文。",
    },
    {
      tag: "需求门禁",
      tone: "bg-[#ede9fe] text-[#6d28d9]",
      title: "链式五维质量门禁",
      desc: "K-15 定级、完整性、清晰度、逻辑与可测试性映射，输出 P0/P1 清单。",
    },
  ];

  return (
    <div className="flex w-full flex-col gap-1.5">
      {layers.map((item) => (
        <div
          key={item.tag}
          className="rounded-xl border border-black/[0.06] bg-white px-3 py-2 text-left shadow-[0_2px_10px_rgba(15,23,42,0.05)]"
        >
          <div className="mb-0.5 flex items-center justify-between gap-2">
            <span
              className={`rounded-md px-1.5 py-0.5 text-[9px] leading-none font-semibold ${item.tone}`}
            >
              {item.tag}
            </span>
            <div className="flex items-center gap-1">
              <span className="h-1 w-4 rounded-full bg-black/10" />
              <span className="h-1 w-2.5 rounded-full bg-black/25" />
            </div>
          </div>
          <div className="truncate text-[11px] leading-snug font-semibold text-[#1d1d1f]">
            {item.title}
          </div>
          <p className="mt-0.5 line-clamp-2 text-[9px] leading-[1.32] text-[#86868b]">
            {item.desc}
          </p>
        </div>
      ))}
    </div>
  );
}

/** Top center-left card visual (接单台): Multi-source intake chips */
export function IntakeSourcesVisual() {
  const sources = [
    {
      label: "Helpdesk",
      desc: "工单自动同步",
      dot: "bg-[#f59e0b]",
      pill: "bg-[#fef3c7]/80 text-[#92400e]",
    },
    {
      label: "外部 MCP",
      desc: "三方客户端推送",
      dot: "bg-[#7c3aed]",
      pill: "bg-[#ede9fe]/85 text-[#5b21b6]",
    },
    {
      label: "手动创建",
      desc: "快速录单入池",
      dot: "bg-[#2563eb]",
      pill: "bg-[#dbeafe]/85 text-[#1d4ed8]",
    },
  ];

  return (
    <div className="flex w-full flex-col gap-1 px-0.5">
      {sources.map((src) => (
        <div
          key={src.label}
          className="flex items-center justify-between rounded-lg border border-black/[0.05] bg-[#f8f9fb] px-2.5 py-1"
        >
          <div className="flex items-center gap-2">
            <span className={`h-1.5 w-1.5 rounded-full ${src.dot}`} />
            <span className="text-[10.5px] leading-tight font-semibold text-[#1d1d1f]">
              {src.label}
            </span>
          </div>
          <span
            className={`rounded-md px-1.5 py-0.5 text-[9px] leading-none font-medium ${src.pill}`}
          >
            {src.desc}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Top center-right card visual (双台联动): External MCP code match + Local KB search */
export function CodeAndKbVisual() {
  return (
    <div className="w-full overflow-hidden rounded-xl border border-black/[0.06] bg-white px-3 py-2 text-left shadow-[0_2px_10px_rgba(15,23,42,0.04)]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] leading-tight font-semibold text-[#1d1d1f]">
          代码助手 MCP · 本地知识库
        </span>
        <span className="rounded bg-[#eef2ff] px-1.5 py-0.5 text-[8.5px] font-semibold text-[#4338ca]">
          双台复用
        </span>
      </div>
      <div className="mt-0.5 truncate text-[9px] leading-tight text-[#86868b]">
        接单前核查现状代码，写作时秒级检索本地文档。
      </div>
      <div className="mt-1.5 space-y-0.5 border-t border-black/[0.05] pt-1 text-[9px] leading-tight text-[#6e6e73]">
        <div className="truncate">• 外部 MCP（HTTP / Stdio）自动匹配模块</div>
        <div className="truncate">• 本地知识库目录检索，精准补齐业务口径</div>
      </div>
    </div>
  );
}

/** Top-right card visual (接单台): Dark Inbound MCP server receiver tile */
export function InboundMcpVisual() {
  return (
    <div className="relative flex h-[84px] w-full max-w-[238px] flex-col justify-between overflow-hidden rounded-2xl bg-[#0d1017] px-3.5 py-2.5 text-left text-white shadow-[0_8px_24px_rgba(0,0,0,0.2)]">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-[9.5px] font-semibold text-white/90">
          <span className="h-1.5 w-1.5 rounded-full bg-[#34d399] shadow-[0_0_8px_#34d399]" />
          Inbound MCP
        </span>
        <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[8.5px] text-[#93c5fd]">
          /mcp
        </span>
      </div>
      <div className="flex items-center gap-1.5 font-mono text-[9px]">
        <span className="rounded-md border border-white/15 bg-white/[0.07] px-2 py-0.5 text-white/90">
          submit_demand
        </span>
        <span className="rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-white/65">
          list
        </span>
      </div>
      <div className="truncate text-[8.5px] text-white/45">
        Cursor · Claude · Antigravity 直推第一级
      </div>
    </div>
  );
}

/** Middle-right tall card visual (接单台): Live 4-node swimlane & status bar */
export function IntakeLaneVisual() {
  const nodes = [
    { step: "①", name: "需求来源", badge: "Helpdesk", tone: "bg-amber-400/20 text-amber-200" },
    { step: "②", name: "代码助手匹配", badge: "已核查", tone: "bg-emerald-400/20 text-emerald-200" },
    { step: "③", name: "AI 多轮澄清", badge: "第 2 轮", tone: "bg-sky-400/20 text-sky-200" },
    { step: "④", name: "流向工作台", badge: "一键转交", tone: "bg-violet-400/25 text-violet-200" },
  ];

  return (
    <div className="flex w-full flex-col items-center gap-2.5">
      {/* Upper status filter bar */}
      <div className="flex items-center gap-1.5 rounded-xl bg-[#161f30] px-3 py-2 text-[9.5px] shadow-[0_10px_24px_rgba(15,23,42,0.18)]">
        <span className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-[#18181b]">
          处理中 · 3
        </span>
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-white/75">
          已挂起
        </span>
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-white/75">
          已完结
        </span>
        <span className="rounded-full bg-white/10 px-2 py-0.5 text-white/60">
          已拒绝
        </span>
      </div>

      {/* Lower dark 4-stage swimlane card */}
      <div className="w-full rounded-2xl bg-[#141d2e] p-3 text-left text-white shadow-[0_14px_30px_rgba(15,23,42,0.2)]">
        <div className="mb-2 flex items-center justify-between text-[9.5px] text-white/55">
          <span className="font-semibold text-white/90">#1042 · 大额订单风控复核</span>
          <span>可视化泳道</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {nodes.map((node) => (
            <div
              key={node.step}
              className="rounded-xl border border-white/10 bg-white/[0.05] px-2.5 py-2"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9px] text-white/50">{node.step}</span>
                <span className={`rounded px-1.5 py-0.5 text-[8.5px] font-medium ${node.tone}`}>
                  {node.badge}
                </span>
              </div>
              <div className="mt-1 text-[10.5px] font-semibold text-white/92">
                {node.name}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Bottom-left tall card visual (工作台): Dark sleek interactive prototype & auto-capture */
export function PrototypeTableVisual() {
  return (
    <div className="w-full rounded-2xl bg-[#1c2638] p-3 text-left text-white shadow-[0_14px_30px_rgba(15,23,42,0.2)]">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[9.5px] font-semibold text-white/85">可点击 HTML 原型</span>
        <span className="rounded bg-[#3b82f6]/25 px-1.5 py-0.5 text-[8.5px] font-medium text-[#93c5fd]">
          @图1 自动截屏
        </span>
      </div>
      <div className="grid grid-cols-12 border-b border-white/10 pb-1.5 text-[8.5px] text-white/45">
        <span className="col-span-5">待审订单</span>
        <span className="col-span-3 text-center">风险状态</span>
        <span className="col-span-4 text-right">交互操作</span>
      </div>
      <div className="mt-2 space-y-2">
        {[
          { code: "ORD-904", state: "待复核" },
          { code: "ORD-908", state: "高风险" },
        ].map((item) => (
          <div
            key={item.code}
            className="grid grid-cols-12 items-center rounded-lg bg-white/[0.04] px-2 py-1.5"
          >
            <div className="col-span-5 flex items-center gap-1.5">
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white/10 text-[9px] text-white/75">
                #
              </span>
              <span className="text-[10px] font-medium text-white/90">{item.code}</span>
            </div>
            <span className="col-span-3 text-center text-[9px] text-amber-300/90">
              {item.state}
            </span>
            <div className="col-span-4 flex justify-end gap-1">
              <span className="rounded border border-[#3b82f6]/50 bg-[#3b82f6]/20 px-1.5 py-0.5 text-[8.5px] text-[#93c5fd]">
                放行
              </span>
              <span className="rounded border border-white/15 bg-white/10 px-1.5 py-0.5 text-[8.5px] text-white/75">
                标注
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
