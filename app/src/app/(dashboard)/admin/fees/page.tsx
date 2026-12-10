import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import FeeConsole from "@/components/admin/FeeConsole";

export const dynamic = "force-dynamic";

// 최고관리자 — 수수료 설정(K 라이브 박스·몰 따로, 본사 공급 수수료 카테고리별) (2026-11-24)
export default async function AdminFeesPage() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");
  return <FeeConsole />;
}
