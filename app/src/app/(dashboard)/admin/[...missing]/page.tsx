import { notFound } from "next/navigation";

// 관리 화면 안의 없는 주소는 관리 화면 안에서 안내한다(2026-11-27)
export default function DashboardMissing() {
  notFound();
}
