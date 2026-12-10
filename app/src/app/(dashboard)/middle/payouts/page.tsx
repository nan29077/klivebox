import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import MiddlePayoutsClient from "@/components/middle/MiddlePayoutsClient";
import { PARTNER_SPLIT_ENABLED } from "@/lib/partnerSplit";

export const dynamic = "force-dynamic";

// 파트너 — 정산·출금 (K 라이브 박스 2026-12-04)
export default async function MiddlePayoutsPage() {
  if (!PARTNER_SPLIT_ENABLED) notFound();
  const session = await auth();
  if (!session?.user || session.user.role !== "MIDDLE_ADMIN") redirect("/");
  return <MiddlePayoutsClient />;
}
