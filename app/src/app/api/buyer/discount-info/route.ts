import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// GET: 특정 셀러에서 현재 구매자가 받을 수 있는 할인 정보
// 추천인/픽(채널인증) 할인은 2026-07 폐지 — 장바구니 할인 설정만 반환한다.
// - cartDiscount: 장바구니 할인 설정 (금액 조건은 클라이언트가 소계로 판정, 확정 계산은 api/orders)
// - discount/potentialDiscount 키는 구버전 클라이언트 호환을 위해 null 로 유지.
export async function GET(req: NextRequest) {
  const empty = { discount: null, potentialDiscount: null, cartDiscount: null };

  // 장바구니 할인은 셀러 공개 설정이라 비회원에게도 반환한다.
  // (주문 생성(api/orders)이 세션 여부와 무관하게 동일하게 적용하므로,
  //  여기서 숨기면 비회원 결제 화면 표시 금액과 실제 청구 금액이 어긋난다)
  const { searchParams } = new URL(req.url);
  const sellerId = searchParams.get("sellerId");
  if (!sellerId) return NextResponse.json(empty);

  const seller = await prisma.sellerProfile.findUnique({
    where: { id: sellerId },
    select: {
      cartDiscountEnabled: true,
      cartDiscountThreshold: true,
      cartDiscountRate: true,
    },
  });
  if (!seller) return NextResponse.json(empty);

  // 장바구니 할인 설정 (스위치 켜짐 + 유효값일 때만 노출)
  const cartDiscount =
    seller.cartDiscountEnabled &&
    Number(seller.cartDiscountRate) > 0 &&
    Number(seller.cartDiscountThreshold) > 0
      ? {
          threshold: Number(seller.cartDiscountThreshold),
          rate: Number(seller.cartDiscountRate),
          label: "장바구니 할인",
        }
      : null;

  return NextResponse.json({ discount: null, potentialDiscount: null, cartDiscount });
}
