import { transactionWithRetry } from "@/lib/txRetry";
import { NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { sendNotifications, writeAdminNotifications } from "@/lib/notifications";
import { refundNotices } from "@/lib/refundNotifications";
import { SHIPPING_STATUS_AWAITING } from "@/lib/shopOrderForm";
import {
  CANCEL_STATUS,
  canSellerCancelAccountOrder,
  canSellerRequestCardCancel,
  canSellerWithdrawCancel,
} from "@/lib/socialOrderCancel";
import { parseQuickProductItems } from "@/lib/quickProduct";
import { releaseQuickStockInTx, toQuickStockOps } from "@/lib/quickProductStock";
import { notifyWaitingBuyers } from "@/lib/quickProductWaiting";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

/**
 * 셀러의 주문서 취소 처리.
 *
 *  action = "cancel"           계좌 입금 주문서를 셀러가 직접 취소 (환불 송금은 시스템 밖에서 이미 완료)
 *  action = "request"          카드 결제 주문서 전액취소 요청 (관리자 승인 필요)
 *  action = "withdraw"         카드 전액취소 요청 철회 (관리자 처리 전에만)
 *  action = "partial-request"  카드 결제 주문서 부분취소 요청 (관리자 승인 필요)
 *  action = "partial-withdraw" 카드 부분취소 요청 철회
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SELLER") {
      return NextResponse.json({ error: "셀러만 처리할 수 있습니다." }, { status: 403 });
    }
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }

    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user.id },
      select: { id: true },
    });
    if (!seller) {
      return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 403 });
    }

    const { id } = await Promise.resolve(params);
    const order = await prisma.socialOrder.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        sellerId: true,
        buyerUserId: true,
        orderType: true,
        paymentStatus: true,
        cancelStatus: true,
        amount: true,
        partialCancelledAmount: true,
        quickProductItems: true,
        isWaiting: true,
      },
    });
    if (!order) {
      return NextResponse.json({ error: "주문서를 찾을 수 없습니다." }, { status: 404 });
    }
    if (order.sellerId !== seller.id) {
      return NextResponse.json({ error: "본인 주문서만 처리할 수 있습니다." }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || "");
    const reason = String(body?.reason || "").trim().slice(0, 500) || null;
    const now = new Date();

    // ── 카드 결제 주문서: 부분취소 요청 ──────────────────────────────
    if (action === "partial-request") {
      const check = canSellerRequestCardCancel(order);
      // 부분취소는 이미 전액취소 요청이 진행 중일 때 막는다
      if (!check.ok) return NextResponse.json({ error: check.reason }, { status: 400 });
      if (!reason) {
        return NextResponse.json({ error: "취소 사유를 입력해 주세요." }, { status: 400 });
      }

      const partialAmount = Math.round(Number(body?.partialAmount));
      if (!Number.isFinite(partialAmount) || partialAmount <= 0) {
        return NextResponse.json({ error: "취소 금액을 올바르게 입력해 주세요." }, { status: 400 });
      }

      // 잔여 결제액 = 결제 금액 - 이미 승인된 부분취소 누적액.
      // 결제액만 비교하면 60% 취소 후 다시 60% 요청이 통과해 초과 환불(장부상 누적액 > 결제액)이 난다.
      const orderAmount = Math.round(Number(order.amount ?? 0));
      const alreadyCancelled = Math.round(Number(order.partialCancelledAmount ?? 0));
      const remaining = Math.max(0, orderAmount - alreadyCancelled);
      if (remaining <= 0) {
        return NextResponse.json(
          { error: "이미 결제 금액 전액이 부분취소되어 더 이상 취소할 수 없습니다." },
          { status: 400 },
        );
      }
      if (partialAmount > remaining) {
        return NextResponse.json(
          {
            error:
              alreadyCancelled > 0
                ? `취소 금액(${partialAmount.toLocaleString()}원)이 잔여 결제 금액(${remaining.toLocaleString()}원 = 결제 ${orderAmount.toLocaleString()}원 - 기취소 ${alreadyCancelled.toLocaleString()}원)을 초과합니다.`
                : `취소 금액(${partialAmount.toLocaleString()}원)이 결제 금액(${orderAmount.toLocaleString()}원)을 초과합니다.`,
          },
          { status: 400 },
        );
      }

      // 이미 대기 중인 부분취소 요청이 있으면 중복 방지
      const existing = await prisma.partialCancelRequest.findFirst({
        where: { socialOrderId: order.id, status: { in: ["REQUESTED", "PROCESSING"] } },
      });
      if (existing) {
        return NextResponse.json({ error: "이미 처리 대기 중인 부분취소 요청이 있습니다." }, { status: 400 });
      }

      const created = await transactionWithRetry(prisma, async (tx) => {
        await tx.$queryRaw`SELECT id FROM social_orders WHERE id = ${order.id} FOR UPDATE`;
        const current = await tx.socialOrder.findUnique({ where: { id }, select: { orderType: true, paymentStatus: true, cancelStatus: true, amount: true, partialCancelledAmount: true } });
        if (!current || !canSellerRequestCardCancel(current).ok || partialAmount > Number(current.amount ?? 0) - Number(current.partialCancelledAmount ?? 0)) return null;
        if (await tx.partialCancelRequest.findFirst({ where: { socialOrderId: id, status: { in: ["REQUESTED", "PROCESSING"] } }, select: { id: true } })) return null;
        const row = await tx.partialCancelRequest.create({
          data: { socialOrderId: order.id, sellerId: seller.id, amount: partialAmount, reason, requestedBy: session.user!.id! },
        });
        const info = await tx.sellerProfile.findUnique({ where: { id: seller.id }, select: { shopName: true } });
        await writeAdminNotifications(tx, {
          title: "카드결제 주문서 부분취소 요청",
          message: `${info?.shopName ?? "셀러"} 셀러가 주문서 "${order.title || order.id}"의 ${partialAmount.toLocaleString("ko-KR")}원 부분취소를 요청했습니다.`,
          type: "partial_cancel_request", linkUrl: `/admin/social-orders?focus=${encodeURIComponent(order.id)}`,
          eventKey: `form-refund:${row.id}:requested`,
        });
        return row;
      });
      if (!created) return NextResponse.json({ error: "다른 취소 요청이 진행 중이거나 주문서 상태가 바뀌었습니다." }, { status: 409 });

      return NextResponse.json({ ok: true, request: { id: created.id, amount: partialAmount, reason } });
    }

    // ── 카드 결제 주문서: 부분취소 요청 철회 ──────────────────────────
    if (action === "partial-withdraw") {
      const pending = await prisma.partialCancelRequest.findFirst({
        where: { socialOrderId: order.id, status: "REQUESTED" },
      });
      if (!pending) {
        return NextResponse.json({ error: "대기 중인 부분취소 요청이 없습니다." }, { status: 404 });
      }
      if (pending.requestedBy !== session.user!.id) {
        return NextResponse.json({ error: "본인이 요청한 건만 철회할 수 있습니다." }, { status: 403 });
      }

      const withdrawn = await prisma.partialCancelRequest.updateMany({
        where: { id: pending.id, status: "REQUESTED" },
        data: { status: "WITHDRAWN", processedAt: now },
      });
      if (withdrawn.count !== 1) return NextResponse.json({ error: "이미 처리 중인 신청입니다." }, { status: 409 });
      return NextResponse.json({ ok: true });
    }

    // ── 계좌 입금 주문서: 셀러가 직접 취소 (승인 절차 없음) ──────────────
    if (action === "cancel") {
      const check = canSellerCancelAccountOrder(order);
      if (!check.ok) return NextResponse.json({ error: check.reason }, { status: 400 });

      // ★ 재고 복원은 멱등하지 않다(두 번 부르면 재고가 부풀어 오른다).
      //   그래서 "아직 취소되지 않은 건" 을 조건부로 먼저 전이시키고,
      //   실제로 전이에 성공한(count===1) 호출에서만 재고를 되돌린다.
      const restoredProductIds = await transactionWithRetry(prisma, async (tx) => {
        const flipped = await tx.socialOrder.updateMany({
          // 취소한 적 없는 주문서는 cancelStatus 가 비어 있다(NULL). NULL 을 함께 챙기지 않으면 한 건도 취소되지 않는다.
          where: { id, OR: [{ cancelStatus: null }, { cancelStatus: { not: CANCEL_STATUS.COMPLETED } }] },
          data: {
            cancelStatus: CANCEL_STATUS.COMPLETED,
            cancelReason: reason,
            cancelRequestedBy: session.user!.id as string,
            cancelRequestedAt: now,
            cancelledAt: now,
            cancelAmount: order.amount ?? null,
            // 결제(입금) 상태도 되돌린다 — 정산·집계에서 취소된 건이 매출로 남지 않도록
            paymentStatus: "CANCELLED",
            status: "CANCELLED",
            // 취소되면 진행 상태도 처음(결제 대기)으로 되돌린다
            shippingStatus: SHIPPING_STATUS_AWAITING,
          },
        });
        // 다른 요청이 이미 취소했다 — 재고는 그쪽에서 되돌렸으므로 여기선 아무것도 하지 않는다.
        if (flipped.count !== 1) return [];
        // 대기 주문서는 애초에 재고를 잡지 않았으므로 되돌릴 것이 없다.
        // 방금 구매자가 '주문 진행'을 눌러 재고를 잡았을 수 있으므로, 취소로 잠근 뒤의 값을 다시 읽는다.
        const current = await tx.socialOrder.findUnique({ where: { id }, select: { isWaiting: true, quickProductItems: true } });
        if (!current || current.isWaiting) return [];
        const ops = toQuickStockOps(parseQuickProductItems(current.quickProductItems));
        if (ops.length === 0) return [];
        return await releaseQuickStockInTx(tx, ops);
      });

      // 재고가 다시 생겼으니 대기자에게 알린다 (실패해도 취소는 이미 끝났다).
      await notifyWaitingBuyers(order.sellerId, restoredProductIds);

      if (order.paymentStatus === "PAID") {
        await sendNotifications(refundNotices({
          id, reference: `주문서 "${order.title || id}"`, buyerId: order.buyerUserId,
          form: true, amount: Number(order.amount ?? 0), status: "completed", eventKey: `form-refund:${id}:full`,
        }));
      }

      const updated = await prisma.socialOrder.findUnique({
        where: { id },
        select: { id: true, cancelStatus: true, cancelledAt: true, paymentStatus: true },
      });
      return NextResponse.json({ success: true, ...updated });
    }

    // ── 카드 결제 주문서: 취소 요청 ────────────────────────────────────
    if (action === "request") {
      const check = canSellerRequestCardCancel(order);
      if (!check.ok) return NextResponse.json({ error: check.reason }, { status: 400 });
      // 부분취소 대기 중이면 전액취소 요청 차단
      const pendingPartial = await prisma.partialCancelRequest.findFirst({
        where: { socialOrderId: id, status: { in: ["REQUESTED", "PROCESSING"] } },
      });
      if (pendingPartial) {
        return NextResponse.json(
          { error: "부분취소 요청이 진행 중입니다. 철회 후 전액취소를 요청해 주세요." },
          { status: 400 },
        );
      }
      if (!reason) {
        return NextResponse.json({ error: "취소 사유를 입력해 주세요." }, { status: 400 });
      }

      const updated = await transactionWithRetry(prisma, async (tx) => {
        await tx.$queryRaw`SELECT id FROM social_orders WHERE id = ${id} FOR UPDATE`;
        const current = await tx.socialOrder.findUnique({ where: { id }, select: { orderType: true, paymentStatus: true, cancelStatus: true } });
        if (!current || !canSellerRequestCardCancel(current).ok) return null;
        if (await tx.partialCancelRequest.findFirst({ where: { socialOrderId: id, status: { in: ["REQUESTED", "PROCESSING"] } }, select: { id: true } })) return null;
        const row = await tx.socialOrder.update({
          where: { id },
          data: {
            cancelStatus: CANCEL_STATUS.REQUESTED, cancelReason: reason,
            cancelRequestedBy: session.user.id, cancelRequestedAt: now, cancelRejectReason: null,
          },
          select: { id: true, cancelStatus: true, cancelRequestedAt: true },
        });
        const info = await tx.sellerProfile.findUnique({ where: { id: seller.id }, select: { shopName: true } });
        await writeAdminNotifications(tx, {
          title: "카드결제 주문서 취소 요청",
          message: `${info?.shopName ?? "셀러"} 셀러가 주문서 "${order.title || order.id}"의 전액취소를 요청했습니다. 사유: ${reason}`,
          type: "cancel_request", linkUrl: `/admin/social-orders?focus=${encodeURIComponent(id)}`,
        });
        return row;
      });
      if (!updated) return NextResponse.json({ error: "다른 취소 요청이 진행 중이거나 주문서 상태가 바뀌었습니다." }, { status: 409 });
      return NextResponse.json({ success: true, ...updated });
    }

    // ── 카드 취소 요청 철회 ────────────────────────────────────────────
    if (action === "withdraw") {
      const check = canSellerWithdrawCancel(order);
      if (!check.ok) return NextResponse.json({ error: check.reason }, { status: 400 });

      const updated = await prisma.socialOrder.updateMany({
        where: { id, cancelStatus: CANCEL_STATUS.REQUESTED },
        data: {
          cancelStatus: null,
          cancelRequestedAt: null,
          cancelRequestedBy: null,
          cancelReason: null,
        },
      });
      if (updated.count !== 1) return NextResponse.json({ error: "이미 처리 중인 신청입니다." }, { status: 409 });
      return NextResponse.json({ success: true, id, cancelStatus: null });
    }

    return NextResponse.json({ error: "알 수 없는 요청입니다." }, { status: 400 });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "unknown";
    console.error("[social-orders cancel]", message);
    return NextResponse.json({ error: "취소 처리에 실패했습니다." }, { status: 500 });
  }
}
