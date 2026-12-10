import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notifyShippingStartToBuyer } from "@/lib/alimtalkTriggers";
import { notifyOrderDelivery } from "@/lib/notifications";

export const dynamic = "force-dynamic";

const DELIVERY_STATUS_LABELS: Record<string, string> = {
  PAYMENT_COMPLETED: "결제 완료",
  PREPARING: "상품 준비 중",
  SHIPPED: "배송 준비",
  DELIVERING: "배송 중",
  DELIVERED: "배송 완료",
  CANCELLED: "취소",
  CANCEL_REQUESTED: "결제취소 요청중",
  CANCEL_COMPLETED: "결제취소 완료",
};

// GET: 배송 상태 조회
async function canViewDelivery(orderId: string, userId: string, role: string): Promise<boolean> {
  if (role === "SUPER_ADMIN") return true;
  const o = await prisma.order.findUnique({
    where: { id: orderId },
    select: { userId: true, sellerId: true, items: { select: { productId: true } } },
  });
  if (!o) return false;
  if (o.userId && o.userId === userId) return true;
  if (role === "SELLER") {
    const s = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true } });
    return !!s && s.id === o.sellerId;
  }
  const productIds = o.items.map((i) => i.productId).filter(Boolean) as string[];
  if (role === "BRAND_ADMIN") {
    const b = await prisma.brandProfile.findUnique({ where: { userId }, select: { id: true } });
    if (!b || productIds.length === 0) return false;
    return (await prisma.product.count({ where: { id: { in: productIds }, brandId: b.id } })) > 0;
  }
  if (role === "MIDDLE_ADMIN") {
    const m = await prisma.middleAdminProfile.findUnique({ where: { userId }, select: { id: true } });
    if (!m) return false;
    const seller = await prisma.sellerProfile.findUnique({ where: { id: o.sellerId }, select: { middleAdminId: true } });
    if (seller?.middleAdminId === m.id) return true;
    if (productIds.length === 0) return false;
    return (await prisma.product.count({ where: { id: { in: productIds }, OR: [{ middleAdminId: m.id }, { brand: { middleAdminId: m.id } }] } })) > 0;
  }
  return false;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }

    const resolvedParams = await Promise.resolve(params);
    const orderId = resolvedParams.id;

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        deliveryStatus: true,
        deliveryTracking: true,
        deliveryCourier: true,
        deliveryUpdatedAt: true,
        deliveryUpdatedBy: true,
      } as any,
    });

    if (!order) {
      return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
    }
    // 2026-11-26: 주문 관계자(구매자·판매 셀러·상품 브랜드·관리자·중간관리자)만 조회
    if (!(await canViewDelivery(orderId, session.user.id as string, (session.user as any).role as string))) {
      return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
    }

    return NextResponse.json({ delivery: order });
  } catch (e: any) {
    console.error("[delivery GET]", e?.message || e);
    return NextResponse.json({ error: "조회에 실패했습니다." }, { status: 500 });
  }
}

// PATCH: 배송 상태 업데이트 (SUPER_ADMIN, BRAND_ADMIN, MIDDLE_ADMIN만 가능)
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }

    const role = (session.user as any).role as string;
    const allowedRoles = ["SUPER_ADMIN", "BRAND_ADMIN", "MIDDLE_ADMIN", "SELLER"];
    if (!allowedRoles.includes(role)) {
      return NextResponse.json({ error: "배송 상태를 변경할 권한이 없습니다." }, { status: 403 });
    }

    const resolvedParams = await Promise.resolve(params);
    const orderId = resolvedParams.id;

    const body = await request.json();
    const { deliveryStatus, deliveryCourier, deliveryTracking } = body;

    if (deliveryStatus && !DELIVERY_STATUS_LABELS[deliveryStatus]) {
      return NextResponse.json({ error: "올바르지 않은 배송 상태입니다." }, { status: 400 });
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, deliveryTracking: true, deliveryStatus: true, sellerId: true },
    });

    if (!order) {
      return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
    }

    // 셀러는 자기 주문만 변경할 수 있다 (관리자 역할은 기존대로 전체 허용).
    if (role === "SELLER") {
      const seller = await prisma.sellerProfile.findUnique({
        where: { userId: session.user.id as string },
        select: { id: true },
      });
      if (!seller || seller.id !== order.sellerId) {
        return NextResponse.json({ error: "배송 상태를 변경할 권한이 없습니다." }, { status: 403 });
      }
    }

    const updated = await prisma.order.update({
      where: { id: orderId },
      data: {
        ...(deliveryStatus !== undefined && { deliveryStatus } as any),
        ...(deliveryCourier !== undefined && { deliveryCourier: deliveryCourier || null } as any),
        ...(deliveryTracking !== undefined && { deliveryTracking: deliveryTracking || null } as any),
        ...({ deliveryUpdatedAt: new Date(), deliveryUpdatedBy: session.user.email || "" } as any),
      },
      select: {
        id: true,
        deliveryStatus: true,
        deliveryTracking: true,
        deliveryCourier: true,
        deliveryUpdatedAt: true,
        deliveryUpdatedBy: true,
        shippedAt: true,
      } as any,
    });

    // 배송 시작 알림톡 — 셀러샵 주문서(api/social-orders/[id])와 같은 규칙.
    //  · 판매 셀러가 '배송 알림톡' 스위치(SellerProfile.shippingAlimtalkEnabled)를 켜 둔 경우에만 보낸다.
    //  · 송장이 있는 채로 '처음' 배송중(DELIVERING)이 될 때 한 번만 — 발송일(shippedAt)을
    //    updateMany(shippedAt=null)로 먼저 차지한 요청만 보낸다(동시 저장·재저장·송장 오타 정정 시 중복 발송 방지).
    //  · 관리자(SUPER/BRAND/MIDDLE)가 처리해도 같은 규칙(그 주문 셀러의 스위치)을 따른다.
    //  · 옛 주문 보호: 예전 규칙은 '송장이 새로 들어갈 때마다' 알림톡을 보내고 shippedAt 을 남기지 않았다.
    //    이 요청 전에 이미 송장이 저장돼 있던 주문은 그때 알림톡이 나간 것으로 보고,
    //    발송일(shippedAt)만 찍고 다시 보내지 않는다(중복 발송·과금 방지).
    //  실패해도 배송 상태 저장은 이미 끝났으므로 응답에는 영향을 주지 않는다.
    const prev = order as unknown as { deliveryStatus?: string | null; deliveryTracking?: string | null; sellerId: string };
    const nowStatus = (updated as any).deliveryStatus as string | null | undefined;
    const nowTracking = String((updated as any).deliveryTracking ?? "").trim();
    const hadTracking = String(prev.deliveryTracking ?? "").trim() !== "";
    const wasShipping = prev.deliveryStatus === "DELIVERING" && hadTracking;
    let shippedAtOut: Date | null = ((updated as any).shippedAt as Date | null) ?? null;
    if ((nowStatus === "DELIVERING" && nowTracking && !wasShipping) ||
      (nowStatus === "DELIVERED" && prev.deliveryStatus !== nowStatus)) {
      await notifyOrderDelivery(orderId, nowStatus);
    }
    if (nowStatus === "DELIVERING" && nowTracking && !wasShipping) {
      try {
        const now = new Date();
        const claimed = await prisma.order.updateMany({
          where: { id: orderId, shippedAt: null },
          data: { shippedAt: now },
        });
        if (claimed.count === 1) shippedAtOut = now;
        // 송장이 이 요청에서 처음 들어온 주문만 보낸다 (이미 송장이 있던 옛 주문은 예전 규칙으로 이미 발송됨)
        if (claimed.count === 1 && !hadTracking) {
          const seller = await prisma.sellerProfile.findUnique({
            where: { id: prev.sellerId },
            select: { shippingAlimtalkEnabled: true },
          });
          if (seller?.shippingAlimtalkEnabled === true) {
            await notifyShippingStartToBuyer(orderId);
          }
        }
      } catch (e) {
        console.error("[delivery] 배송 시작 알림톡 오류:", e);
      }
    }

    // 응답 형태는 그대로, shippedAt(발송일)만 덧붙인다 — 화면의 '이미 발송' 안내에 쓴다
    return NextResponse.json({
      delivery: { ...(updated as any), shippedAt: shippedAtOut ? shippedAtOut.toISOString() : null },
    });
  } catch (e: any) {
    console.error("[delivery PATCH]", e?.message || e);
    return NextResponse.json({ error: "배송 상태 업데이트에 실패했습니다." }, { status: 500 });
  }
}
