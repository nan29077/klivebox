import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { checkCoupon, parseCouponLines } from "@/lib/couponCheck";

export const dynamic = "force-dynamic";

// GET /api/coupons/validate?code=XXX&totalAmount=NNN
// 라이브 쿠폰 유효성 검사 — 로그인 사용자가 결제 전 쿠폰 코드를 확인할 때 호출
// 확인 규칙은 lib/couponCheck.ts 한 곳(보유 쿠폰 자동 적용과 같이 쓴다)
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ valid: false, error: "로그인이 필요합니다." }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code")?.trim().toUpperCase();
  const totalAmount = parseFloat(searchParams.get("totalAmount") || "0");
  const sellerId = searchParams.get("sellerId")?.trim() || null;
  // 2026-12-09 결제할 상품 줄 — "상품id:단가:수량,…" (상품 할인권 확인용)
  const lines = parseCouponLines(searchParams.get("lines"));

  if (!code) {
    return NextResponse.json({ valid: false, error: "쿠폰 코드를 입력해주세요." });
  }

  return NextResponse.json(await checkCoupon({ code, userId: session.user.id!, totalAmount, sellerId, lines }));
}
