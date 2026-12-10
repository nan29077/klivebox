import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import NetworkConsole from "@/components/account/NetworkConsole";

export const dynamic = "force-dynamic";

// 파트너(K 라이브 박스: 중간관리자) — 폐쇄몰 소속(바이어·셀러·인플루언서)·수수료·실적 (2026-11-23)
// 쿠폰·추천 링크로 구매자를 모으는 기능은 셀러·인플루언서만 쓴다(여기에는 없음)
export default async function PartnerMallPage() {
  const session = await auth();
  if (!session) redirect("/auth/login");
  if (session.user.role !== "MIDDLE_ADMIN") redirect("/");
  return <NetworkConsole mode="upline" />;
}
