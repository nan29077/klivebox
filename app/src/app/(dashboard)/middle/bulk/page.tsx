import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import BulkShipBoard from "@/components/partner/BulkShipBoard";
import { PARTNER_SHIP_ENABLED } from "@/lib/partnerShip";

export const dynamic = "force-dynamic";

// 파트너 — 본사 발주·입고 (K 라이브 박스 2026-12-04)
export default async function MiddleBulkPage() {
  if (!PARTNER_SHIP_ENABLED) notFound();
  const session = await auth();
  if (!session?.user || session.user.role !== "MIDDLE_ADMIN") redirect("/");
  return <BulkShipBoard mode="PARTNER" />;
}
