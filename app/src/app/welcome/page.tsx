import type { Metadata } from "next";
import WelcomeFlow from "@/components/buyer/WelcomeFlow";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "가입 — 셀러 선택", robots: { index: false, follow: false } };

// 구매 회원 가입 단계(2026-11-28): 셀러 선택 → 배송지 확인 → 완료.  ?seller=슬러그(미리 선택) &next=/돌아갈곳
export default function WelcomePage({ searchParams }: { searchParams: { seller?: string; next?: string } }) {
  const seller = typeof searchParams.seller === "string" ? searchParams.seller.slice(0, 80) : null;
  const next = typeof searchParams.next === "string" ? searchParams.next.slice(0, 300) : null;
  return <WelcomeFlow sellerRef={seller} next={next} />;
}
