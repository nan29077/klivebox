import SellerMallScreen from "./SellerMallScreen";

export const dynamic = "force-dynamic";

// 셀러 대시보드(몰) — 한눈에 보기. 메뉴별 화면은 /seller/mall/crews 등 (2026-11-24)
export default function SellerMallPage() {
  return <SellerMallScreen section="summary" />;
}
