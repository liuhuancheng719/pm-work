import type { Metadata } from "next";
import { AppleCoverDemo } from "@/components/cover/AppleCoverDemo";

export const metadata: Metadata = {
  title: "PM Work",
  description: "Apple 风格产品经理智能工作台封面页演示",
};

export default function CoverDemoPage() {
  return <AppleCoverDemo />;
}
