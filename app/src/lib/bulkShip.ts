// 본사 → 파트너 벌크 출고 단계 (2026-12-04, K 라이브 박스)
//  파트너 소속 셀러가 판 본사 상품(시작 시각 이후 결제, lib/partnerShip.ts)은 파트너가 소비자에게 보낸다.
//  단계: ① 본사 발주 대기(줄 없음) → ② 본사 발주 완료(파트너, 발주번호) → ③ 본사 출고 완료·파트너 입고 대기(최고관리자, B2B 송장)
//        → ④ 파트너 입고 완료(파트너) → ⑤ 배송중(파트너가 소비자 송장 등록 — 주문 배송 상태) → ⑥ 배송완료
//  구매자에게는 ①~④ 모두 '상품 준비 중'으로만 보인다(주문 배송 상태를 바꾸지 않음).
//  본사닷컴 API 를 받으면 ②③을 자동으로 바꾸는 연동을 따로 붙인다. 지금은 사람이 누른다.
//  표(sellerda_bulk_ships)가 없으면 목록은 '발주 대기'로만 보이고 저장은 막는다. K 라이브 박스 코드는 이 파일을 쓰지 않는다.
// 서버 전용.
import { prisma } from "@/lib/prisma";
import { isReadonlyPreview } from "@/lib/izbeau/readonly";
import { isHqItem, partnerShipStartAt, PARTNER_SHIP_ENABLED } from "@/lib/partnerShip";

type Db = any;
export type BulkStage = "WAIT_ORDER" | "ORDERED" | "IZBEAU_SHIPPED" | "RECEIVED";
export const BULK_STAGES: BulkStage[] = ["WAIT_ORDER", "ORDERED", "IZBEAU_SHIPPED", "RECEIVED"];
export const BULK_STAGE_LABEL: Record<BulkStage | "SHIPPING" | "DELIVERED", string> = {
  WAIT_ORDER: "① 본사 발주 대기",
  ORDERED: "② 본사 발주 완료",
  IZBEAU_SHIPPED: "③ 본사 출고(입고 대기)",
  RECEIVED: "④ 파트너 입고 완료",
  SHIPPING: "⑤ 배송중",
  DELIVERED: "⑥ 배송완료",
};

export class BulkShipError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export type BulkItem = {
  orderItemId: string;
  orderId: string;
  orderNumber: string;
  paidAt: string | null;
  middleAdminId: string;
  sellerName: string;
  productId: string;
  productName: string;
  option: string | null;
  quantity: number;
  stage: BulkStage;
  /** 화면 표시용 단계(⑤⑥은 주문 배송 상태로) */
  view: BulkStage | "SHIPPING" | "DELIVERED";
  poNumber: string | null;
  b2bCourier: string | null;
  b2bTracking: string | null;
  updatedAt: string | null;
};

const toStage = (v: unknown): BulkStage => (BULK_STAGES.includes(v as BulkStage) ? (v as BulkStage) : "WAIT_ORDER");

/** 파트너 출고 대상 본사 상품 줄 — middleAdminId 를 주면 그 파트너만 */
export async function listBulkItems(opts: { middleAdminId?: string | null; days?: number } = {}, db: Db = prisma): Promise<BulkItem[]> {
  if (!PARTNER_SHIP_ENABLED) return [];
  const start = await partnerShipStartAt(db);
  const days = Math.min(365, Math.max(1, Math.floor(opts.days ?? 90)));
  const since = new Date(Math.max(start.getTime(), Date.now() - days * 86400_000));
  const orders = await db.order.findMany({
    where: {
      paymentStatus: "COMPLETED",
      status: { notIn: ["PENDING", "CANCELLED", "REFUNDED", "REFUND_REQUESTED"] },
      paidAt: { gte: since },
      seller: opts.middleAdminId ? { middleAdminId: opts.middleAdminId } : { middleAdminId: { not: null } },
    },
    orderBy: { paidAt: "desc" },
    take: 3000,
    select: {
      id: true, orderNumber: true, paidAt: true, deliveryStatus: true, deliveryTracking: true, cancelStatus: true,
      seller: { select: { shopName: true, middleAdminId: true } },
      items: { select: { id: true, itemType: true, productId: true, productName: true, variantName: true, quantity: true, recipientRole: true, recipientId: true } },
    },
  });
  const legacyIds = new Set<string>();
  for (const o of orders) for (const it of o.items) if (!it.recipientRole && it.itemType !== "DIRECT" && it.productId) legacyIds.add(it.productId);
  const prods = legacyIds.size
    ? await db.product.findMany({ where: { id: { in: [...legacyIds] } }, select: { id: true, sellerId: true, middleAdminId: true, brandId: true } })
    : [];
  const pm = new Map<string, any>(prods.map((p: any) => [p.id, p]));
  const lines: { o: any; it: any }[] = [];
  for (const o of orders) {
    if (!o.seller?.middleAdminId) continue;
    if (String(o.deliveryStatus ?? "").startsWith("CANCEL")) continue;
    for (const it of o.items) if (isHqItem(it, it.productId ? pm.get(it.productId) : null)) lines.push({ o, it });
  }
  const stages = new Map<string, any>();
  if (lines.length && db.sellerdaBulkShip) {
    try {
      const ids = lines.map((l) => l.it.id);
      for (let i = 0; i < ids.length; i += 1000) {
        const rows = await db.sellerdaBulkShip.findMany({ where: { orderItemId: { in: ids.slice(i, i + 1000) } } });
        for (const r of rows) stages.set(r.orderItemId, r);
      }
    } catch {
      /* 표 없음 */
    }
  }
  return lines.map(({ o, it }): BulkItem => {
    const row = stages.get(it.id);
    const stage = toStage(row?.stage);
    const ds = String(o.deliveryStatus ?? "");
    const view = ds === "DELIVERED" ? "DELIVERED" : o.deliveryTracking || ds === "DELIVERING" ? "SHIPPING" : stage;
    return {
      orderItemId: it.id,
      orderId: o.id,
      orderNumber: o.orderNumber,
      paidAt: o.paidAt ? new Date(o.paidAt).toISOString() : null,
      middleAdminId: o.seller.middleAdminId,
      sellerName: o.seller.shopName ?? "",
      productId: it.productId,
      productName: it.productName ?? "",
      option: it.variantName ?? null,
      quantity: Number(it.quantity ?? 0),
      stage,
      view,
      poNumber: row?.poNumber ?? null,
      b2bCourier: row?.b2bCourier ?? null,
      b2bTracking: row?.b2bTracking ?? null,
      updatedAt: row?.updatedAt ? new Date(row.updatedAt).toISOString() : null,
    };
  });
}

/** 발주 필요 합계(상품·옵션별 수량) — '발주 대기' 줄만 */
export function bulkOrderSheet(items: BulkItem[]) {
  const m = new Map<string, { productId: string; productName: string; option: string | null; quantity: number; orders: number }>();
  for (const it of items) {
    if (it.view !== "WAIT_ORDER") continue;
    const key = `${it.productId}|${it.option ?? ""}`;
    const cur = m.get(key) ?? { productId: it.productId, productName: it.productName, option: it.option, quantity: 0, orders: 0 };
    cur.quantity += it.quantity;
    cur.orders += 1;
    m.set(key, cur);
  }
  return [...m.values()].sort((a, b) => b.quantity - a.quantity || a.productName.localeCompare(b.productName, "ko"));
}

/** 단계별 건수 */
export function bulkCounts(items: BulkItem[]) {
  const out: Record<string, number> = { WAIT_ORDER: 0, ORDERED: 0, IZBEAU_SHIPPED: 0, RECEIVED: 0, SHIPPING: 0, DELIVERED: 0 };
  for (const it of items) out[it.view] = (out[it.view] ?? 0) + 1;
  return out;
}

/**
 * 단계 바꾸기
 *  - 파트너: ② 발주 완료(발주번호) · ④ 입고 완료 · 잘못 눌렀을 때 한 단계 되돌리기
 *  - 최고관리자: 모든 단계(③ 본사 출고 때 B2B 택배사·송장번호)
 */
export async function setBulkStage(
  actor: { kind: "PARTNER" | "ADMIN"; userId: string; middleAdminId?: string | null },
  raw: { orderItemIds?: unknown; stage?: unknown; poNumber?: unknown; b2bCourier?: unknown; b2bTracking?: unknown },
  db: Db = prisma,
) {
  if (isReadonlyPreview()) throw new BulkShipError("지금은 '읽기 전용 미리보기'라 저장되지 않아요.", 409);
  if (!db.sellerdaBulkShip) throw new BulkShipError("서버가 새 DB 구조를 아직 몰라요. 'npx prisma generate' 후 서버를 다시 켜 주세요.", 503);
  const ids = Array.isArray(raw.orderItemIds) ? [...new Set(raw.orderItemIds.filter((x): x is string => typeof x === "string" && x.length < 80))].slice(0, 500) : [];
  if (!ids.length) throw new BulkShipError("바꿀 상품을 골라 주세요.");
  const stage = toStage(raw.stage);
  if (raw.stage !== stage) throw new BulkShipError("단계를 확인해 주세요.");
  if (actor.kind === "PARTNER" && stage === "IZBEAU_SHIPPED") throw new BulkShipError("본사 출고는 본사(최고관리자)가 표시해요.", 403);
  const scope = await listBulkItems({ middleAdminId: actor.kind === "PARTNER" ? actor.middleAdminId : null, days: 365 }, db);
  const byId = new Map(scope.map((x) => [x.orderItemId, x]));
  const targets = ids.map((id) => byId.get(id)).filter(Boolean) as BulkItem[];
  if (targets.length !== ids.length) throw new BulkShipError("처리할 수 없는 상품이 섞여 있어요. 목록을 새로 고친 뒤 다시 골라 주세요.", 404);
  if (targets.some((t) => t.view === "SHIPPING" || t.view === "DELIVERED")) throw new BulkShipError("이미 소비자에게 보낸 상품은 단계를 바꿀 수 없어요.", 409);
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const poNumber = s(raw.poNumber, 100) || null;
  const b2bCourier = s(raw.b2bCourier, 50) || null;
  const b2bTracking = s(raw.b2bTracking, 50).replace(/[^0-9A-Za-z-]/g, "") || null;
  try {
    await db.$transaction(
      targets.map((t) =>
        db.sellerdaBulkShip.upsert({
          where: { orderItemId: t.orderItemId },
          create: { orderItemId: t.orderItemId, orderId: t.orderId, middleAdminId: t.middleAdminId, stage, poNumber, b2bCourier, b2bTracking, updatedBy: actor.userId },
          update: {
            stage,
            updatedBy: actor.userId,
            ...(poNumber ? { poNumber } : {}),
            ...(b2bCourier ? { b2bCourier } : {}),
            ...(b2bTracking ? { b2bTracking } : {}),
          },
        }),
      ),
    );
  } catch (e) {
    const c = (e as { code?: string })?.code;
    if (c === "P2021" || c === "P2010") throw new BulkShipError("DB 에 파트너 발주 표가 아직 없어요. 배포 안내의 추가 SQL 을 먼저 실행해 주세요.", 503);
    throw e;
  }
  return { ok: true, count: targets.length, stage };
}
