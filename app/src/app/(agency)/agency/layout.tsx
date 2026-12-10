// 에이전시 화면 (2026-11-28, K 라이브 박스) — K 라이브 박스 관리 화면과 같은 톤(izbeau 관리자 테마)
import "@/components/admin/izbeau-admin-theme.css";
import "@/components/izbeau/official-brand.css";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "에이전시", robots: { index: false, follow: false } };

export default function AgencyLayout({ children }: { children: React.ReactNode }) {
  return <div className="iz-admin-theme min-h-screen">{children}</div>;
}
