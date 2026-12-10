/**
 * 송장관리 — 서버 전용. "이 계정이 출고(송장 처리)할 주문" 을 모아 같은 모양(ShipRow)으로 만든다.
 *
 * 출고 주체 규칙 (2026-12-02 대표 결정)
 *  · 셀러가 직접 등록한 상품(일반상품·셀러 등록 상품)과 셀러샵 주문서 → 셀러
 *  · 브랜드사 상품 → 브랜드사 (K 라이브 박스는 브랜드사 계정이 없음)
 *  · 파트너(중간관리자) 상품 → 파트너
 *  · 그 밖(본사·본사가 등록·공급한 상품, 폐쇄몰 주문) → 최고관리자
 *  · 최고관리자는 모든 주문을 보고 처리할 수 있다
 *
 * 상품 주문(Order)의 출고처는 주문 항목의 정산 스냅샷(recipientRole/recipientId)을 먼저 보고,
 * 스냅샷이 없는 옛 주문만 지금 상품 정보로 판정한다(lib/settlement.ts 와 같은 규칙).
 *
 * 기존 표는 읽기만 한다. 쓰기는 lib/shipping/apply.ts 에서만.
 */
import { prisma } from "@/lib/prisma";
import { BRAND_ACCOUNTS_ENABLED } from "@/lib/accountLabels";
import { PARTNER_SHIP_ENABLED, partnerShipStartAt, partnerShipperOf } from "@/lib/partnerShip";
import { courierLabel } from "@/lib/courier";
import { parseQuickProductItems } from "@/lib/quickProduct";
import { normalizeOrderType } from "@/lib/shopOrderForm";

export type ShipSource = "ORDER" | "SHOP" | "MALL" | "PACKAGE";
export type ShipperKind = "ADMIN" | "SELLER" | "BRAND" | "MIDDLE";

export interface ShipViewer {
  userId: string;
  email: string;
  kind: ShipperKind;
  role: string;
  sellerId?: string;
  brandId?: string;
  middleId?: string;
}

export interface ShipItem {
  name: string;
  option: string | null;
  qty: number;
}

export interface ShipRow {
  ref: string;
  source: ShipSource;
  sourceId: string;
  orderNo: string;
  orderedAt: string | null;
  receiverName: string;
  receiverPhone: string;
  receiverZip: string;
  receiverAddress: string;
  memo: string;
  items: ShipItem[];
  amount: number;
  sellerName: string;
  courier: string | null; // 화면 표시용 이름
  tracking: string | null;
  statusLabel: string;
  shipper: ShipperKind | "MIXED";
  shipperName: string;
  mixed: boolean;
  canApply: boolean;
  blockReason: string | null;
  exportedAt: string | null;
}

/** 본사 이름 — K 라이브 박스는 본사가 상품을 공급한다 */
export const HQ_LABEL = BRAND_ACCOUNTS_ENABLED ? "본사" : "본사(본사)";

export class ShipError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** 로그인 계정 → 송장관리 권한. 쓸 수 없는 계정이면 ShipError */
export async function resolveViewer(user: { id?: string | null; email?: string | null; role?: string | null } | undefined | null): Promise<ShipViewer> {
  const userId = String(user?.id ?? "");
  const role = String(user?.role ?? "");
  if (!userId) throw new ShipError("로그인이 필요합니다.", 401);
  const email = String(user?.email ?? "");
  if (role === "SUPER_ADMIN") return { userId, email, role, kind: "ADMIN" };
  if (role === "SELLER") {
    const s = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true } });
    if (!s) throw new ShipError("셀러 정보를 찾을 수 없습니다.", 403);
    return { userId, email, role, kind: "SELLER", sellerId: s.id };
  }
  if (role === "BRAND_ADMIN" && BRAND_ACCOUNTS_ENABLED) {
    const b = await prisma.brandProfile.findUnique({ where: { userId }, select: { id: true } });
    if (!b) throw new ShipError("브랜드 정보를 찾을 수 없습니다.", 403);
    return { userId, email, role, kind: "BRAND", brandId: b.id };
  }
  if (role === "MIDDLE_ADMIN") {
    const m = await prisma.middleAdminProfile.findUnique({ where: { userId }, select: { id: true } });
    if (!m) throw new ShipError("파트너 정보를 찾을 수 없습니다.", 403);
    return { userId, email, role, kind: "MIDDLE", middleId: m.id };
  }
  throw new ShipError("송장관리를 쓸 수 없는 계정입니다.", 403);
}

// ───────── 공통 도우미 ─────────

const ZIP_RE = /^\s*[([]?\s*(\d{5})\s*[)\]]?\s*/;

/** "(12345) 서울시 ..." 처럼 주소 앞에 붙은 우편번호를 떼어 낸다 */
export function splitZip(address?: string | null): { zip: string; address: string } {
  const a = String(address ?? "").replace(/\s+/g, " ").trim();
  const m = a.match(ZIP_RE);
  if (m && /^[([]/.test(a)) return { zip: m[1], address: a.slice(m[0].length).trim() };
  const tail = a.match(/\s[([](\d{5})[)\]]\s*$/);
  if (tail) return { zip: tail[1], address: a.slice(0, tail.index).trim() };
  return { zip: "", address: a };
}

const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : null);
const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export function refOf(source: ShipSource, key: string): string {
  const p = source === "ORDER" ? "O" : source === "SHOP" ? "S" : source === "MALL" ? "M" : "P";
  return `${p}-${key}`;
}

/** "O-SB20261202-ABC123" → { source, key }. 모르는 형식이면 null */
export function parseRef(ref: unknown): { source: ShipSource; key: string } | null {
  const v = String(ref ?? "").normalize("NFKC").trim();
  const m = v.match(/^([OSMP])-(.{1,70})$/i);
  if (!m) return null;
  const p = m[1].toUpperCase();
  const source: ShipSource = p === "O" ? "ORDER" : p === "S" ? "SHOP" : p === "M" ? "MALL" : "PACKAGE";
  return { source, key: m[2].trim() };
}

export interface CollectOptions {
  from?: Date | null;
  to?: Date | null;
  /** 특정 주문만 (송장 엑셀·송장 올리기 때). 키는 ref 의 뒷부분 */
  keys?: Partial<Record<ShipSource, string[]>>;
  sources?: ShipSource[];
  includeExportMarks?: boolean;
}

const SHIP_BATCH = 500;

async function collectPages<T extends { id: string }>(
  read: (after: string | undefined) => Promise<T[]>,
  toRows: (batch: T[]) => Promise<ShipRow[]>,
): Promise<ShipRow[]> {
  const rows: ShipRow[] = [];
  let after: string | undefined;
  for (;;) {
    const batch = await read(after);
    if (!batch.length) break;
    rows.push(...await toRows(batch));
    if (batch.length < SHIP_BATCH) break;
    after = batch[batch.length - 1].id;
  }
  return rows;
}

const ORDER_CANCEL_BLOCK = ["REQUESTED", "DEPOSIT_CONFIRMED", "APPROVED", "COMPLETED"];
const ORDER_DELIVERY_LABEL: Record<string, string> = {
  PAYMENT_COMPLETED: "결제 완료",
  PREPARING: "상품 준비 중",
  SHIPPED: "배송 준비",
  DELIVERING: "배송 중",
  DELIVERED: "배송 완료",
  CANCELLED: "취소",
  CANCEL_REQUESTED: "결제취소 요청중",
  CANCEL_COMPLETED: "결제취소 완료",
};
const MALL_LABEL: Record<string, string> = {
  PAID: "결제 완료",
  PREPARING: "상품 준비 중",
  SHIPPING: "배송 중",
  DELIVERED: "배송 완료",
  CONFIRMED: "구매 확정",
};
const SHOP_LABEL: Record<string, string> = {
  AWAITING_PAYMENT: "결제 대기",
  PAID: "결제 완료",
  PENDING: "배송 대기",
  PREPARING: "배송 준비중",
  SHIPPING: "배송중",
  DELIVERED: "배송 완료",
};
const PKG_LABEL: Record<string, string> = { PENDING: "발주 접수", CONFIRMED: "발주 확인", SHIPPED: "배송 중", COMPLETED: "배송 완료" };

type Owner = { kind: ShipperKind; id: string | null };

function sameOwner(a: Owner, b: Owner) {
  return a.kind === b.kind && (a.kind === "ADMIN" || a.id === b.id);
}

function viewerOwner(v: ShipViewer): Owner {
  if (v.kind === "SELLER") return { kind: "SELLER", id: v.sellerId ?? null };
  if (v.kind === "BRAND") return { kind: "BRAND", id: v.brandId ?? null };
  if (v.kind === "MIDDLE") return { kind: "MIDDLE", id: v.middleId ?? null };
  return { kind: "ADMIN", id: null };
}

const KIND_LABEL: Record<ShipperKind, string> = { ADMIN: HQ_LABEL, SELLER: "셀러", BRAND: "브랜드사", MIDDLE: "파트너" };

/** 본사 → 파트너 벌크 단계(줄이 없으면 본사 발주 대기). 표가 없으면 빈 값 */
async function bulkStagesOf(orderItemIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const db = prisma as any;
  if (!db.sellerdaBulkShip || !orderItemIds.length) return out;
  try {
    for (let i = 0; i < orderItemIds.length; i += 1000) {
      const rows = await db.sellerdaBulkShip.findMany({ where: { orderItemId: { in: orderItemIds.slice(i, i + 1000) } }, select: { orderItemId: true, stage: true } });
      for (const r of rows) out.set(r.orderItemId, r.stage);
    }
  } catch {
    /* 표 없음 */
  }
  return out;
}

// ───────── 상품 주문 (Order) ─────────

async function collectOrders(v: ShipViewer, o: CollectOptions): Promise<ShipRow[]> {
  const keys = o.keys?.ORDER;
  if (keys && keys.length === 0) return [];
  const where: Record<string, unknown> = {
    paymentStatus: "COMPLETED",
    status: { notIn: ["PENDING", "CANCELLED", "REFUNDED", "REFUND_REQUESTED"] },
  };
  if (keys) where.orderNumber = { in: keys.slice(0, 3000) };
  else if (o.from || o.to) {
    const paidAt: Record<string, Date> = {};
    if (o.from) paidAt.gte = o.from;
    if (o.to) paidAt.lt = o.to;
    where.paidAt = paidAt;
  }

  // 레거시(스냅샷 없는) 주문 항목을 위해 내 상품 id 를 미리 구한다
  let legacyProductIds: string[] = [];
  if (v.kind === "BRAND") {
    legacyProductIds = (await prisma.product.findMany({ where: { brandId: v.brandId }, select: { id: true } })).map((p) => p.id);
  } else if (v.kind === "MIDDLE") {
    legacyProductIds = (await prisma.product.findMany({ where: { middleAdminId: v.middleId, sellerId: null }, select: { id: true } })).map((p) => p.id);
  } else if (v.kind === "SELLER") {
    legacyProductIds = (await prisma.product.findMany({ where: { sellerId: v.sellerId }, select: { id: true } })).map((p) => p.id);
  }

  // 2026-12-04 K 라이브 박스: 파트너 소속 셀러가 판 본사 상품은 파트너가 출고(시작 시각 이후 결제분) — lib/partnerShip.ts
  const shipStart = PARTNER_SHIP_ENABLED ? await partnerShipStartAt() : null;

  if (v.kind !== "ADMIN") {
    const role = v.kind === "SELLER" ? "SELLER" : v.kind === "BRAND" ? "BRAND" : "MIDDLE_ADMIN";
    const rid = v.kind === "SELLER" ? v.sellerId : v.kind === "BRAND" ? v.brandId : v.middleId;
    const or: Record<string, unknown>[] = [{ items: { some: { recipientRole: role, recipientId: rid } } }];
    if (legacyProductIds.length) or.push({ items: { some: { recipientRole: null, itemType: "PRODUCT", productId: { in: legacyProductIds } } } });
    if (v.kind === "SELLER") or.push({ sellerId: v.sellerId, items: { some: { recipientRole: null, itemType: "DIRECT" } } });
    if (v.kind === "MIDDLE" && shipStart) or.push({ seller: { middleAdminId: v.middleId }, paidAt: { gte: shipStart } });
    where.OR = or;
  }

  return collectPages((after) => prisma.order.findMany({
    where: (after ? { AND: [where, { id: { gt: after } }] } : where) as any,
    orderBy: { id: "asc" },
    take: SHIP_BATCH,
    select: {
      id: true,
      orderNumber: true,
      sellerId: true,
      status: true,
      paidAt: true,
      createdAt: true,
      finalAmount: true,
      shippingName: true,
      shippingPhone: true,
      shippingAddress: true,
      shippingMemo: true,
      deliveryStatus: true,
      deliveryCourier: true,
      deliveryTracking: true,
      cancelStatus: true,
      seller: { select: { shopName: true, middleAdminId: true } },
      items: {
        select: { id: true, itemType: true, productId: true, productName: true, variantName: true, quantity: true, recipientRole: true, recipientId: true },
      },
    },
  }), async (orders) => {
    // 스냅샷 없는 PRODUCT 항목은 지금 상품 정보로 출고처 판정
    const legacyIds = new Set<string>();
    for (const ord of orders as any[]) for (const it of ord.items) if (!it.recipientRole && it.itemType !== "DIRECT") legacyIds.add(it.productId);
    const legacy = legacyIds.size
      ? await prisma.product.findMany({ where: { id: { in: [...legacyIds] } }, select: { id: true, sellerId: true, middleAdminId: true, brandId: true } })
      : [];
    const legacyMap = new Map(legacy.map((p) => [p.id, p]));

    // 출고처 이름(최고관리자 화면 표시용)
    const brandIds = new Set<string>();
    const middleIds = new Set<string>();
    const sellerIds = new Set<string>();

    // 본사 상품 → 파트너 출고로 바뀐 항목(벌크 단계 확인용)
    const rerouted = new Map<string, string>(); // orderItemId → middleAdminId
    const ownerOf = (ord: any, it: any): Owner => {
      const base = baseOwnerOf(ord, it);
      if (shipStart && (base.kind === "ADMIN" || (base.kind === "BRAND" && !BRAND_ACCOUNTS_ENABLED))) {
        const pid = partnerShipperOf({ paidAt: ord.paidAt, createdAt: ord.createdAt, sellerMiddleAdminId: ord.seller?.middleAdminId ?? null }, shipStart);
        if (pid) {
          rerouted.set(it.id, pid);
          return { kind: "MIDDLE", id: pid };
        }
      }
      return base;
    };
    const baseOwnerOf = (ord: any, it: any): Owner => {
      const r = it.recipientRole as string | null;
      if (r === "SELLER") return { kind: "SELLER", id: it.recipientId };
      if (r === "BRAND") return { kind: "BRAND", id: it.recipientId };
      if (r === "MIDDLE_ADMIN") return { kind: "MIDDLE", id: it.recipientId };
      if (it.itemType === "DIRECT") return { kind: "SELLER", id: ord.sellerId };
      const p = legacyMap.get(it.productId);
      if (p?.sellerId) return { kind: "SELLER", id: p.sellerId };
      if (p?.middleAdminId) return { kind: "MIDDLE", id: p.middleAdminId };
      if (p?.brandId) return { kind: "BRAND", id: p.brandId };
      return { kind: "ADMIN", id: null };
    };

    const me = viewerOwner(v);
    const rows: ShipRow[] = [];
    const pending: { row: ShipRow; owner: Owner | null }[] = [];
    // 먼저 출고처를 모두 정해 둔다(파트너로 바뀐 본사 상품의 벌크 단계를 한 번에 읽기 위해)
    const ownersByOrder = new Map<string, Owner[]>();
    for (const ord of orders as any[]) ownersByOrder.set(ord.id, ord.items.map((it: any) => ownerOf(ord, it)));
    const bulkStage = rerouted.size ? await bulkStagesOf([...rerouted.keys()]) : new Map<string, string>();
    for (const ord of orders as any[]) {
      const owners = ownersByOrder.get(ord.id) ?? [];
      const visibleIdx = owners.map((ow: Owner, i: number) => (v.kind === "ADMIN" || sameOwner(ow, me) ? i : -1)).filter((i: number) => i >= 0);
      if (!visibleIdx.length) continue;
      const distinct: Owner[] = [];
      for (const ow of owners) if (!distinct.some((d) => sameOwner(d, ow))) distinct.push(ow);
      const mixed = distinct.length > 1;
      const single = distinct.length === 1 ? distinct[0] : null;
      if (single?.kind === "BRAND" && single.id) brandIds.add(single.id);
      if (single?.kind === "MIDDLE" && single.id) middleIds.add(single.id);
      if (single?.kind === "SELLER" && single.id) sellerIds.add(single.id);

      let blockReason: string | null = null;
      if (ord.cancelStatus && ORDER_CANCEL_BLOCK.includes(ord.cancelStatus)) blockReason = "결제취소 진행 중";
      else if (String(ord.deliveryStatus ?? "").startsWith("CANCEL")) blockReason = "취소된 주문";
      else if (mixed && v.kind !== "ADMIN") blockReason = "다른 출고처 상품이 함께 있어 최고관리자가 처리해요";
      else if (v.kind === "MIDDLE" && ord.items.some((it: any) => rerouted.has(it.id) && bulkStage.get(it.id) !== "RECEIVED"))
        blockReason = "본사 상품 입고 전이에요 — 본사 발주 화면에서 '입고 완료' 후 송장을 등록해 주세요";

      const { zip, address } = splitZip(ord.shippingAddress);
      const row: ShipRow = {
        ref: refOf("ORDER", ord.orderNumber),
        source: "ORDER",
        sourceId: ord.id,
        orderNo: ord.orderNumber,
        orderedAt: iso(ord.paidAt ?? ord.createdAt),
        receiverName: String(ord.shippingName ?? ""),
        receiverPhone: String(ord.shippingPhone ?? ""),
        receiverZip: zip,
        receiverAddress: address,
        memo: String(ord.shippingMemo ?? ""),
        items: visibleIdx.map((i: number) => ({
          name: String(ord.items[i].productName ?? ""),
          option: ord.items[i].variantName ? String(ord.items[i].variantName) : null,
          qty: Number(ord.items[i].quantity ?? 0),
        })),
        amount: num(ord.finalAmount),
        sellerName: String(ord.seller?.shopName ?? ""),
        courier: ord.deliveryCourier ? courierLabel(ord.deliveryCourier) : null,
        tracking: ord.deliveryTracking ?? null,
        statusLabel: ORDER_DELIVERY_LABEL[String(ord.deliveryStatus ?? "")] ?? "결제 완료",
        shipper: single ? single.kind : "MIXED",
        shipperName: single ? KIND_LABEL[single.kind] : "여러 출고처",
        mixed,
        canApply: !blockReason,
        blockReason,
        exportedAt: null,
      };
      rows.push(row);
      pending.push({ row, owner: single });
    }

    // 최고관리자 화면: 출고처 이름 채우기
    if (v.kind === "ADMIN" && pending.length) {
      const [brands, middles, sellers] = await Promise.all([
        brandIds.size ? prisma.brandProfile.findMany({ where: { id: { in: [...brandIds] } }, select: { id: true, brandName: true } }) : [],
        middleIds.size ? prisma.middleAdminProfile.findMany({ where: { id: { in: [...middleIds] } }, select: { id: true, name: true } }) : [],
        sellerIds.size ? prisma.sellerProfile.findMany({ where: { id: { in: [...sellerIds] } }, select: { id: true, shopName: true } }) : [],
      ]);
      const bn = new Map(brands.map((b: any) => [b.id, b.brandName]));
      const mn = new Map(middles.map((m: any) => [m.id, m.name]));
      const sn = new Map(sellers.map((s: any) => [s.id, s.shopName]));
      for (const p of pending) {
        if (!p.owner || !p.owner.id) continue;
        const nm = p.owner.kind === "BRAND" ? bn.get(p.owner.id) : p.owner.kind === "MIDDLE" ? mn.get(p.owner.id) : sn.get(p.owner.id);
        if (nm) p.row.shipperName = `${KIND_LABEL[p.owner.kind]} · ${nm}`;
      }
    }
    return rows;
  });
}

// ───────── 셀러샵 주문서 (SocialOrder) ─────────

async function collectShop(v: ShipViewer, o: CollectOptions): Promise<ShipRow[]> {
  if (v.kind !== "ADMIN" && v.kind !== "SELLER") return [];
  const keys = o.keys?.SHOP;
  if (keys && keys.length === 0) return [];
  const where: Record<string, unknown> = { isWaiting: false };
  if (v.kind === "SELLER") where.sellerId = v.sellerId;
  if (keys) where.id = { in: keys.slice(0, 3000) };
  else if (o.from || o.to) {
    const createdAt: Record<string, Date> = {};
    if (o.from) createdAt.gte = o.from;
    if (o.to) createdAt.lt = o.to;
    where.createdAt = createdAt;
  }
  return collectPages((after) => prisma.socialOrder.findMany({
    where: (after ? { AND: [where, { id: { gt: after } }] } : where) as any,
    orderBy: { id: "asc" },
    take: SHIP_BATCH,
    select: {
      id: true,
      sellerId: true,
      name: true,
      phone: true,
      address: true,
      title: true,
      orderType: true,
      amount: true,
      paymentStatus: true,
      status: true,
      shippingStatus: true,
      deliveryCourier: true,
      deliveryTracking: true,
      cancelStatus: true,
      quickProductItems: true,
      productNameText: true,
      quantity: true,
      createdAt: true,
      paidAt: true,
    },
  }), async (list) => {
    const sellerIds = [...new Set(list.map((s) => s.sellerId))];
    const sellers = sellerIds.length
      ? await prisma.sellerProfile.findMany({ where: { id: { in: sellerIds } }, select: { id: true, shopName: true } })
      : [];
    const sn = new Map(sellers.map((s) => [s.id, s.shopName]));
    const rows: ShipRow[] = [];
    for (const s of list) {
      if (s.cancelStatus === "COMPLETED") continue;
      const isCard = normalizeOrderType(s.orderType) === "CARD";
      const paid = s.paymentStatus === "PAID" || s.status === "CONFIRMED";
      if (isCard && !paid) continue; // 카드 주문서는 결제가 끝나야 보낸다
      const quick = parseQuickProductItems(s.quickProductItems);
      const items: ShipItem[] = quick.length
        ? quick.map((q: any) => ({
            name: String(q.name),
            option: Array.isArray(q.selectedOptions) && q.selectedOptions.length
              ? q.selectedOptions.map((x: any) => (x.name ? `${x.name}: ${x.label}` : x.label)).join(" / ")
              : q.selectedOption
                ? String(q.selectedOption?.label ?? q.selectedOption)
                : null,
            qty: Number(q.quantity) > 0 ? Number(q.quantity) : 1,
          }))
        : [{ name: String(s.productNameText || s.title || "주문서 상품"), option: null, qty: Number(s.quantity) > 0 ? Number(s.quantity) : 1 }];
      const blockReason = ["REQUESTED", "APPROVED"].includes(s.cancelStatus ?? "") ? "취소 요청 처리 중" : null;
      const { zip, address } = splitZip(s.address);
      const stage = String(s.shippingStatus ?? "");
      rows.push({
        ref: refOf("SHOP", s.id),
        source: "SHOP",
        sourceId: s.id,
        orderNo: String(s.title || s.id.slice(-8)),
        orderedAt: iso(s.paidAt ?? s.createdAt),
        receiverName: String(s.name ?? ""),
        receiverPhone: String(s.phone ?? ""),
        receiverZip: zip,
        receiverAddress: address,
        memo: "",
        items,
        amount: num(s.amount),
        sellerName: String(sn.get(s.sellerId) ?? ""),
        courier: s.deliveryCourier ? courierLabel(s.deliveryCourier) : null,
        tracking: s.deliveryTracking ?? null,
        statusLabel: SHOP_LABEL[stage] ?? (paid ? "결제 완료" : "배송 대기"),
        shipper: "SELLER",
        shipperName: v.kind === "ADMIN" ? `셀러 · ${sn.get(s.sellerId) ?? ""}` : "셀러",
        mixed: false,
        canApply: !blockReason,
        blockReason,
        exportedAt: null,
      });
    }
    return rows;
  });
}

// ───────── 폐쇄몰 주문 (MallOrder) ─────────

const MALL_SHIP_STATUSES = ["PAID", "PREPARING", "SHIPPING", "DELIVERED"];

async function collectMall(v: ShipViewer, o: CollectOptions): Promise<ShipRow[]> {
  if (v.kind !== "ADMIN" && v.kind !== "BRAND") return [];
  const keys = o.keys?.MALL;
  if (keys && keys.length === 0) return [];
  let brandProductIds: Set<string> | null = null;
  if (v.kind === "BRAND") {
    const links = await (prisma as any).mallProductBrand.findMany({ where: { brandUserId: v.userId }, select: { productId: true } });
    brandProductIds = new Set(links.map((l: any) => l.productId));
    if (!brandProductIds.size) return [];
  }
  const where: Record<string, unknown> = { status: { in: MALL_SHIP_STATUSES } };
  if (brandProductIds) where.items = { some: { productId: { in: [...brandProductIds] } } };
  if (keys) where.orderNumber = { in: keys.slice(0, 3000) };
  else if (o.from || o.to) {
    const paidAt: Record<string, Date> = {};
    if (o.from) paidAt.gte = o.from;
    if (o.to) paidAt.lt = o.to;
    where.paidAt = paidAt;
  }
  return collectPages((after) => prisma.mallOrder.findMany({
    where: (after ? { AND: [where, { id: { gt: after } }] } : where) as any,
    orderBy: { id: "asc" },
    take: SHIP_BATCH,
    select: {
      id: true,
      orderNumber: true,
      status: true,
      paidAt: true,
      createdAt: true,
      finalAmount: true,
      receiverName: true,
      receiverPhone: true,
      zipCode: true,
      address1: true,
      address2: true,
      memo: true,
      courier: true,
      trackingNo: true,
      items: { select: { productId: true, productName: true, optionLabel: true, quantity: true } },
    },
  }), async (list) => {
    const rows: ShipRow[] = [];
    for (const m of list) {
      const mine = brandProductIds ? m.items.filter((it) => brandProductIds!.has(it.productId)) : m.items;
      const mixed = brandProductIds ? mine.length !== m.items.length : false;
      let blockReason: string | null = null;
      if (!["PAID", "PREPARING", "SHIPPING"].includes(m.status)) blockReason = "배송이 끝난 주문";
      else if (mixed) blockReason = "다른 상품이 함께 담긴 주문이라 최고관리자가 처리해요";
      rows.push({
        ref: refOf("MALL", m.orderNumber),
        source: "MALL",
        sourceId: m.id,
        orderNo: m.orderNumber,
        orderedAt: iso(m.paidAt ?? m.createdAt),
        receiverName: String(m.receiverName ?? ""),
        receiverPhone: String(m.receiverPhone ?? ""),
        receiverZip: String(m.zipCode ?? ""),
        receiverAddress: [m.address1, m.address2].filter(Boolean).join(" ").trim(),
        memo: String(m.memo ?? "").split("\n[취소사유]")[0].trim(),
        items: mine.map((it) => ({ name: it.productName, option: it.optionLabel ?? null, qty: it.quantity })),
        amount: num(m.finalAmount),
        sellerName: "",
        courier: m.courier ? courierLabel(m.courier) : null,
        tracking: m.trackingNo ?? null,
        statusLabel: MALL_LABEL[m.status] ?? m.status,
        shipper: v.kind === "BRAND" ? "BRAND" : "ADMIN",
        shipperName: v.kind === "BRAND" ? "브랜드사" : HQ_LABEL,
        mixed,
        canApply: !blockReason,
        blockReason,
        exportedAt: null,
      });
    }
    return rows;
  });
}

// ───────── 패키지 발주서 (PackagePurchaseOrder) ─────────

async function collectPackage(v: ShipViewer, o: CollectOptions): Promise<ShipRow[]> {
  const keys = o.keys?.PACKAGE;
  if (keys && keys.length === 0) return [];
  const where: Record<string, unknown> = { packageOrderItem: { status: "PAID" } };
  if (v.kind !== "ADMIN") where.recipientId = v.userId;
  if (keys) where.id = { in: keys.slice(0, 3000) };
  else if (o.from || o.to) {
    const createdAt: Record<string, Date> = {};
    if (o.from) createdAt.gte = o.from;
    if (o.to) createdAt.lt = o.to;
    where.createdAt = createdAt;
  }
  return collectPages((after) => prisma.packagePurchaseOrder.findMany({
    where: (after ? { AND: [where, { id: { gt: after } }] } : where) as any,
    orderBy: { id: "asc" },
    take: SHIP_BATCH,
    include: {
      packageOrderItem: { include: { package: { select: { name: true } } } },
      recipient: { select: { name: true, email: true } },
    },
  }), async (list) => {
    if (!list.length) return [];
    const tracks = await prisma.shippingPackageTracking
      .findMany({ where: { purchaseOrderId: { in: list.map((p) => p.id) } } });
    const tm = new Map<string, any>(tracks.map((t: any) => [t.purchaseOrderId, t]));
    return list.map((p) => {
      const poi = p.packageOrderItem;
      const t = tm.get(p.id);
      const { zip, address } = splitZip(poi.buyerAddress);
      return {
        ref: refOf("PACKAGE", p.id),
        source: "PACKAGE" as const,
        sourceId: p.id,
        orderNo: `발주 ${p.id.slice(-8).toUpperCase()}`,
        orderedAt: iso(poi.paidAt ?? p.createdAt),
        receiverName: String(poi.buyerName ?? ""),
        receiverPhone: String(poi.buyerPhone ?? ""),
        receiverZip: zip,
        receiverAddress: address,
        memo: String(poi.buyerMemo ?? ""),
        items: [{ name: String(p.productName || poi.package?.name || "패키지 상품"), option: p.productName ? String(poi.package?.name ?? "") || null : null, qty: poi.quantity }],
        amount: num(p.amount),
        sellerName: "",
        courier: t?.courier ? courierLabel(t.courier) : null,
        tracking: t?.trackingNo ?? null,
        statusLabel: PKG_LABEL[p.status] ?? p.status,
        shipper: v.kind === "ADMIN" ? ("ADMIN" as const) : v.kind,
        shipperName: v.kind === "ADMIN" ? `발주 받는 곳 · ${p.recipient?.name || p.recipient?.email || ""}` : KIND_LABEL[v.kind],
        mixed: false,
        canApply: true,
        blockReason: null,
        exportedAt: null,
      };
    });
  });
}

// ───────── 모으기 ─────────

export async function collectShipRows(v: ShipViewer, o: CollectOptions = {}): Promise<ShipRow[]> {
  const want = new Set<ShipSource>(o.sources?.length ? o.sources : ["ORDER", "SHOP", "MALL", "PACKAGE"]);
  if (o.keys) for (const s of ["ORDER", "SHOP", "MALL", "PACKAGE"] as ShipSource[]) if (!o.keys[s]) want.delete(s);
  const parts = await Promise.all([
    want.has("ORDER") ? collectOrders(v, o) : [],
    want.has("SHOP") ? collectShop(v, o) : [],
    want.has("MALL") ? collectMall(v, o) : [],
    want.has("PACKAGE") ? collectPackage(v, o) : [],
  ]);
  const rows = parts.flat();
  // 엑셀 받음 표시
  if (o.includeExportMarks !== false) {
    for (let start = 0; start < rows.length; start += SHIP_BATCH) {
      const batch = rows.slice(start, start + SHIP_BATCH);
      const marks = await prisma.shippingExportMark.findMany({
        where: { ownerUserId: v.userId, sourceRef: { in: batch.map((r) => r.ref) } },
        select: { sourceRef: true, exportedAt: true },
      });
      const dates = new Map(marks.map((m) => [m.sourceRef, m.exportedAt]));
      for (const row of batch) row.exportedAt = iso(dates.get(row.ref) ?? null);
    }
  }
  rows.sort((a, b) => String(b.orderedAt ?? "").localeCompare(String(a.orderedAt ?? "")));
  return rows;
}

/** ref 목록 → 내가 처리할 수 있는 주문만 (권한 밖 ref 는 조용히 빠진다) */
export async function rowsByRefs(v: ShipViewer, refs: string[]): Promise<ShipRow[]> {
  const keys: Partial<Record<ShipSource, string[]>> = {};
  for (const r of refs) {
    const p = parseRef(r);
    if (!p) continue;
    (keys[p.source] ||= []).push(p.key);
  }
  if (!Object.keys(keys).length) return [];
  return collectShipRows(v, { keys, includeExportMarks: false });
}

export function itemSummary(items: ShipItem[], max = 120): string {
  const s = items.map((it) => `${it.name}${it.option ? `(${it.option})` : ""}${it.qty > 1 ? ` x${it.qty}` : ""}`).join(", ");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
