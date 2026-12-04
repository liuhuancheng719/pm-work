"use client";

import React from "react";

/** Top-left tall card visual: 3 stacked crisp PRD spec documents */
export function PrdStackVisual() {
  const docs = [
    {
      tag: "PRD · 01",
      title: "订单风控审核规范文档",
      desc: "包含异常拦截规则、人工复核状态机与超时兜底策略，内嵌流程图与原型标注。",
    },
    {
      tag: "PRD · 02",
      title: "会员积分核销流转方案",
      desc: "自动串联积分冻结、扣减顺序与退款回补边界条件，支持一键导出 Word 评审稿。",
    },
    {
      tag: "PRD · 03",
      title: "门店盘点异常兜底设计",
      desc: "按中文需求规范自动编排目录、规则编号与验收用例，同步沉淀至钉钉知识库。",
    },
  ];

  return (
    <div className="flex w-full flex-col gap-2">
      {docs.map((doc) => (
        <div
          key={doc.tag}
          className="rounded-xl border border-black/[0.06] bg-white px-3 py-2.5 text-left shadow-[0_2px_10px_rgba(15,23,42,0.05)]"
        >
          <div className="mb-1 flex items-center justify-between">
            <span className="h-1 w-6 rounded-full bg-black/15" />
            <div className="flex items-center gap-1">
              <span className="h-1 w-4 rounded-full bg-black/10" />
              <span className="h-1 w-3 rounded-full bg-black/25" />
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <span className="shrink-0 pt-0.5 text-[10px] font-semibold tracking-wider text-[#6e6e73]">
              {doc.tag}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[11px] font-semibold text-[#1d1d1f]">
                {doc.title}
              </div>
              <p className="mt-0.5 line-clamp-2 text-[9px] leading-[1.45] text-[#86868b]">
                {doc.desc}
              </p>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Top center-left card visual: Apple iMessage-style clarification bubbles */
export function ClarifyBubblesVisual() {
  return (
    <div className="flex w-full flex-col gap-2 px-1">
      <div className="self-start rounded-2xl rounded-bl-md bg-[#ededf0] px-3.5 py-2 text-[12px] font-medium text-[#1d1d1f]">
        超时未审怎么兜底？
      </div>
      <div className="self-end rounded-2xl rounded-br-md bg-[#dce8fb] px-3.5 py-2 text-[12px] font-medium text-[#1b56b3]">
        还有哪些边界规则没定？
      </div>
    </div>
  );
}

/** Top center-right card visual: Code knowledge base match snippet */
export function CodeKnowledgeVisual() {
  return (
    <div className="w-full overflow-hidden rounded-xl border border-black/[0.06] bg-white px-3 py-2 text-left shadow-[0_2px_10px_rgba(15,23,42,0.04)]">
      <div className="text-[10.5px] leading-tight font-semibold text-[#1d1d1f]">
        代码上下文 · 实时匹配
      </div>
      <div className="mt-0.5 truncate text-[9px] leading-tight text-[#86868b]">
        连接知识库 MCP，自动定位业务仓库与接口逻辑。
      </div>
      <div className="mt-1.5 border-t border-black/[0.05] pt-1">
        <div className="text-[9.5px] leading-tight font-semibold text-[#1d1d1f]">已命中模块</div>
        <div className="mt-0.5 space-y-0.5 text-[9px] leading-tight text-[#6e6e73]">
          <div className="truncate">• src/order/risk-guard.ts · 校验规则与阈值</div>
          <div className="truncate">• src/api/audit/route.ts · 复核状态回写</div>
        </div>
      </div>
    </div>
  );
}

/** Top-right card visual: Dark optical lens symbolizing Playwright auto-capture */
export function AutoCaptureLensVisual() {
  return (
    <div className="relative flex h-[86px] w-[142px] items-center justify-center overflow-hidden rounded-2xl bg-[#090a0d] shadow-[0_8px_24px_rgba(0,0,0,0.22)]">
      {/* Subtle viewfinder corners */}
      <span className="absolute top-2.5 left-3 h-2 w-2 border-t border-l border-white/30" />
      <span className="absolute top-2.5 right-3 h-2 w-2 border-t border-r border-white/30" />
      <span className="absolute bottom-2.5 left-3 h-2 w-2 border-b border-l border-white/30" />
      <span className="absolute right-3 bottom-2.5 h-2 w-2 border-r border-b border-white/30" />

      {/* Optical glass rings */}
      <div className="relative flex items-center justify-center">
        <div
          className="h-11 w-11 rounded-full border border-white/30"
          style={{
            background:
              "radial-gradient(circle at 32% 30%, rgba(186,230,253,0.92) 0%, rgba(56,189,248,0.28) 38%, rgba(15,23,42,0.9) 76%)",
            boxShadow: "0 0 18px rgba(125,211,252,0.28)",
          }}
        />
        <div
          className="-ml-3 h-10 w-6 rounded-full border border-white/25"
          style={{
            background:
              "linear-gradient(135deg, rgba(255,255,255,0.45), rgba(148,163,184,0.12))",
          }}
        />
        <div className="-ml-2 h-8 w-2.5 rounded-full border border-white/20 bg-white/10" />
      </div>
    </div>
  );
}

/** Middle-right tall card visual: Dark macOS workbench switches & live toggles */
export function WorkbenchControlsVisual() {
  return (
    <div className="flex w-full flex-col items-center gap-2.5">
      {/* Upper dark pill bar */}
      <div className="flex items-center gap-2.5 rounded-xl bg-[#161f30] px-4 py-2.5 shadow-[0_10px_24px_rgba(15,23,42,0.18)]">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 py-0.5 pr-2.5 pl-1 text-[10px] text-white/80">
          <span className="h-3.5 w-3.5 rounded-full bg-white" />
          草稿
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#3b82f6] py-0.5 pr-1 pl-2.5 text-[10px] font-medium text-white">
          代码匹配
          <span className="h-3.5 w-3.5 rounded-full bg-white" />
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#3b82f6] py-0.5 pr-1 pl-2.5 text-[10px] font-medium text-white">
          规范校验
          <span className="h-3.5 w-3.5 rounded-full bg-white" />
        </span>
      </div>

      {/* Lower dark settings panel */}
      <div className="w-full rounded-2xl bg-[#141d2e] p-3.5 text-left text-white shadow-[0_14px_30px_rgba(15,23,42,0.2)]">
        <div className="mb-2.5 flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#3b82f6] px-2 py-0.5 text-[9px] font-medium">
            流程图
            <span className="h-2.5 w-2.5 rounded-full bg-white" />
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[9px] text-white/80">
            <span className="h-2.5 w-2.5 rounded-full bg-white" />
            语音
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#3b82f6] px-2 py-0.5 text-[9px] font-medium">
            截图内嵌
            <span className="h-2.5 w-2.5 rounded-full bg-white" />
          </span>
        </div>

        <div className="space-y-2 border-t border-white/10 pt-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[10.5px] font-medium text-white/95">
                自动沉淀流程图与原型标注
              </div>
              <div className="text-[8.5px] text-white/45">
                自动生成 @图1、@图2 引用并嵌入 Word 文档
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#3b82f6] py-0.5 pr-0.5 pl-2 text-[9px]">
              开启
              <span className="h-3 w-3 rounded-full bg-white" />
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] pt-2">
            <div>
              <div className="text-[10.5px] font-medium text-white/95">
                实时自动保存工作台草稿
              </div>
              <div className="text-[8.5px] text-white/45">
                刷新页面或挂起需求时完整保留四步上下文
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#3b82f6] py-0.5 pr-0.5 pl-2 text-[9px]">
              开启
              <span className="h-3 w-3 rounded-full bg-white" />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Bottom-left tall card visual: Dark sleek interactive prototype table */
export function PrototypeTableVisual() {
  return (
    <div className="w-full rounded-2xl bg-[#1c2638] p-3 text-left text-white shadow-[0_14px_30px_rgba(15,23,42,0.2)]">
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
