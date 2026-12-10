import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import AdminPayoutRequestsClient from "@/components/admin/AdminPayoutRequestsClient";
import { PARTNER_SPLIT_ENABLED } from "@/lib/partnerSplit";

export const dynamic = "force-dynamic";

// 최고관리자 — 파트너·에이전시 출금 요청 (K 라이브 박스 2026-12-04)
export default async function AdminPayoutRequestsPage() {
  if (!PARTNER_SPLIT_ENABLED) notFound();
  const session = await auth();
  if (!session?.user || session.user.role !== "SUPER_ADMIN") redirect("/");
  return <AdminPayoutRequestsClient />;
}
