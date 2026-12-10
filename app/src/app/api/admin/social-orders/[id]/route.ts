import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { normalizeOrderType, SHIPPING_STATUS_AWAITING } from "@/lib/shopOrderForm";
import { parseQuickProductItems } from "@/lib/quickProduct";
import { formatPhone } from "@/lib/moTemplate";
import { pgProviderLabel } from "@/lib/pgProvider";
import { socialOrderInstallmentMonths } from "@/lib/socialOrderInstallment";

export const dynamic = "force-dynamic";

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const num = (v: unknown) => (v == null ? null : Number(v));

// GET: 관리자용 주문서 상세 — 주문 상품(옵션·수량·금액), 금액 내역, 구매자·결제·배송·취소 이력
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }
  if ((session.user as any).role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "관리자만 접근할 수 있습니다." }, { status: 403 });
  }

  const r = await prisma.socialOrder.findUnique({
    where: { id: params.id },
    include: { partialCancelRequests: { orderBy: { createdAt: "asc" } } },
  });
  if (!r) return NextResponse.json({ error: "주문서를 찾을 수 없습니다." }, { status: 404 });

  const userIds = [
    r.buyerUserId,
    r.cancelRequestedBy,
    r.cancelProcessedBy,
    ...r.partialCancelRequests.flatMap((p) => [p.requestedBy, p.processedBy]),
  ].filter((v): v is string => !!v);

  const [seller, product, live, users] = await Promise.all([
    prisma.sellerProfile.findUnique({
      where: { id: r.sellerId },
      select: { shopName: true, user: { select: { name: true } } },
    }),
    // 상품상세에서 작성된 옛 주문서는 상품에 묶여 있다
    r.productId
      ? prisma.product.findUnique({ where: { id: r.productId }, select: { name: true, basePrice: true } })
      : null,
    r.liveStreamId
      ? prisma.liveStream.findUnique({ where: { id: r.liveStreamId }, select: { title: true, startedAt: true } })
      : null,
    userIds.length
      ? prisma.user.findMany({ where: { id: { in: [...new Set(userIds)] } }, select: { id: true, name: true, email: true } })
      : [],
  ]);
  const userName = (id: string | null) => {
    if (!id) return null;
    const u = users.find((x) => x.id === id);
    return u ? u.name || u.email || id : id;
  };

  const quickItems = parseQuickProductItems(r.quickProductItems).map((it) => {
    const options = (it.selectedOptions ?? []).map((o) => ({ name: o.name, label: o.label, addPrice: o.addPrice || 0 }));
    return {
      id: it.id,
      name: it.name,
      price: it.price,
      quantity: it.quantity,
      lineTotal: it.price * it.quantity,
      shippingFee: it.shippingFee ?? 0,
      shipSeparately: it.shipSeparately === true,
      options,
    };
  });

  const buyer = r.buyerUserId ? users.find((u) => u.id === r.buyerUserId) : null;
  const paid = r.paymentStatus === "PAID" || r.status === "CONFIRMED";

  return NextResponse.json({
    order: {
      id: r.id,
      title: r.title || "주문건",
      orderType: normalizeOrderType(r.orderType),
      orderChannel: r.orderChannel || "SHOP",
      shopName: seller?.shopName || "",
      sellerName: seller?.user?.name || "",
      liveTitle: live?.title || null,
      liveStartedAt: iso(live?.startedAt),

      // ── 주문 상품 ──
      quickItems,
      productNameText: r.productNameText || null,
      legacyProduct: product ? { name: product.name, basePrice: Number(product.basePrice) } : null,
      quantity: r.quantity ?? null,

      // ── 금액 ──
      amount: num(r.amount),
      productAmount: num(r.productAmount),
      shippingFee: num(r.shippingFee),
      shippingAdjust: num(r.shippingAdjust),
      paymentAmount: r.paymentAmount ?? null,
      partialCancelledAmount: r.partialCancelledAmount ?? 0,
      cancelAmount: num(r.cancelAmount),
      settlementRateSnapshot: num(r.settlementRateSnapshot),

      // ── 구매자 ──
      buyerName: r.name,
      phone: formatPhone(r.phone),
      address: r.address,
      depositorName: r.depositorName || null,
      snsPlatform: r.snsPlatform || null,
      snsHandle: r.snsHandle || null,
      snsNickname: r.snsNickname || null,
      buyerAccount: buyer ? { name: buyer.name || "", email: buyer.email || "" } : null,
      sellerMemo: r.sellerMemo || null,

      // ── 결제 ──
      paymentStatus: paid ? "PAID" : r.paymentStatus || "PENDING",
      payEnabled: r.payEnabled,
      pgProvider: r.pgProvider ? pgProviderLabel(r.pgProvider) : null,
      pgTid: r.pgTid || null,
      paymentPgOrderId: r.paymentPgOrderId || null,
      installmentMonths: socialOrderInstallmentMonths(r.pgQuotaMon),
      paidAt: iso(r.paidAt),

      // ── 배송 ──
      shippingStatus: r.shippingStatus || SHIPPING_STATUS_AWAITING,
      deliveryCourier: r.deliveryCourier || null,
      deliveryTracking: r.deliveryTracking || null,
      shippedAt: iso(r.shippedAt),

      // ── 취소 ──
      cancelStatus: r.cancelStatus || null,
      cancelReason: r.cancelReason || null,
      cancelRejectReason: r.cancelRejectReason || null,
      cancelRequestedAt: iso(r.cancelRequestedAt),
      cancelRequestedBy: userName(r.cancelRequestedBy),
      cancelApprovedAt: iso(r.cancelApprovedAt),
      cancelProcessedBy: userName(r.cancelProcessedBy),
      cancelledAt: iso(r.cancelledAt),
      partialCancels: r.partialCancelRequests.map((p) => ({
        id: p.id,
        amount: Number(p.amount),
        reason: p.reason,
        status: p.status,
        rejectReason: p.rejectReason || null,
        requestedBy: userName(p.requestedBy),
        processedBy: userName(p.processedBy),
        createdAt: iso(p.createdAt),
        processedAt: iso(p.processedAt),
      })),

      // ── 기타 ──
      isWaiting: r.isWaiting === true,
      waitingAt: iso(r.waitingAt),
      alimtalkSentAt: iso(r.alimtalkSentAt),
      alimtalkSentCount: r.alimtalkSentCount,
      createdAt: iso(r.createdAt),
      updatedAt: iso(r.updatedAt),
    },
  });
}
