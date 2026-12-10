// 몰 주문 알림 (2026-11-25)
// · 새 주문(결제 완료) → 최고관리자 알림 + 구매자 알림
// · 배송 시작 / 배송 완료 / 취소·반품 → 구매자 알림
// 앱 안 알림(오른쪽 위 종)은 바로 나가고, 알림톡은 관리자 → 알림톡 관리에서 아래 용도(MALL_*)에
// 템플릿을 연결하면 그때부터 자동으로 함께 나간다(연결 전에는 조용히 건너뜀).
// 알림이 실패해도 주문 처리는 절대 막지 않는다.
import { prisma } from "@/lib/prisma";
import { createNotification, notifyAdmins } from "@/lib/notifications";
import { MALL_NAME } from "@/lib/accountLabels";

export type MallOrderEvent = "PAID" | "SHIPPING" | "DELIVERED" | "CANCELLED" | "RETURNED";

/** 알림톡 용도 코드 — lib/alimtalkEngine.ts 의 ALIMTALK_PURPOSES 에 같은 이름으로 등록돼 있다 */
export const MALL_ALIMTALK_PURPOSE: Record<MallOrderEvent, string> = {
  PAID: "MALL_ORDER_PAID",
  SHIPPING: "MALL_SHIPPING_START",
  DELIVERED: "MALL_DELIVERED",
  CANCELLED: "MALL_ORDER_CANCELLED",
  RETURNED: "MALL_ORDER_CANCELLED",
};

const won = (v: unknown) => Math.round(Number(v) || 0).toLocaleString("ko-KR");

type OrderForNotice = {
  id: string;
  orderNumber: string;
  userId: string;
  receiverName: string | null;
  receiverPhone: string | null;
  finalAmount: unknown;
  courier: string | null;
  trackingNo: string | null;
  items: { productName: string }[];
};

/** 알림 문구(순수 함수 — 점검용으로 따로 둔다) */
export function mallOrderNoticeText(o: OrderForNotice, event: MallOrderEvent) {
  const first = o.items[0]?.productName ?? "상품";
  const goods = o.items.length > 1 ? `${first} 외 ${o.items.length - 1}건` : first;
  const ship = [o.courier, o.trackingNo].filter(Boolean).join(" ");
  switch (event) {
    case "PAID":
      return { title: `${MALL_NAME} 주문이 완료됐어요`, message: `${goods} · ${won(o.finalAmount)}원 결제 완료 (주문번호 ${o.orderNumber})` };
    case "SHIPPING":
      return { title: "상품이 출발했어요", message: `${goods}${ship ? ` · ${ship}` : ""} (주문번호 ${o.orderNumber})` };
    case "DELIVERED":
      return { title: "배송이 완료됐어요", message: `${goods} 잘 받으셨나요? 상품을 확인하고 구매 확정해 주세요. (주문번호 ${o.orderNumber})` };
    case "CANCELLED":
      return { title: "주문이 취소됐어요", message: `${goods} 주문이 취소됐어요. 결제·포인트는 자동으로 환불돼요. (주문번호 ${o.orderNumber})` };
    case "RETURNED":
      return { title: "반품이 처리됐어요", message: `${goods} 반품이 완료됐어요. 결제·포인트는 자동으로 환불돼요. (주문번호 ${o.orderNumber})` };
  }
}

/** 알림톡 변수 — 템플릿에 #{고객명} #{주문번호} #{상품명} #{결제금액} #{택배사} #{송장번호} #{몰이름} 을 쓸 수 있다 */
export function mallAlimtalkVariables(o: OrderForNotice) {
  const first = o.items[0]?.productName ?? "상품";
  return {
    고객명: o.receiverName || "고객",
    주문번호: o.orderNumber,
    상품명: o.items.length > 1 ? `${first} 외 ${o.items.length - 1}건` : first,
    결제금액: won(o.finalAmount),
    택배사: o.courier || "-",
    송장번호: o.trackingNo || "-",
    몰이름: MALL_NAME,
  };
}

export async function notifyMallOrder(orderId: string, event: MallOrderEvent): Promise<void> {
  try {
    const o = await prisma.mallOrder.findUnique({ where: { id: orderId }, include: { items: { select: { productName: true } } } });
    if (!o) return;
    const text = mallOrderNoticeText(o, event);
    const link = `/mall/my/orders/${o.id}`;
    const buyer = await prisma.buyerProfile.findUnique({ where: { userId: o.userId }, select: { notifyOrder: true } }).catch(() => null);
    const optedIn = buyer?.notifyOrder !== false;
    if (optedIn || event === "CANCELLED" || event === "RETURNED") {
      await createNotification({ userId: o.userId, type: "order", title: text.title, message: text.message, linkUrl: link, eventKey: `mall-order:${o.id}:${event}` });
    }
    if (event === "PAID")
      await notifyAdmins({
        type: "order",
        title: `${MALL_NAME} 새 주문`,
        message: `${o.orderNumber} · ${o.receiverName ?? "구매자"} · ${won(o.finalAmount)}원 — 공급사 전달·송장 입력을 진행해 주세요.`,
        linkUrl: "/admin/mall?tab=orders",
        eventKey: `mall-order:${o.id}:PAID:admin`,
      });
    // 알림톡: 주문 알림을 끈 구매자에게는 보내지 않는다. 템플릿이 연결되기 전에는 엔진이 건너뛴다.
    const phone = (o.receiverPhone ?? "").replace(/[^0-9]/g, "");
    if (!optedIn || !/^01[0-9]{8,9}$/.test(phone)) return;
    const { sendTemplatedAlimtalk } = await import("@/lib/alimtalkEngine");
    await sendTemplatedAlimtalk({
      purpose: MALL_ALIMTALK_PURPOSE[event],
      variables: mallAlimtalkVariables(o),
      recipients: [{ phone, name: o.receiverName ?? undefined }],
    }).catch((e) => console.warn("[mall] 주문 알림톡 실패", (e as Error).message));
  } catch (e) {
    console.warn("[mall] 주문 알림 실패", orderId, event, (e as Error).message);
  }
}

/** 주문 처리 흐름을 기다리게 하지 않고 알림만 띄운다 */
export function queueMallOrderNotice(orderId: string, event: MallOrderEvent) {
  void notifyMallOrder(orderId, event);
}
