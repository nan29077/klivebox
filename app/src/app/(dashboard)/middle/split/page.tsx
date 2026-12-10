import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import MiddleSplitClient from "@/components/middle/MiddleSplitClient";
import { PARTNER_SPLIT_ENABLED } from "@/lib/partnerSplit";

export const dynamic = "force-dynamic";

// 파트너 — 정산 비율 (K 라이브 박스 2026-11-28)
export default async function MiddleSplitPage() {
  if (!PARTNER_SPLIT_ENABLED) notFound();
  const session = await auth();
  if (!session?.user || session.user.role !== "MIDDLE_ADMIN") redirect("/");
  return <MiddleSplitClient />;
}
