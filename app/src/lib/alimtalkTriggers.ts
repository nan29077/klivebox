import { prisma } from "@/lib/prisma";
import { normalizePhone } from "@/lib/aligo";
import { sendTemplatedAlimtalk, type TemplatedSendResult } from "@/lib/alimtalkEngine";
import { buildOrderVariables } from "@/lib/shopOrderAlimtalk";

// 주소 문자열에서 구/면, 동/리 수준 행정구역만 추출 (주문접수 알림용 — 전체 주소 노출 방지)
function parseAddressDistrict(address: string | null | undefined): { gu: string; dong: string } {
  const tokens = (address || "").split(/\s+/).filter(Boolean);
  const gu = tokens.find((t) => /(구|군|면)$/.test(t)) || tokens[1] || "";
  const dong = tokens.find((t) => /(동|리|읍|가)\d*$/.test(t) || /(로|길)\d*$/.test(t)) || tokens[2] || "";
  return { gu: gu || "-", dong: dong || "-" };
}

/** 결제 완료 시 해당 샵 셀러에게 주문 접수 알림톡 발송. 실패해도 결제 흐름에 영향 없음. */
export async function notifyOrderPlacedToSeller(orderId: string): Promise<TemplatedSendResult> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      orderNumber: true,
      finalAmount: true,
      shippingName: true,
      shippingAddress: true,
      user: { select: { name: true } },
      seller: {
        select: {
          id: true,
          shopName: true,
          orderPlacedAlimtalkEnabled: true,
          user: { select: { name: true, phone: true } },
        },
      },
    },
  });
  if (!order) return { notified: false, reason: "주문 없음" };
  // 셀러 크레딧으로 셀러 본인에게 보내는 알림이라 셀러가 끌 수 있다
  if (!order.seller.orderPlacedAlimtalkEnabled) return { notified: false, reason: "셀러가 주문 접수 알림톡을 꺼 둠" };

  const phone = normalizePhone(order.seller.user.phone);
  if (!phone) return { notified: false, reason: "셀러 전화번호 없음" };

  const { gu, dong } = parseAddressDistrict(order.shippingAddress);
  return sendTemplatedAlimtalk({
    purpose: "ORDER_PLACED",
    variables: {
      "셀러샵명": order.seller.shopName,
      "주문자명": order.shippingName || order.user?.name || "고객",
      "주문번호": order.orderNumber,
      "구/면": gu,
      "동/리": dong,
      "결제금액": Number(order.finalAmount).toLocaleString("ko-KR"),
    },
    recipients: [{ phone, name: order.seller.user.name || "셀러" }],
    sellerId: order.seller.id,
  });
}

/** 운송장 입력 시 구매자에게 배송 시작 안내 알림톡 발송. */
export async function notifyShippingStartToBuyer(orderId: string): Promise<TemplatedSendResult> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      shippingName: true,
      shippingPhone: true,
      deliveryTracking: true,
      userId: true,
      user: { select: { name: true, phone: true } },
      seller: { select: { id: true, shopName: true } },
    },
  });
  if (!order) return { notified: false, reason: "주문 없음" };
  if (!order.deliveryTracking) return { notified: false, reason: "운송장 번호 없음" };

  // 주문서 배송 알림과 같은 규칙: 구매자가 주문 알림 수신을 거부했으면 보내지 않는다. 값이 없으면 동의로 본다.
  if (order.userId) {
    const buyer = await prisma.buyerProfile
      .findUnique({ where: { userId: order.userId }, select: { notifyOrder: true } })
      .catch(() => null);
    if (buyer && buyer.notifyOrder === false) {
      return { notified: false, reason: "구매자가 주문 알림 수신을 거부함" };
    }
  }

  const phone = normalizePhone(order.shippingPhone || order.user?.phone);
  if (!phone) return { notified: false, reason: "구매자 전화번호 없음" };

  // 발송 날짜는 KST 기준
  const kstNow = new Date(Date.now() + 9 * 3600 * 1000);
  const dateStr = `${kstNow.getUTCFullYear()}-${String(kstNow.getUTCMonth() + 1).padStart(2, "0")}-${String(kstNow.getUTCDate()).padStart(2, "0")}`;

  return sendTemplatedAlimtalk({
    purpose: "SHIPPING_START",
    variables: {
      "고객명": order.shippingName || order.user?.name || "고객",
      "셀러샵명": order.seller.shopName,
      "택배발송 날짜": dateStr,
      "송장번호": order.deliveryTracking,
    },
    recipients: [{ phone, name: order.shippingName || order.user?.name || "고객님" }],
    sellerId: order.seller.id,
  });
}

/** 구매자 회원가입 직후 환영 알림톡 발송 (카카오 승인 조건: 가입 즉시 1회). */
export async function notifySignupWelcome(opts: {
  name: string;
  phone: string | null;
  sellerRef?: string | null; // 가입 경로 셀러 slug — 있으면 해당 샵명으로 발송
}): Promise<TemplatedSendResult> {
  const phone = normalizePhone(opts.phone);
  if (!phone) return { notified: false, reason: "전화번호 없음" };

  let shopName = "K 라이브 박스";
  let sellerId: string | null = null;
  if (opts.sellerRef) {
    const seller = await prisma.sellerProfile.findUnique({
      where: { slug: opts.sellerRef },
      select: { id: true, shopName: true },
    });
    if (seller) {
      shopName = seller.shopName;
      sellerId = seller.id;
    }
  }

  return sendTemplatedAlimtalk({
    purpose: "SIGNUP_WELCOME",
    variables: { "고객명": opts.name || "고객", "셀러샵명": shopName },
    recipients: [{ phone, name: opts.name || "고객님" }],
    sellerId,
  });
}

/**
 * 셀러가 주문관리에서 입금 확인 처리를 하면 구매자에게 "입금 확인·배송 준비 시작" 알림톡을 보낸다.
 *
 * - 주문서(SocialOrder)의 연락처로 보내고, 작성한 회원이 주문 알림 수신을 거부했으면 보내지 않는다.
 * - 취소된 주문서는 보내지 않는다.
 * - 템플릿 미매핑·미승인·잔액 부족은 엔진이 "건너뜀"으로 처리하므로 입금 확인 흐름을 막지 않는다.
 */
export async function notifyDepositConfirmedToBuyer(orderId: string): Promise<TemplatedSendResult> {
  const order = await prisma.socialOrder.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      title: true,
      amount: true,
      name: true,
      phone: true,
      buyerUserId: true,
      cancelStatus: true,
      sellerId: true,
    },
  });
  if (!order) return { notified: false, reason: "주문서 없음" };
  if (order.cancelStatus === "COMPLETED") return { notified: false, reason: "취소된 주문서" };

  // 회원 주문서는 수신 동의(BuyerProfile.notifyOrder)를 확인한다. 값이 없으면 동의로 본다.
  if (order.buyerUserId) {
    const buyer = await prisma.buyerProfile
      .findUnique({ where: { userId: order.buyerUserId }, select: { notifyOrder: true } })
      .catch(() => null);
    if (buyer && buyer.notifyOrder === false) {
      return { notified: false, reason: "구매자가 주문 알림 수신을 거부함" };
    }
  }

  const phone = normalizePhone(order.phone);
  if (!phone) return { notified: false, reason: "구매자 전화번호 없음" };

  // SocialOrder 는 SellerProfile 관계가 없어 샵 이름을 따로 읽는다
  const shop = await prisma.sellerProfile
    .findUnique({ where: { id: order.sellerId }, select: { shopName: true } })
    .catch(() => null);

  return sendTemplatedAlimtalk({
    purpose: "DEPOSIT_CONFIRMED",
    variables: buildOrderVariables(
      { ...order, amount: order.amount != null ? Number(order.amount) : null },
      shop?.shopName,
    ),
    recipients: [{ phone, name: String(order.name ?? "").trim() || "고객님" }],
    sellerId: order.sellerId,
  });
}

/** KST 기준 YYYY-MM-DD (알림톡 '택배발송 날짜' 변수) */
function formatKstDate(d: Date): string {
  const kst = new Date(d.getTime() + 9 * 3600 * 1000);
  return `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}-${String(kst.getUTCDate()).padStart(2, "0")}`;
}

/**
 * 셀러가 셀러샵 주문서(SocialOrder)에 운송장을 '처음' 넣으면 구매자에게 배송 시작 알림톡을 보낸다.
 *
 * - 호출하는 쪽(PATCH /api/social-orders/[id])이 셀러의 발송 스위치(shippingAlimtalkEnabled)와
 *   '최초 1회' 조건을 판단한다. 여기서는 보낼 수 있는 상태인지만 본다.
 * - notifyDepositConfirmedToBuyer 와 같은 규칙: 취소건·수신 거부·전화번호 없음이면 보내지 않는다.
 * - 템플릿은 일반 주문의 SHIPPING_START 를 그대로 쓴다(변수: 고객명·셀러샵명·택배발송 날짜·송장번호).
 *   택배사명 변수가 없어 본문에는 택배사가 나가지 않는다.
 */
export async function notifyShopOrderShippingStartToBuyer(orderId: string): Promise<TemplatedSendResult> {
  const order = await prisma.socialOrder.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      name: true,
      phone: true,
      buyerUserId: true,
      cancelStatus: true,
      sellerId: true,
      deliveryTracking: true,
      shippedAt: true,
    },
  });
  if (!order) return { notified: false, reason: "주문서 없음" };
  if (order.cancelStatus === "COMPLETED") return { notified: false, reason: "취소된 주문서" };
  if (!order.deliveryTracking) return { notified: false, reason: "운송장 번호 없음" };

  // 회원 주문서는 수신 동의(BuyerProfile.notifyOrder)를 확인한다. 값이 없으면 동의로 본다.
  if (order.buyerUserId) {
    const buyer = await prisma.buyerProfile
      .findUnique({ where: { userId: order.buyerUserId }, select: { notifyOrder: true } })
      .catch(() => null);
    if (buyer && buyer.notifyOrder === false) {
      return { notified: false, reason: "구매자가 주문 알림 수신을 거부함" };
    }
  }

  const phone = normalizePhone(order.phone);
  if (!phone) return { notified: false, reason: "구매자 전화번호 없음" };

  // SocialOrder 는 SellerProfile 관계가 없어 샵 이름을 따로 읽는다
  const shop = await prisma.sellerProfile
    .findUnique({ where: { id: order.sellerId }, select: { shopName: true } })
    .catch(() => null);

  const customer = String(order.name ?? "").trim() || "고객";
  return sendTemplatedAlimtalk({
    purpose: "SHIPPING_START",
    variables: {
      "고객명": customer,
      "셀러샵명": shop?.shopName || "K 라이브 박스",
      "택배발송 날짜": formatKstDate(order.shippedAt ?? new Date()),
      "송장번호": order.deliveryTracking,
    },
    recipients: [{ phone, name: customer === "고객" ? "고객님" : customer }],
    sellerId: order.sellerId,
  });
}
