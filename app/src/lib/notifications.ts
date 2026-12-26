// 인앱 알림(Notification) 생성 헬퍼 — 서버 전용.
// 알림 종류(type)
//  - live_start : PICK한 셀러의 라이브 시작 알림 (수신 설정: BuyerProfile.liveAlimtalkOptIn)
//  - order      : 주문·배송 관련 알림 (수신 설정: BuyerProfile.notifyOrder)
//  - channel    : 채널 구독 인증 결과 (항상 발송)
//  - payout_rejected : 셀러 출금 요청 반려 (사유 포함, 항상 발송)
//  - payout_paid : 셀러 출금 지급 완료 (항상 발송)
//  - cancel_request : 주문·주문서 취소 요청/승인/반려 (셀러 ↔ 최고관리자, 항상 발송)
//  - partial_cancel_request : 부분취소 요청/승인/반려 (셀러 ↔ 최고관리자, 항상 발송)
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { orderShippingNotice } from "@/lib/shippingBundle";
import { liveRecipients } from "@/lib/live/reminders";
import { prisma } from "@/lib/prisma";

export type NotificationType =
  | "live_start"
  | "order"
  | "channel"
  | "payout_rejected"
  | "payout_paid"
  | "payout_approved"
  | "cancel_request"
  | "partial_cancel_request"
  | "system";

export interface CreateNotificationInput {
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  linkUrl?: string | null;
  eventKey?: string;
}

type NotificationDb = Pick<Prisma.TransactionClient, "notification" | "user">;
type NotificationPayload = Omit<CreateNotificationInput, "userId">;

/** 상태 변경과 함께 저장해야 할 알림은 같은 트랜잭션을 전달한다. */
export async function writeNotifications(
  db: Pick<NotificationDb, "notification">,
  inputs: CreateNotificationInput[],
): Promise<number> {
  if (inputs.length === 0) return 0;
  const { count } = await db.notification.createMany({
    data: inputs.map(({ eventKey, userId, title, message, type, linkUrl }) => ({
      ...(eventKey ? { id: createHash("sha256").update(JSON.stringify([userId, eventKey])).digest("hex") } : {}),
      userId, title, message, type, linkUrl: linkUrl ?? null,
    })),
    skipDuplicates: inputs.some((input) => Boolean(input.eventKey)),
  });
  return count;
}

export async function writeAdminNotifications(db: NotificationDb, payload: NotificationPayload): Promise<number> {
  const admins = await db.user.findMany({ where: { role: "SUPER_ADMIN", isActive: true }, select: { id: true } });
  return writeNotifications(db, admins.map(({ id }) => ({ ...payload, userId: id })));
}

/** 단일 사용자에게 인앱 알림을 생성한다. 실패해도 호출자 흐름을 막지 않는다. */
export async function createNotification(input: CreateNotificationInput): Promise<void> {
  await sendNotifications([input]);
}

/** 외부 결제 등 이미 끝난 작업은 유지하고, 같은 이벤트를 한 번 더 저장할 수 있다. */
export async function sendNotifications(inputs: CreateNotificationInput[]): Promise<void> {
  try {
    await writeNotifications(prisma, inputs);
  } catch (error) {
    if (inputs.every((input) => input.eventKey)) {
      try {
        await writeNotifications(prisma, inputs);
        return;
      } catch (retryError) {
        console.error("[notifications] 재시도 실패:", retryError);
        return;
      }
    }
    console.error("[notifications] 생성 실패:", error);
  }
}

/**
 * 최고관리자 전원에게 같은 알림을 보낸다 (취소 요청 등 관리자가 처리해야 하는 일).
 * 실패해도 호출자 흐름을 막지 않는다.
 */
export async function notifyAdmins(payload: NotificationPayload): Promise<number> {
  try {
    return await writeAdminNotifications(prisma, payload);
  } catch (e) {
    console.error("[notifications] 관리자 알림 생성 실패:", e);
    return 0;
  }
}

/** 여러 사용자에게 동일 알림을 일괄 생성한다. */
export async function createNotificationsForUsers(
  userIds: string[],
  payload: NotificationPayload,
): Promise<number> {
  if (userIds.length === 0) return 0;
  try {
    return await writeNotifications(prisma, [...new Set(userIds)].map((userId) => ({ ...payload, userId })));
  } catch (e) {
    console.error("[notifications] 일괄 생성 실패:", e);
    return 0;
  }
}

/**
 * 라이브 시작 시, PICK(팔로우)한 구매자에게 인앱 알림을 생성한다.
 * - 방송별 신청·해제를 우선하고, 그 외에는 라이브 수신 동의한 팔로워에게만 알림.
 * - 카카오 알림톡(lib/liveNotify)과 별개로 동작하며 알리고 설정과 무관하게 항상 저장된다.
 */
export async function createLiveStartNotifications(liveId: string): Promise<number> {
  try {
    const live = await prisma.liveStream.findUnique({
      where: { id: liveId },
      select: {
        title: true,
        shareCode: true,
        sellerId: true,
        seller: { select: { shopName: true } },
      },
    });
    if (!live) return 0;

    // 2026-12-08 2차: 채널 방송이면 채널 팔로워 + 진행 셀러 팔로워(한 사람에게 한 번)
    const { liveAudience } = await import("@/lib/liveChannel");
    const aud = await liveAudience(liveId, live.sellerId);
    const buyers = await prisma.buyerProfile.findMany({
      where: liveRecipients(liveId, aud.followerSellerIds), select: { userId: true },
    });
    const userIds = buyers.map(buyer => buyer.userId);
    const name = aud.channelName ? (aud.appearName ? `${aud.channelName}(${aud.appearName})` : aud.channelName) : live.seller.shopName;
    return await createNotificationsForUsers(userIds, {
      title: `${name} 라이브 시작`,
      message: `알림을 켜 둔 ${name}님이 "${live.title}" 라이브를 시작했어요. 지금 입장해 보세요!`,
      type: "live_start",
      linkUrl: `/live/${live.shareCode}`,
      eventKey: `live:${liveId}:started`,
    });
  } catch (e) {
    console.error("[notifications] 라이브 시작 알림 생성 실패:", e);
    return 0;
  }
}

/**
 * 주문 결제 완료 시, 구매자에게 인앱 알림을 생성한다.
 * - notifyOrder(주문·배송 알림 수신 동의)가 켜진 경우에만 저장.
 */
export async function notifyOrderPaid(orderId: string): Promise<void> {
  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        orderNumber: true,
        id: true,
        userId: true,
        seller: { select: { shopName: true } },
        user: { select: { buyerProfile: { select: { notifyOrder: true } } } },
      },
    });
    if (!order) return;
    // 비회원 주문 — 인앱 알림을 받을 계정이 없다.
    if (!order.userId) return;
    if (order.user?.buyerProfile && order.user.buyerProfile.notifyOrder === false) return;

    const shippingNotice = await orderShippingNotice(order.id);
    await createNotification({
      userId: order.userId,
      title: "주문이 완료되었습니다",
      message: `${order.seller.shopName} 주문(${order.orderNumber})이 정상 결제되었습니다. ${shippingNotice ? shippingNotice + " " : ""}배송이 시작되면 다시 알려드릴게요.`,
      type: "order",
      linkUrl: `/my/orders/${encodeURIComponent(order.id)}`,
      eventKey: `order:${order.id}:paid`,
    });
  } catch (e) {
    console.error("[notifications] 주문 완료 알림 생성 실패:", e);
  }
}

export async function notifyOrderDelivery(orderId: string, event: "DELIVERING" | "DELIVERED"): Promise<void> {
  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: { orderNumber: true, userId: true, paymentStatus: true, deliveryStatus: true,
        user: { select: { buyerProfile: { select: { notifyOrder: true } } } } },
    });
    if (!order?.userId || order.paymentStatus !== "COMPLETED" || order.deliveryStatus !== event ||
      order.user?.buyerProfile?.notifyOrder === false) return;
    const title = event === "DELIVERED" ? "배송이 완료됐어요" : "상품이 출발했어요";
    await createNotification({
      userId: order.userId, title, type: "order",
      message: `주문 ${order.orderNumber}의 배송 내역을 확인해 주세요.`,
      linkUrl: `/my/orders/${encodeURIComponent(orderId)}`, eventKey: `order:${orderId}:${event}`,
    });
  } catch (error) {
    console.error("[notifications] 배송 알림 생성 실패:", error);
  }
}
