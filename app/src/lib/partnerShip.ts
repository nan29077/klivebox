// 파트너 출고 규칙 (2026-12-04, K 라이브 박스)
//  - 파트너 소속 셀러가 판 주문에서 본사(본사) 공급 상품은 파트너가 소비자에게 보낸다.
//    파트너가 본사닷컴에 발주 → 본사가 파트너에게 벌크로 보냄 → 파트너가 자기 상품과 함께 소비자에게 배송.
//  - 주문의 모든 상품을 파트너가 보내는 주문(본사 상품 + 그 파트너의 직접 소싱 상품만)이면 구매자가 낸 배송비는 파트너가 받는다.
//    셀러 직접 상품이 섞인 주문은 기존대로(출고처 여러 곳 → 최고관리자 처리, 배송비 정산 없음).
//  - 적용 시점: settings 'klivebox.partnerShipStartAt'(배포 SQL 이 넣는 시각) 이후 결제된 주문부터. 값이 없으면 2026-12-15 00:00 KST(1차 오픈).
//    그 전 주문은 예전 규칙(본사 상품은 최고관리자 출고) 그대로. 벌크 출고 표가 DB 에 없으면(SQL 실행 전) 규칙 전체가 꺼진다.
//  - 본사 직속 셀러(파트너 없음)의 본사 상품은 지금처럼 최고관리자(본사)가 출고한다.
// 서버 전용(설정 읽기). 판정 함수는 순수 함수.
import { prisma } from "@/lib/prisma";
import { BRAND_ACCOUNTS_ENABLED, PARTNER_ENABLED, PARTNER_PRODUCTS_PRIVATE } from "@/lib/accountLabels";

export const PARTNER_SHIP_ENABLED = PARTNER_ENABLED && PARTNER_PRODUCTS_PRIVATE;
export const PARTNER_SHIP_START_KEY = "klivebox.partnerShipStartAt";
export const PARTNER_SHIP_DEFAULT_START = new Date("2026-12-15T00:00:00+09:00");

/** 규칙이 꺼져 있을 때 쓰는 '아주 먼 미래' 시작 시각 */
export const PARTNER_SHIP_NOT_READY = new Date("9999-12-31T00:00:00Z");
async function bulkTableReady(): Promise<boolean> {
  const db = prisma as any;
  if (!db.kliveboxBulkShip) return false;
  try {
    await db.kliveboxBulkShip.findFirst({ select: { orderItemId: true } });
    return true;
  } catch {
    return false;
  }
}

let cache: { at: number; value: Date } | null = null;
/** 파트너 출고·배송비 규칙 시작 시각 (1분 캐시) */
export async function partnerShipStartAt(db: any = prisma): Promise<Date> {
  const now = Date.now();
  if (cache && now - cache.at < 60_000) return cache.value;
  let value = PARTNER_SHIP_DEFAULT_START;
  // 벌크 출고 표(klivebox_bulk_ships)가 아직 없으면(SQL 실행 전) 규칙을 켜지 않는다 — 예전 규칙(본사 상품은 최고관리자 출고) 그대로.
  //  표 없이 켜지면 파트너가 '입고 완료'를 저장할 수 없어 송장 등록이 막히기 때문.
  if (!(await bulkTableReady())) {
    cache = { at: now, value: PARTNER_SHIP_NOT_READY };
    return PARTNER_SHIP_NOT_READY;
  }
  try {
    const row = await db.setting.findUnique({ where: { key: PARTNER_SHIP_START_KEY } });
    const d = row?.value ? new Date(row.value) : null;
    if (d && Number.isFinite(d.getTime())) value = d;
  } catch {
    /* 기본값 */
  }
  cache = { at: now, value };
  return value;
}
export function resetPartnerShipCache() {
  cache = null;
}

export type ShipItemLike = { itemType?: string | null; productId?: string | null; recipientRole?: string | null; recipientId?: string | null };
export type ShipProductLike = { sellerId?: string | null; middleAdminId?: string | null; brandId?: string | null } | null | undefined;

/** 본사(본사) 공급 상품인가 — 셀러 직접·파트너·(브랜드 계정을 쓰는 서비스의)브랜드 상품이 아님 */
export function isHqItem(it: ShipItemLike, live: ShipProductLike): boolean {
  if (it.itemType === "DIRECT") return false;
  const r = it.recipientRole ?? null;
  if (r === "SELLER" || r === "MIDDLE_ADMIN") return false;
  if (r === "BRAND") return !BRAND_ACCOUNTS_ENABLED;
  if (live?.sellerId || live?.middleAdminId) return false;
  if (live?.brandId && BRAND_ACCOUNTS_ENABLED) return false;
  return true;
}

/** 이 파트너가 직접 소싱한 상품인가 */
export function isPartnerItem(it: ShipItemLike, live: ShipProductLike, middleAdminId: string): boolean {
  if (it.itemType === "DIRECT") return false;
  if (it.recipientRole === "MIDDLE_ADMIN") return it.recipientId === middleAdminId;
  if (it.recipientRole) return false;
  return !live?.sellerId && live?.middleAdminId === middleAdminId;
}

/** 파트너 출고 규칙 대상 주문인가(판 셀러가 파트너 소속 + 시작 시각 이후 결제) — 맞으면 그 파트너 id */
export function partnerShipperOf(order: { paidAt?: Date | null; createdAt?: Date | null; sellerMiddleAdminId?: string | null }, start: Date): string | null {
  if (!PARTNER_SHIP_ENABLED || !order.sellerMiddleAdminId) return null;
  const at = order.paidAt ?? order.createdAt ?? null;
  if (!at || at.getTime() < start.getTime()) return null;
  return order.sellerMiddleAdminId;
}

/**
 * 주문 전체를 파트너가 보내는가(본사 상품·그 파트너 상품만, 1개 이상) → 배송비를 파트너가 받는다.
 * channelSellerId: 그 파트너의 채널 방송실에서 판 주문이면 방송실 id — 방송실에서 바로 등록한 상품도 파트너가 보낸다.
 */
export function orderFullyShippedByPartner(items: ShipItemLike[], productOf: (id: string) => ShipProductLike, middleAdminId: string, channelSellerId?: string | null): boolean {
  if (!items.length) return false;
  return items.every((it) => {
    const live = it.productId ? productOf(it.productId) : null;
    if (channelSellerId && (it.recipientRole ? it.recipientRole === "SELLER" : live?.sellerId === channelSellerId)) return true;
    return isHqItem(it, live) || isPartnerItem(it, live, middleAdminId);
  });
}
