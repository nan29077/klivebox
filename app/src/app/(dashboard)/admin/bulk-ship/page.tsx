import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import BulkShipBoard from "@/components/partner/BulkShipBoard";
import { PARTNER_SHIP_ENABLED } from "@/lib/partnerShip";

export const dynamic = "force-dynamic";

// 최고관리자 — 파트너 발주(파트너 소속 셀러가 판 본사 상품 발주·출고) (K 라이브 박스 2026-12-04, 12-05 이름 변경)
export default async function AdminBulkShipPage() {
  if (!PARTNER_SHIP_ENABLED) notFound();
  const session = await auth();
  if (!session?.user || session.user.role !== "SUPER_ADMIN") redirect("/");
  return <BulkShipBoard mode="ADMIN" />;
}
