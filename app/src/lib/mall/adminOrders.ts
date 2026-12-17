// 최고관리자 몰 주문 관리 — 검색 조건·엑셀 내려받기·송장 일괄 등록 공용 (2026-11-25)
import type { PrismaClient } from "@/generated/prisma";
import { MALL_ENTRY_LABEL, MALL_ORDER_STATUS_LABEL } from "@/lib/mall/orderView";

export const MALL_ORDER_STATUSES = ["PENDING", "PAID", "PREPARING", "SHIPPING", "DELIVERED", "CONFIRMED", "CANCELLED", "RETURNED"];

function day(v: string | null, end = false) {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T${end ? "23:59:59.999" : "00:00:00.000"}+09:00`);
  return Number.isFinite(d.getTime()) ? d : undefined;
}

/**
 * 검색 조건: 상태 · 기간(주문일, 한국 시간) · 검색어(주문번호·받는 분·연락처·상품명·구매자 이름·이메일)
 */
export async function adminOrderWhere(db: PrismaClient, sp: URLSearchParams) {
  const status = sp.get("status") || "";
  const q = (sp.get("q") || "").trim().slice(0, 60);
  const from = day(sp.get("from")), to = day(sp.get("to"), true);
  let buyerIds: string[] = [];
  if (q) {
    const users = await db.user.findMany({
      where: { OR: [{ name: { contains: q } }, { email: { contains: q } }] },
      select: { id: true },
      take: 200,
    });
    buyerIds = users.map((u) => u.id);
  }
  return {
    ...(MALL_ORDER_STATUSES.includes(status) ? { status: status as any } : {}),
    ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    ...(q
      ? {
          OR: [
            { orderNumber: { contains: q } },
            { receiverName: { contains: q } },
            { receiverPhone: { contains: q } },
            { items: { some: { productName: { contains: q } } } },
            ...(buyerIds.length ? [{ userId: { in: buyerIds } }] : []),
          ],
        }
      : {}),
  };
}

export const EXPORT_COLUMNS = [
  "주문번호", "주문일시", "상태", "구매 유형", "공동구매 몰", "구매자", "구매자 이메일", "받는 분", "연락처", "우편번호", "주소", "상세 주소", "배송 메모",
  "상품명", "옵션", "수량", "상품 금액", "결제 금액", "사용 포인트", "배송비", "결제 수단", "공급사 주문번호", "택배사", "송장번호",
] as const;

const kst = (d: Date | null | undefined) =>
  d ? new Date(d.getTime() + 9 * 3600_000).toISOString().replace("T", " ").slice(0, 16) : "";
const num = (v: unknown) => Math.round(Number(v) || 0);

type ExportOrder = {
  orderNumber: string; createdAt: Date; status: string; entryType: string; userId: string; groupSellerId?: string | null;
  receiverName: string | null; receiverPhone: string | null; zipCode: string | null; address1: string | null; address2: string | null; memo: string | null;
  finalAmount: unknown; pointUsed: unknown; shippingFee: unknown; payMethod: string | null;
  externalOrderNo: string | null; courier: string | null; trackingNo: string | null;
  items: { productName: string; optionLabel: string | null; quantity: number; lineAmount: unknown }[];
};

/** 엑셀 줄: 상품 한 줄마다 한 행(주문 정보는 반복) — 공급사 발주서로 그대로 쓸 수 있게 */
/** 공동구매 주문의 셀러 몰 이름(본사 주문 화면·엑셀에서 어느 몰 주문인지 보여 준다, 2026-12-17) */
export async function groupShopNames(db: PrismaClient, orders: { groupSellerId?: string | null }[]) {
  const ids = [...new Set(orders.flatMap((o) => (o.groupSellerId ? [o.groupSellerId] : [])))];
  if (!ids.length) return new Map<string, string>();
  const rows = await db.sellerProfile.findMany({ where: { id: { in: ids } }, select: { id: true, shopName: true } });
  return new Map(rows.map((r) => [r.id, r.shopName]));
}

export function exportRows(orders: ExportOrder[], buyers: Map<string, { name: string | null; email: string | null }>, shops = new Map<string, string>()) {
  const rows: Record<string, string | number>[] = [];
  for (const o of orders) {
    const b = buyers.get(o.userId);
    const base = {
      주문번호: o.orderNumber, 주문일시: kst(o.createdAt), 상태: MALL_ORDER_STATUS_LABEL[o.status] ?? o.status,
      "구매 유형": o.groupSellerId ? "공동구매" : MALL_ENTRY_LABEL[o.entryType] ?? o.entryType, "공동구매 몰": o.groupSellerId ? shops.get(o.groupSellerId) ?? "" : "", 구매자: b?.name ?? "", "구매자 이메일": b?.email ?? "",
      "받는 분": o.receiverName ?? "", 연락처: o.receiverPhone ?? "", 우편번호: o.zipCode ?? "", 주소: o.address1 ?? "", "상세 주소": o.address2 ?? "",
      "배송 메모": (o.memo ?? "").replace(/\s*\n\s*/g, " / "),
      "결제 금액": num(o.finalAmount), "사용 포인트": num(o.pointUsed), 배송비: num(o.shippingFee), "결제 수단": o.payMethod ?? "",
      "공급사 주문번호": o.externalOrderNo ?? "", 택배사: o.courier ?? "", 송장번호: o.trackingNo ?? "",
    };
    const items = o.items.length ? o.items : [{ productName: "", optionLabel: null, quantity: 0, lineAmount: 0 }];
    for (const it of items)
      rows.push({ ...base, 상품명: it.productName, 옵션: it.optionLabel ?? "", 수량: it.quantity, "상품 금액": num(it.lineAmount) });
  }
  return rows.map((r) => Object.fromEntries(EXPORT_COLUMNS.map((c) => [c, r[c] ?? ""])));
}

/**
 * 송장 일괄 등록 엑셀 읽기: '주문번호'·'택배사'·'송장번호' 열(내려받은 주문 엑셀을 그대로 채워 올려도 된다).
 * 같은 주문번호가 여러 줄이면(상품별 줄) 송장이 적힌 마지막 줄을 쓴다.
 */
export function parseTrackingRows(rows: Record<string, unknown>[]) {
  const pick = (r: Record<string, unknown>, names: string[]) => {
    for (const k of Object.keys(r)) if (names.includes(k.replace(/\s/g, ""))) return String(r[k] ?? "").trim();
    return "";
  };
  const map = new Map<string, { orderNumber: string; courier: string; trackingNo: string }>();
  for (const r of rows) {
    const orderNumber = pick(r, ["주문번호"]);
    const courier = pick(r, ["택배사"]).slice(0, 40);
    const trackingNo = pick(r, ["송장번호", "운송장번호"]).replace(/[^0-9A-Za-z-]/g, "").slice(0, 60);
    if (!orderNumber || !trackingNo) continue;
    map.set(orderNumber, { orderNumber, courier, trackingNo });
  }
  return [...map.values()];
}
