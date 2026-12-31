import { transactionWithRetry } from "@/lib/txRetry";
import { buyerCancelRequestFrom, readOrderPaymentData } from "@/lib/orderCancelData";
// 구매자 취소·반품 요청 (2026-12-07 점검 보완)
//
// 예전에는 구매자 주문 상세에 취소·반품을 요청할 길이 없었다(취소 요청은 셀러만, 고객센터 버튼도 동작 안 함).
// 결제취소 자체는 지금처럼 셀러가 '결제취소 요청' → 최고관리자 승인(PG 취소) 순서로 처리한다.
// 이 API 는 주문 상태를 바꾸지 않고, 구매자의 요청을 셀러와 최고관리자에게 알림으로 전달만 한다
// (셀러 정산 차감 규칙이 걸린 cancelStatus 는 셀러가 요청할 때만 바뀐다).
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canAccessOrder } from "@/lib/guestOrder";
import { writeNotifications, writeAdminNotifications } from "@/lib/notifications";

export const dynamic = "force-dynamic";

const SHIPPED = new Set(["SHIPPED", "DELIVERING", "DELIVERED"]);
const TITLE = "구매자 취소·반품 요청";
const REPEAT_MS = 24 * 60 * 60 * 1000;

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const session = await auth();
    const id = params.id;
    const body = (await request.json().catch(() => ({}))) as { reason?: unknown };
    const reason = String(body?.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 200);

    return await transactionWithRetry(prisma, async (tx) => {
      // 같은 주문의 재시도와 중복 접수를 직렬화한다. 관리자와 셀러 알림은 함께 저장한다.
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${id} FOR UPDATE`;
      const order = await tx.order.findUnique({
        where: { id },
        include: { seller: { select: { userId: true, shopName: true } } },
      });
      if (!order) return NextResponse.json({ error: "주문을 찾을 수 없어요." }, { status: 404 });
      if (!canAccessOrder(order, session?.user?.id)) return NextResponse.json({ error: "본인 주문만 요청할 수 있어요." }, { status: 403 });
      if (order.paymentStatus !== "COMPLETED") return NextResponse.json({ error: "결제가 끝난 주문만 취소·반품을 요청할 수 있어요." }, { status: 400 });
      const status = String(order.status ?? "");
      const delivery = String(order.deliveryStatus ?? "");
      if (["CANCELLED", "REFUNDED", "REFUND_REQUESTED"].includes(status) || order.cancelStatus || delivery === "CANCEL_REQUESTED" || delivery === "CANCEL_COMPLETED")
        return NextResponse.json({ error: "이미 취소가 진행 중이거나 끝난 주문이에요." }, { status: 400 });

      const kind = SHIPPED.has(delivery) ? "반품" : "취소";
      const marker = `주문 ${order.orderNumber}`;
      const sellerUserId: string | null = order.seller?.userId ?? null;

      const paymentData = readOrderPaymentData(order.pgAuthData);
      if (paymentData.refundProcessing) return NextResponse.json({ error: "이미 환불이 처리 중이에요." }, { status: 409 });
      const lastRequest = buyerCancelRequestFrom(paymentData);
      if (lastRequest?.status === "REQUESTED" && Date.now() - Date.parse(lastRequest.requestedAt) < REPEAT_MS) {
        return NextResponse.json({ ok: true, already: true, kind });
      }
      await tx.order.update({ where: { id }, data: { pgAuthData: JSON.stringify({
        ...paymentData, buyerCancelRequest: { requestedAt: new Date().toISOString(), kind, reason, status: "REQUESTED" },
      }) } });

      const amount = Math.round(Number(order.finalAmount ?? 0)).toLocaleString("ko-KR");
      const message = `${marker}(${amount}원)에 구매자가 ${kind}를 요청했어요.${reason ? ` 사유: ${reason}` : ""} 주문 관리에서 확인 후 결제취소 요청을 진행해 주세요.`;
      if (sellerUserId) {
        await writeNotifications(tx, [{ userId: sellerUserId, title: TITLE, message, type: "cancel_request", linkUrl: "/seller/orders" }]);
      }
      await writeAdminNotifications(tx, { title: TITLE, message: `${order.seller?.shopName ?? "셀러"} 샵 ${message}`, type: "cancel_request", linkUrl: `/admin/orders?q=${encodeURIComponent(order.orderNumber)}` });

      return NextResponse.json({ ok: true, kind });
    });
  } catch (e: any) {
    console.error("[buyer-cancel-request]", e?.message || e);
    return NextResponse.json({ error: "요청을 보내지 못했어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
  }
}
