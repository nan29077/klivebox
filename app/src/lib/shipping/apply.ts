/**
 * 송장관리 — 서버 전용. 송장번호를 주문에 붙인다(엑셀 일괄 올리기).
 *
 * 각 주문 종류의 '기존 송장 저장' 과 같은 규칙을 그대로 따른다.
 *  · 상품 주문   = api/orders/[id]/delivery (송장 + 배송 중, 처음 한 번만 발송일·배송 시작 알림톡)
 *  · 셀러샵 주문서 = api/social-orders/[id] (처음 송장이면 배송중으로, 발송일 한 번만, 셀러 스위치가 켜져 있으면 알림톡)
 *  · 폐쇄몰 주문 = 몰 송장 일괄 등록과 같음 (결제 완료 → 상품 준비 → 배송 중, 배송 중이면 송장만 고침)
 *  · 패키지 발주서 = 송장 기록 + 발주 단계 '배송 중'
 * 이미 같은 송장이 들어 있으면 아무것도 바꾸지 않는다(알림 중복 방지).
 * 권한 확인은 호출하는 쪽이 rowsByRefs 로 이미 끝낸 행만 넘긴다.
 */
import { prisma } from "@/lib/prisma";
import { courierLabel, findCourier, COURIER_OTHER } from "@/lib/courier";
import { notifyShippingStartToBuyer, notifyShopOrderShippingStartToBuyer } from "@/lib/alimtalkTriggers";
import { BUYER_NOTICE, sendBuyerOrderNotice } from "@/lib/buyerOrderNotify";
import { notifyOrderDelivery } from "@/lib/notifications";
import { SHIPPING_STATUS_AWAITING, normalizeOrderType, shippingStatusLabel } from "@/lib/shopOrderForm";
import { advanceOrder } from "@/lib/mall/core";
import type { ShipRow, ShipViewer } from "./scope";

export type ApplyAction = "shipped" | "updated" | "same";
export interface ApplyResult {
  action: ApplyAction;
}

export interface CourierPick {
  code: string; // lib/courier.ts 코드 또는 OTHER
  name?: string | null; // OTHER 일 때 택배사 이름
}

/** 화면 표시용 택배사 이름 */
export function courierDisplay(c: CourierPick): string {
  if (c.code === COURIER_OTHER) return String(c.name ?? "").trim() || "기타";
  return courierLabel(c.code);
}

/** 엑셀에 적힌 택배사 글자 → 코드표. 못 찾으면 null */
export function courierFromText(text: unknown): CourierPick | null {
  const t = String(text ?? "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  if (!t) return null;
  const alias: [RegExp, string][] = [
    [/cj|대한통운/, "CJ"],
    [/우체국|epost|우편/, "EPOST"],
    [/롯데|lotte/, "LOTTE"],
    [/한진|hanjin/, "HANJIN"],
    [/로젠|logen/, "LOGEN"],
    [/경동/, "KYUNGDONG"],
    [/cu|씨유/, "CU"],
    [/gs|지에스/, "GS25"],
    [/대신/, "DAESIN"],
    [/일양/, "ILYANG"],
  ];
  for (const [re, code] of alias) if (re.test(t)) return { code };
  const exact = findCourier(String(text ?? "").trim().toUpperCase());
  if (exact) return { code: exact.code };
  return { code: COURIER_OTHER, name: String(text ?? "").trim().slice(0, 40) };
}

const ORDER_AUTO_FROM = [null, "", "PAYMENT_COMPLETED", "PREPARING", "SHIPPED"];
const SHOP_AUTO_FROM: string[] = ["", SHIPPING_STATUS_AWAITING, "PAID", "PENDING", "PREPARING"];

async function applyOrder(v: ShipViewer, row: ShipRow, c: CourierPick, tracking: string): Promise<ApplyResult> {
  const label = courierDisplay(c);
  const o = await prisma.order.findUnique({
    where: { id: row.sourceId },
    select: { id: true, sellerId: true, deliveryStatus: true, deliveryCourier: true, deliveryTracking: true, cancelStatus: true, paymentStatus: true },
  });
  if (!o) throw new Error("주문을 찾을 수 없음");
  if (o.paymentStatus !== "COMPLETED") throw new Error("결제가 끝나지 않은 주문");
  if (o.cancelStatus && ["REQUESTED", "DEPOSIT_CONFIRMED", "APPROVED", "COMPLETED"].includes(o.cancelStatus)) throw new Error("결제취소 진행 중");
  if (String(o.deliveryStatus ?? "").startsWith("CANCEL")) throw new Error("취소된 주문");
  const prevTracking = String(o.deliveryTracking ?? "").trim();
  if (prevTracking === tracking && courierLabel(o.deliveryCourier) === label) return { action: "same" };

  const nextStatus = ORDER_AUTO_FROM.includes(o.deliveryStatus as any) ? "DELIVERING" : o.deliveryStatus;
  // 택배사는 주문 관리 화면과 같이 '코드'로 저장한다(2026-12-03 — 이름으로 저장하면 배송조회 버튼이 안 나왔다). 기타 택배사는 적은 이름
  const storedCourier = c.code === COURIER_OTHER ? String(c.name ?? "").trim().slice(0, 50) || "기타" : c.code;
  await prisma.order.update({
    where: { id: o.id },
    data: {
      deliveryStatus: nextStatus,
      deliveryCourier: storedCourier,
      deliveryTracking: tracking,
      deliveryUpdatedAt: new Date(),
      deliveryUpdatedBy: v.email || v.userId,
    } as any,
  });

  // 배송 시작 알림톡 — api/orders/[id]/delivery 와 같은 규칙
  const hadTracking = prevTracking !== "";
  const wasShipping = o.deliveryStatus === "DELIVERING" && hadTracking;
  if (nextStatus === "DELIVERING" && !wasShipping) {
    await notifyOrderDelivery(o.id, "DELIVERING");
    try {
      const claimed = await prisma.order.updateMany({ where: { id: o.id, shippedAt: null }, data: { shippedAt: new Date() } });
      if (claimed.count === 1 && !hadTracking) {
        const seller = await prisma.sellerProfile.findUnique({ where: { id: o.sellerId }, select: { shippingAlimtalkEnabled: true } });
        if (seller?.shippingAlimtalkEnabled === true) await notifyShippingStartToBuyer(o.id);
      }
    } catch (e) {
      console.error("[shipping] order alimtalk", (e as Error)?.message || e);
    }
  }
  return { action: hadTracking ? "updated" : "shipped" };
}

async function applyShop(_v: ShipViewer, row: ShipRow, c: CourierPick, tracking: string): Promise<ApplyResult> {
  const s = await prisma.socialOrder.findUnique({
    where: { id: row.sourceId },
    select: {
      id: true, sellerId: true, buyerUserId: true, orderType: true, paymentStatus: true, status: true,
      cancelStatus: true, shippingStatus: true, deliveryCourier: true, deliveryTracking: true, shippedAt: true,
    },
  });
  if (!s) throw new Error("주문서를 찾을 수 없음");
  if (s.cancelStatus === "COMPLETED") throw new Error("취소된 주문서");
  if (["REQUESTED", "APPROVED"].includes(s.cancelStatus ?? "")) throw new Error("취소 요청 처리 중");
  const isCard = normalizeOrderType(s.orderType) === "CARD";
  if (isCard && s.paymentStatus !== "PAID" && s.status !== "CONFIRMED") throw new Error("카드 결제 전 주문서");
  const code = c.code === COURIER_OTHER ? String(c.name ?? "").trim().slice(0, 50) || "기타" : c.code;
  const prevTracking = String(s.deliveryTracking ?? "").trim();
  if (prevTracking === tracking && String(s.deliveryCourier ?? "") === code) return { action: "same" };

  const data: Record<string, unknown> = { deliveryCourier: code, deliveryTracking: tracking };
  let firstTracking = false;
  if (!s.deliveryTracking && !s.shippedAt) {
    firstTracking = true;
    const current = String(s.shippingStatus ?? "").trim();
    if (SHOP_AUTO_FROM.includes(current)) data.shippingStatus = "SHIPPING";
  }
  await prisma.socialOrder.update({ where: { id: s.id }, data });
  let claimed = false;
  if (firstTracking) {
    const r = await prisma.socialOrder.updateMany({ where: { id: s.id, shippedAt: null }, data: { shippedAt: new Date() } });
    claimed = r.count === 1;
  }
  try {
    const shop = await prisma.sellerProfile.findUnique({ where: { id: s.sellerId }, select: { shopName: true, shippingAlimtalkEnabled: true } });
    if (data.shippingStatus !== undefined && data.shippingStatus !== s.shippingStatus) {
      await sendBuyerOrderNotice(prisma, {
        kind: BUYER_NOTICE.SHIPPING_CHANGED,
        orderId: s.id,
        buyerUserId: s.buyerUserId,
        shopName: shop?.shopName,
        isCard,
        stageLabel: shippingStatusLabel(String(data.shippingStatus), isCard),
      });
    }
    if (claimed && shop?.shippingAlimtalkEnabled === true) await notifyShopOrderShippingStartToBuyer(s.id);
  } catch (e) {
    console.error("[shipping] shop notice", (e as Error)?.message || e);
  }
  return { action: prevTracking ? "updated" : "shipped" };
}

async function applyMall(_v: ShipViewer, row: ShipRow, c: CourierPick, tracking: string): Promise<ApplyResult> {
  const label = courierDisplay(c);
  const m = await prisma.mallOrder.findUnique({ where: { id: row.sourceId }, select: { id: true, status: true, courier: true, trackingNo: true } });
  if (!m) throw new Error("주문을 찾을 수 없음");
  if (m.status === "SHIPPING") {
    if (String(m.trackingNo ?? "") === tracking && String(m.courier ?? "") === label) return { action: "same" };
    // 송장만 고친다(구매자 알림은 다시 보내지 않음) — 몰 송장 일괄 등록과 같음
    await prisma.mallOrder.update({ where: { id: m.id }, data: { trackingNo: tracking, courier: label } });
    return { action: "updated" };
  }
  if (m.status === "PAID") {
    await advanceOrder(prisma, m.id, "PREPARING");
    await advanceOrder(prisma, m.id, "SHIPPING", { courier: label, trackingNo: tracking });
    return { action: "shipped" };
  }
  if (m.status === "PREPARING") {
    await advanceOrder(prisma, m.id, "SHIPPING", { courier: label, trackingNo: tracking });
    return { action: "shipped" };
  }
  throw new Error("배송이 끝났거나 취소된 주문");
}

async function applyPackage(v: ShipViewer, row: ShipRow, c: CourierPick, tracking: string): Promise<ApplyResult> {
  const code = c.code === COURIER_OTHER ? String(c.name ?? "").trim().slice(0, 50) || "기타" : c.code;
  const p = await prisma.packagePurchaseOrder.findUnique({ where: { id: row.sourceId }, select: { id: true, status: true } });
  if (!p) throw new Error("발주서를 찾을 수 없음");
  const db = prisma as any;
  const prev = await db.shippingPackageTracking.findUnique({ where: { purchaseOrderId: p.id } });
  if (prev && prev.trackingNo === tracking && prev.courier === code) return { action: "same" };
  await db.shippingPackageTracking.upsert({
    where: { purchaseOrderId: p.id },
    create: { purchaseOrderId: p.id, courier: code, trackingNo: tracking, updatedBy: v.email || v.userId },
    update: { courier: code, trackingNo: tracking, updatedBy: v.email || v.userId },
  });
  if (p.status === "PENDING" || p.status === "CONFIRMED") {
    await prisma.packagePurchaseOrder.updateMany({ where: { id: p.id, status: p.status }, data: { status: "SHIPPED" } });
  }
  return { action: prev ? "updated" : "shipped" };
}

export async function applyTracking(v: ShipViewer, row: ShipRow, c: CourierPick, tracking: string): Promise<ApplyResult> {
  if (!row.canApply) throw new Error(row.blockReason || "처리할 수 없는 주문");
  if (row.source === "ORDER") return applyOrder(v, row, c, tracking);
  if (row.source === "SHOP") return applyShop(v, row, c, tracking);
  if (row.source === "MALL") return applyMall(v, row, c, tracking);
  return applyPackage(v, row, c, tracking);
}
