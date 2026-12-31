import { transactionWithRetry } from "@/lib/txRetry";
import { NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { writeAdminNotifications, writeNotifications } from "@/lib/notifications";
import { refundNotices } from "@/lib/refundNotifications";
import { readOrderPaymentData } from "@/lib/orderCancelData";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> | { id: string } };

// POST: 셀러가 부분취소 요청 생성 (관리자 승인 시 PG 환불 실행)
export async function POST(request: Request, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SELLER") {
      return NextResponse.json({ error: "셀러만 부분취소 요청을 할 수 있습니다." }, { status: 403 });
    }

    const { id: orderId } = await Promise.resolve(params);
    const body = await request.json().catch(() => ({}));
    const amount = Math.round(Number((body as any)?.amount));
    const reason = String((body as any)?.reason ?? "").trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: "취소 금액을 올바르게 입력해주세요." }, { status: 400 });
    }
    if (!reason) {
      return NextResponse.json({ error: "취소 사유를 입력해주세요." }, { status: 400 });
    }

    const sellerProfile = await prisma.sellerProfile.findUnique({
      where: { userId: session.user.id },
      select: { id: true, shopName: true },
    });
    if (!sellerProfile) {
      return NextResponse.json({ error: "셀러 프로필을 찾을 수 없습니다." }, { status: 404 });
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        orderNumber: true,
        sellerId: true,
        status: true,
        paymentStatus: true,
        pgTid: true,
        finalAmount: true,
        partialCancelAmount: true,
        cancelStatus: true,
      },
    });
    if (!order) {
      return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
    }
    if (order.sellerId !== sellerProfile.id) {
      return NextResponse.json({ error: "본인 샵의 주문만 요청할 수 있습니다." }, { status: 403 });
    }
    if (order.paymentStatus !== "COMPLETED" || !order.pgTid) {
      return NextResponse.json({ error: "PG 결제 완료 상태의 주문만 부분취소 요청이 가능합니다." }, { status: 400 });
    }
    if (["CANCELLED", "REFUNDED", "REFUND_REQUESTED"].includes(order.status)) {
      return NextResponse.json({ error: "이미 취소/환불 처리된 주문입니다." }, { status: 400 });
    }
    // 전액취소 워크플로가 진행 중이면 금액 충돌을 막기 위해 부분취소 요청을 받지 않는다.
    if (order.cancelStatus) {
      return NextResponse.json({ error: "결제취소 요청이 진행 중인 주문입니다. 철회 후 다시 시도해주세요." }, { status: 400 });
    }

    const remain =
      Math.round(Number(order.finalAmount)) - Math.round(Number(order.partialCancelAmount ?? 0));
    if (remain <= 0) {
      return NextResponse.json({ error: "이미 전액이 취소된 결제입니다." }, { status: 400 });
    }
    if (amount > remain) {
      return NextResponse.json(
        { error: `취소 가능 잔액(${remain.toLocaleString()}원)을 초과했습니다.` },
        { status: 400 },
      );
    }

    const pending = await prisma.partialCancelRequest.findFirst({
      where: { orderId: order.id, status: "REQUESTED" },
    });
    if (pending) {
      return NextResponse.json({ error: "이미 처리 대기 중인 부분취소 요청이 있습니다." }, { status: 400 });
    }

    const created = await transactionWithRetry(prisma, async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
      const current = await tx.order.findUnique({ where: { id: orderId }, select: { cancelStatus: true, paymentStatus: true, partialCancelAmount: true, pgAuthData: true } });
      if (!current || current.cancelStatus || current.paymentStatus !== "COMPLETED" ||
        readOrderPaymentData(current.pgAuthData).refundProcessing ||
        amount > Math.round(Number(order.finalAmount)) - Math.round(Number(current.partialCancelAmount ?? 0))) return null;
      if (await tx.partialCancelRequest.findFirst({ where: { orderId, status: { in: ["REQUESTED", "PROCESSING"] } } })) return null;
      const row = await tx.partialCancelRequest.create({
        data: {
          orderId: order.id,
          sellerId: sellerProfile.id,
          amount,
          reason,
          requestedBy: session.user.id!,
        },
      });

      await writeAdminNotifications(tx, {
        title: "부분취소 요청",
        message: `${sellerProfile.shopName} 셀러가 주문 ${order.orderNumber}의 ${amount.toLocaleString("ko-KR")}원 부분취소를 요청했습니다.`,
        type: "partial_cancel_request", linkUrl: `/admin/orders?q=${encodeURIComponent(order.orderNumber)}`, eventKey: `partial-refund:${row.id}:requested`,
      });
      return row;
    });
    if (!created) return NextResponse.json({ error: "다른 환불 요청이 진행 중이거나 주문 상태가 바뀌었습니다." }, { status: 409 });

    return NextResponse.json({ ok: true, request: { id: created.id, amount, reason } });
  } catch (e: any) {
    return NextResponse.json(
      { error: `부분취소 요청 실패: ${e?.message ?? "unknown"}` },
      { status: 500 },
    );
  }
}

// DELETE: 셀러가 대기 중인 본인 요청 철회
export async function DELETE(_request: Request, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SELLER") {
      return NextResponse.json({ error: "셀러만 철회할 수 있습니다." }, { status: 403 });
    }

    const { id: orderId } = await Promise.resolve(params);
    const pending = await prisma.partialCancelRequest.findFirst({
      where: { orderId, status: "REQUESTED" },
    });
    if (!pending) {
      return NextResponse.json({ error: "대기 중인 부분취소 요청이 없습니다." }, { status: 404 });
    }
    if (pending.requestedBy !== session.user.id) {
      return NextResponse.json({ error: "본인이 요청한 건만 철회할 수 있습니다." }, { status: 403 });
    }

    const withdrawn = await prisma.partialCancelRequest.updateMany({
      where: { id: pending.id, status: "REQUESTED" },
      data: { status: "WITHDRAWN", processedAt: new Date() },
    });
    if (withdrawn.count !== 1) return NextResponse.json({ error: "이미 처리 중인 신청입니다." }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: `철회 실패: ${e?.message ?? "unknown"}` }, { status: 500 });
  }
}

// PATCH: 최고관리자가 대기 중인 요청 반려 (승인은 시드페이 취소 API가 requestId 로 처리)
export async function PATCH(request: Request, { params }: Params) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "관리자만 처리할 수 있습니다." }, { status: 403 });
    }

    const { id: orderId } = await Promise.resolve(params);
    const body = await request.json().catch(() => ({}));
    const rejectReason = typeof body?.rejectReason === "string" ? body.rejectReason.trim().slice(0, 500) : "";
    if (!rejectReason) return NextResponse.json({ error: "반려 사유를 입력해 주세요." }, { status: 400 });

    const pending = await prisma.partialCancelRequest.findFirst({
      where: { orderId, status: "REQUESTED" },
      include: { order: { select: { orderNumber: true, userId: true } } },
    });
    if (!pending?.order) {
      return NextResponse.json({ error: "대기 중인 부분취소 요청이 없습니다." }, { status: 404 });
    }

    const changed = await transactionWithRetry(prisma, async (tx) => {
      const result = await tx.partialCancelRequest.updateMany({
        where: { id: pending.id, status: "REQUESTED" },
        data: {
          status: "REJECTED",
          processedBy: session.user.id,
          processedAt: new Date(),
          rejectReason: rejectReason || null,
        },
      });

      if (result.count !== 1) return false;
      await writeNotifications(tx, refundNotices({
        id: orderId, reference: `주문 ${pending.order!.orderNumber}`,
        buyerId: pending.order!.userId, sellerId: pending.requestedBy,
        partial: true, status: "rejected", amount: Number(pending.amount), reason: rejectReason,
        eventKey: `partial-refund:${pending.id}:rejected`,
      }));
      return true;
    });
    if (!changed) return NextResponse.json({ error: "이미 처리되었거나 요청 상태가 바뀌었습니다." }, { status: 409 });

    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: `반려 실패: ${e?.message ?? "unknown"}` }, { status: 500 });
  }
}
