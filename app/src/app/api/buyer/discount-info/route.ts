import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { addressKey, loadShippingBundle } from "@/lib/shippingBundle";

// GET: 특정 셀러에서 현재 구매자가 받을 수 있는 할인 정보
// 추천인/픽(채널인증) 할인은 2026-07 폐지 — 장바구니 할인 설정만 반환한다.
// - cartDiscount: 장바구니 할인 설정 (금액 조건은 클라이언트가 소계로 판정, 확정 계산은 api/orders)
// - shippingBundle: 로그인한 본인이 이 셀러에게 방금 결제한(발송 전) 주문 — 배송비를 한 번만 받는 화면 계산용.
//   계좌 입금 주문서 화면은 account=1 로 불러 입금 전 주문서까지 함께 본다.
// - discount/potentialDiscount 키는 구버전 클라이언트 호환을 위해 null 로 유지.
export async function GET(req: NextRequest) {
  const empty = { discount: null, potentialDiscount: null, cartDiscount: null, shippingBundle: [] };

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

  // 일반 장바구니와 결제 화면은 배송지 입력 후 주문 API에서 배송비를 조회한다.
  if (searchParams.get("discountOnly") === "1") {
    return NextResponse.json({ ...empty, cartDiscount }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const session = await auth();
  const shippingBundle = session?.user?.id
    ? await loadShippingBundle({ sellerId, buyerUserId: session.user.id, paidOnly: searchParams.get("account") !== "1" })
    : [];

  return NextResponse.json(
    { discount: null, potentialDiscount: null, cartDiscount, shippingBundle },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

// POST: 셀러샵 주문서 화면용 — 지금 적은 배송지로 보낸 앞 주문만 돌려준다(배송지가 다르면 배송비를 따로 받는다).
// 주소가 접속 기록(URL)에 남지 않도록 본문으로 받는다.
export async function POST(req: NextRequest) {
  const session = await auth();
  const body = await req.json().catch(() => ({}));
  const sellerId = typeof body?.sellerId === "string" ? body.sellerId : "";
  const address = typeof body?.address === "string" ? body.address.slice(0, 500) : "";
  const shippingBundle = session?.user?.id && sellerId && addressKey(address)
    ? await loadShippingBundle({ sellerId, buyerUserId: session.user.id, paidOnly: body.account !== true, address })
    : [];
  return NextResponse.json({ shippingBundle }, { headers: { "Cache-Control": "private, no-store" } });
}
