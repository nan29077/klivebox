import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import MiddleAgenciesClient from "@/components/middle/MiddleAgenciesClient";
import { PARTNER_SPLIT_ENABLED } from "@/lib/partnerSplit";

export const dynamic = "force-dynamic";

// 파트너 — 에이전시 관리 (K 라이브 박스 2026-12-04)
export default async function MiddleAgenciesPage() {
  if (!PARTNER_SPLIT_ENABLED) notFound();
  const session = await auth();
  if (!session?.user || session.user.role !== "MIDDLE_ADMIN") redirect("/");
  return <MiddleAgenciesClient />;
}
