import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PM Work",
  description: "需求匹配代码 -> 流程图 -> 截图交互图 -> 规范 PRD -> 钉钉知识库",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-[#11151d] text-[#f5f5f7]">{children}</body>
    </html>
  );
}
