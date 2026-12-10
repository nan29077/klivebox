// 브랜드 상품(샵) 가격 노출 규칙 — 서버에서만 계산해 화면에 넘긴다.
//
// · 비로그인 / 구매자 / 브랜드 / 미들·총판 : 정상 판매가(소비자 권장가, comparePrice)만. 비어 있으면 판매가(basePrice)로 대신(2026-12-04).
// · 셀러 / 최고관리자 : 라이브 판매가(basePrice) + 공급가(또는 수수료)
//
// 셀러 공급가 = 공급가 + 파트너 마진 + 관리자 마진 (공급가가 없으면 판매가로 대신한다)
// — app/api/seller/available-products 의 effectiveSupply 와 같은 계산이다.

export type PriceMode = "product" | "supply" | "commission";
export type Viewer = "seller" | "other";

export type PriceSource = {
  basePrice: unknown;
  comparePrice: unknown;
  supplyPrice: unknown;
  middleAdminMargin: unknown;
  adminMargin?: unknown;
  priceModel?: string | null;
  commissionRate?: unknown;
  sellerCommissionAmount?: unknown;
};

export type CatalogPrice =
  | { kind: "public"; listPrice: number | null }
  | {
      kind: "seller";
      listPrice: number | null;
      salePrice: number;
      supply:
        | { type: "supply"; amount: number }
        | { type: "commission"; rate: number | null; amount: number | null };
    };

/** 가격 칸에 담긴 Prisma Decimal·문자열·숫자를 안전하게 숫자로 바꾼다. 비었거나 숫자가 아니면 null */
export function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function viewerOf(role?: string | null): Viewer {
  return role === "SELLER" || role === "SUPER_ADMIN" ? "seller" : "other";
}

export function sellerSupplyPrice(p: PriceSource): number {
  const supply = toNumber(p.supplyPrice) ?? toNumber(p.basePrice) ?? 0;
  return supply + (toNumber(p.middleAdminMargin) ?? 0) + (toNumber(p.adminMargin) ?? 0);
}

export function catalogPrice(p: PriceSource, viewer: Viewer, mode: PriceMode): CatalogPrice {
  const listPrice = toNumber(p.comparePrice);
  // 2026-12-04 정상가가 비어 있는 상품은 비로그인·구매자 화면에서 가격이 빈칸이 되지 않게 판매가로 대신 보여 준다
  if (viewer !== "seller") return { kind: "public", listPrice: listPrice ?? toNumber(p.basePrice) };
  const rate = toNumber(p.commissionRate);
  const amount = toNumber(p.sellerCommissionAmount);
  const hasCommission = rate !== null || amount !== null;
  // 최고관리자 설정: 상품별 / 전체 공급가 / 전체 % 방식. % 방식인데 수수료 정보가 없는 상품은 공급가로 보여 준다.
  const useCommission =
    mode === "supply" ? false : mode === "commission" ? hasCommission : p.priceModel === "COMMISSION" && hasCommission;
  return {
    kind: "seller",
    listPrice,
    salePrice: toNumber(p.basePrice) ?? 0,
    supply: useCommission ? { type: "commission", rate, amount } : { type: "supply", amount: sellerSupplyPrice(p) },
  };
}

/** 가격 계산에 필요한 Product 칸 (Prisma select 에 그대로 쓴다) */
export const PRICE_SELECT = {
  basePrice: true,
  comparePrice: true,
  supplyPrice: true,
  middleAdminMargin: true,
  adminMargin: true,
  priceModel: true,
  commissionRate: true,
  sellerCommissionAmount: true,
} as const;
