import type { Metadata } from "next";
import { ClarifyRoguelikeDemo } from "@/components/demos/ClarifyRoguelikeDemo";

export const metadata: Metadata = {
  title: "AI 需求澄清 · 抽卡 Demo",
  description: "用四轮抽卡确定门店异常退货的拦截、审批、库存与审计规则。",
};

export default function ClarifyRoguelikePage() {
  return <ClarifyRoguelikeDemo />;
}
