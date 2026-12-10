import { guardSellerda } from "@/lib/sellerdaGuard";

// 인플루언서(K 라이브 박스 사용 OFF)는 셀러 기능 대신 폐쇄몰 화면으로 (2026-11-22)
export default async function SellerdaGuardLayout({ children }: { children: React.ReactNode }) {
  await guardSellerda();
  return <>{children}</>;
}
