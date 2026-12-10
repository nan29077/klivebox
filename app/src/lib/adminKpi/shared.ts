// K 라이브 박스 최고관리자 핵심 지표 — 화면·서버 공용 타입과 상수 (2026-12-06)
// React·Prisma 를 import 하지 않는다.

export const KPI_SETTING_KEYS = {
  convWindowMin: "sellerda.kpi.convWindowMin", // 방송 종료 후 몇 분까지 결제를 전환으로 셀지(기본 60)
  defaultCostRate: "sellerda.kpi.defaultCostRate", // 원가를 안 넣은 상품의 원가 = 공급가 × N%(기본 0 = 미설정)
  shipCostMain: "sellerda.kpi.shipCostMain", // 일반 주문(셀러샵) 1건당 물류비(원, 기본 0)
  shipCostMall: "sellerda.kpi.shipCostMall", // K 브랜드몰 주문 1건당 물류비(원, 기본 0)
} as const;

export type KpiSettings = { convWindowMin: number; defaultCostRate: number; shipCostMain: number; shipCostMall: number };
export const KPI_DEFAULTS: KpiSettings = { convWindowMin: 60, defaultCostRate: 0, shipCostMain: 0, shipCostMall: 0 };
export const KPI_LIMITS = {
  convWindowMin: { min: 0, max: 1440 },
  defaultCostRate: { min: 0, max: 100 },
  shipCostMain: { min: 0, max: 1_000_000 },
  shipCostMall: { min: 0, max: 1_000_000 },
} as const;

/** 시청 30초 이상만 시청자로 센다 */
export const MIN_WATCH_SEC = 30;

export type Money = { amount: number; count: number };
export type ChannelKey = "card" | "bank" | "mall";
export const CHANNEL_LABEL: Record<ChannelKey | "total", string> = { card: "카드", bank: "간편계좌", mall: "K 브랜드몰", total: "전체" };

export type MarginPart = {
  sales: number; // 매출(본사 공급 상품 결제 금액, 배송비 제외)
  cost: number; // 본사 원가
  sellerPartner: number; // 파트너·셀러 몫(일반 주문: 매출 − 공급가 / 몰: 본사가 낸 셀러 적립금)
  shipping: number; // 물류비(주문 1건당 설정값 × 주문 수)
  orderCount: number;
  // 실질 마진에서 더 빼는 비용(본사 부담)
  izbeauFee: number; // 본사 → K 라이브 박스 수수료
  bonus: number; // 파트너 추가 수수료(일반 주문)
  agencyFee: number; // 에이전시 수수료
  partnerFee: number; // 파트너 K 브랜드몰 수수료 + 파트너 소속 에이전시 몫(몰)
  cardFee: number; // 카드 결제 수수료(몰 — 본사 배분 기준에서 빠짐)
};

export type MarginProductRow = { key: string; kind: "product" | "mall"; id: string; name: string; sales: number; supply: number; cost: number; qty: number; costKnown: boolean; margin: number; rate: number | null };

export type KpiResult = {
  computedAt: string;
  ms: number;
  settings: KpiSettings;
  errors: { section: string; message: string }[];
  activeSellers: { value: number; approved: number; list: { sellerId: string; name: string; lives: number }[] } | null;
  newSellers: { thisWeek: number; lastWeek: number; weekStart: string; list: { sellerId: string; name: string; approvedAt: string; estimated: boolean }[] } | null;
  revenue: { range: { from: string; to: string }; card: Money; bank: Money; mall: Money; total: Money } | null;
  revenuePerSeller: { card: number | null; bank: number | null; mall: number | null; total: number | null } | null;
  aov: { card: number | null; bank: number | null; mall: number | null; total: number | null } | null;
  conversion: {
    rate: number | null;
    buyers: number;
    viewers: number;
    lives: number;
    exactLives: number;
    estimatedLives: number;
    exactRate: number | null;
    // 자체 송출(유튜브 동시 송출 없음) 방송만 — 시청자가 모두 K 라이브 박스 화면에서 보므로 정확 기준
    selfLives: number;
    selfViewers: number;
    selfBuyers: number;
    selfRate: number | null;
    windowMin: number;
    list: { liveId: string; title: string; seller: string; startedAt: string; viewers: number; buyers: number; rate: number | null; estimated: boolean; self: boolean }[];
  } | null;
  repeat: { rate: number | null; repeaters: number; customers: number; mallCustomers: number } | null;
  products: { total: number; catalog: number; catalogIzbeau: number; catalogPartner: number; catalogSeller: number; direct: number; quick: number; mallOnly: number } | null;
  margin: {
    main: MarginPart;
    mall: MarginPart;
    total: MarginPart;
    margin: number; // 매출 − 원가 − 파트너·셀러 몫 − 물류비
    rate: number | null;
    realMargin: number; // 위에서 본사 부담 수수료까지 뺀 값
    realRate: number | null;
    byPay: { card: MarginPart; bank: MarginPart; mall: MarginPart };
    missingCostProducts: number; // 원가 미입력(기본 원가율로 계산하거나 0원으로 계산한) 판매 상품 수
    costEstimated: boolean; // 원가 일부를 기본 원가율로 계산했는지
    costZeroed: boolean; // 원가 일부를 0원으로 계산했는지(기본 원가율 미설정)
    products: MarginProductRow[]; // 판매된 본사 상품별(매출 순)
  } | null;
};

export const emptyMarginPart = (): MarginPart => ({ sales: 0, cost: 0, sellerPartner: 0, shipping: 0, orderCount: 0, izbeauFee: 0, bonus: 0, agencyFee: 0, partnerFee: 0, cardFee: 0 });

export function addMarginPart(a: MarginPart, b: MarginPart): MarginPart {
  const o = emptyMarginPart();
  for (const k of Object.keys(o) as (keyof MarginPart)[]) o[k] = (a[k] || 0) + (b[k] || 0);
  return o;
}

export const marginOf = (p: MarginPart) => p.sales - p.cost - p.sellerPartner - p.shipping;
export const realMarginOf = (p: MarginPart) => marginOf(p) - p.izbeauFee - p.bonus - p.agencyFee - p.partnerFee - p.cardFee;
export const pct = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

export function parseKpiNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[,%원\s]/g, ""));
  return Number.isFinite(n) ? n : null;
}
