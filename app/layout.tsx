import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "健康测评 | 衡好",
  description: "健康习惯测评与个性化结果演示",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
