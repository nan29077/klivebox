import type { ReactNode } from "react";
import { requireSuperAdminPage } from "@/lib/adminPageGuard";

// 2026-12-03: 최고관리자 전용 화면 — 다른 역할이 주소를 직접 열면 자기 첫 화면으로 보낸다
export default async function Layout({ children }: { children: ReactNode }) {
  await requireSuperAdminPage();
  return <>{children}</>;
}
