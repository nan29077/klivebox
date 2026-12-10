/**
 * 날짜별 매출 집계 (대시보드 매출 캘린더) — 순수 함수 모음.
 *
 * 포함 기준 (2026-11-16 사용자 확정):
 *   - K 라이브 박스 결제망으로 결제된 돈은 결제수단과 관계없이 모두 넣는다.
 *     카드, 간편계좌(계좌이체), 그 밖의 PG 결제(해외결제 등) 전부.
 *   - 빼는 것은 '계좌입금 주문서'(SocialOrder.orderType=ACCOUNT, 셀러 통장으로 직접 입금)뿐이다.
 *     → 결제수단을 목록으로 골라 넣지 않고 "계좌입금 주문서만 뺀다"로 만들어,
 *       새 결제수단이 붙어도 따로 고치지 않아도 자동으로 들어간다.
 *
 * 금액 기준 (정산 화면과 같음):
 *   - 결제 시각(paidAt, 없으면 생성 시각)의 한국시간 날짜
 *   - 부분취소를 뺀 실결제액, 전액취소 확정 건은 매출에서 제외(취소 건수로만 표시)
 *
 * prisma·React 를 import 하지 않는다 (서버·화면·테스트 공용).
 */

import { cardOrderNetAmount, orderNetAmount } from "@/lib/shopOrderSettlement";

/** 결제수단 묶음 — 카드(간편결제 포함) / 계좌이체(간편계좌) / 기타(해외결제 등) */
export type PayGroup = "CARD" | "BANK" | "OTHER";
export const PAY_GROUPS: PayGroup[] = ["CARD", "BANK", "OTHER"];
export const PAY_GROUP_LABEL: Record<PayGroup, string> = {
  CARD: "카드·간편결제",
  BANK: "간편계좌·계좌이체",
  OTHER: "기타(해외결제 등)",
};

/** 주문 종류 — 상품주문 / 주문서 */
export type SaleKind = "PRODUCT" | "SHOP_ORDER";

const up = (v: unknown) => String(v ?? "").trim().toUpperCase();
const BANK_METHODS = new Set(["BANK", "VBANK", "TRANSFER", "BANK_TRANSFER", "ACCOUNT_TRANSFER"]);
const OTHER_METHODS = new Set(["ALIPAY", "UNIONPAY"]);
const BANK_PROVIDERS = new Set(["ONGI", "HECTO"]); // ONGI 간편계좌, 헥토 내통장결제

/** 상품주문(Order)의 결제수단 묶음 — paymentMethod 우선, 없으면 PG 로 판단, 둘 다 없으면 카드 */
export function productPayGroup(paymentMethod?: string | null, pgProvider?: string | null): PayGroup {
  const m = up(paymentMethod);
  if (BANK_METHODS.has(m)) return "BANK";
  if (OTHER_METHODS.has(m)) return "OTHER";
  if (!m && BANK_PROVIDERS.has(up(pgProvider))) return "BANK";
  return "CARD";
}

/** 주문서(SocialOrder)의 결제수단 묶음 — 결제망(pgProvider) 기준, 값 없는 옛 주문서는 카드(시드페이) */
export function shopOrderPayGroup(pgProvider?: string | null, paymentMethod?: string | null): PayGroup {
  const m = up(paymentMethod);
  if (BANK_METHODS.has(m)) return "BANK";
  if (OTHER_METHODS.has(m)) return "OTHER";
  const p = up(pgProvider);
  if (BANK_PROVIDERS.has(p)) return "BANK";
  if (p === "ARON") return "OTHER";
  return "CARD";
}

/** 계좌입금 주문서인가 — 이것만 매출 캘린더에서 뺀다 (유형 값이 비어 있는 옛 주문서도 계좌로 본다) */
export function isAccountShopOrder(orderType?: string | null): boolean {
  const t = up(orderType);
  return t === "" || t === "ACCOUNT";
}

/** 집계 단위 한 건 */
export interface SaleRecord {
  kind: SaleKind;
  group: PayGroup;
  /** 매출 반영액 (부분취소 차감 후). 전액취소 건은 0 */
  amount: number;
  /** 부분취소 누적액 */
  partialCancelled: number;
  /** 전액취소 확정 건인가 */
  cancelled: boolean;
  /** 전액취소된 결제 금액 (취소 건만) */
  cancelledAmount: number;
  /** 판매 기준 시각 (결제 시각, 없으면 생성 시각) */
  at: Date;
}

const toDate = (v: unknown): Date | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
};
const num = (v: unknown) => Math.round(Number(v) || 0);

const CANCELLED_ORDER = new Set(["CANCELLED", "REFUNDED", "REFUND_REQUESTED"]);

/**
 * 상품주문 → 집계 건. 결제된 적 없는 주문은 null.
 * 결제 완료: paymentStatus=COMPLETED 이고 취소 상태가 아님.
 * 전액취소: 취소 상태이면서 결제 흔적(pgTid·paidAt)이 있음 — 매출 0, 취소 건수로만.
 */
export function productSaleRecord(o: {
  status: string;
  paymentStatus?: string | null;
  finalAmount: unknown;
  partialCancelAmount?: unknown;
  paymentMethod?: string | null;
  pgProvider?: string | null;
  pgTid?: string | null;
  paidAt?: Date | string | null;
  createdAt: Date | string;
}): SaleRecord | null {
  const at = toDate(o.paidAt) ?? toDate(o.createdAt);
  if (!at) return null;
  const group = productPayGroup(o.paymentMethod, o.pgProvider);
  const status = up(o.status);
  if (CANCELLED_ORDER.has(status)) {
    if (!o.pgTid && !o.paidAt) return null; // 결제 전 이탈 — 매출과 무관
    return {
      kind: "PRODUCT", group, amount: 0, partialCancelled: 0, cancelled: true,
      cancelledAmount: num(o.finalAmount), at,
    };
  }
  if (up(o.paymentStatus) !== "COMPLETED") return null;
  return {
    kind: "PRODUCT", group,
    amount: orderNetAmount(o),
    partialCancelled: num(o.partialCancelAmount),
    cancelled: false, cancelledAmount: 0, at,
  };
}

/**
 * 주문서 → 집계 건. 계좌입금 주문서·결제 전 주문서는 null.
 * 결제 완료: paymentStatus=PAID 이고 취소 완료가 아님.
 * 전액취소: cancelStatus=COMPLETED 또는 paymentStatus=REFUNDED (결제됐던 건만).
 */
export function shopOrderSaleRecord(o: {
  orderType?: string | null;
  amount: unknown;
  partialCancelledAmount?: unknown;
  paymentStatus?: string | null;
  cancelStatus?: string | null;
  pgProvider?: string | null;
  paymentMethod?: string | null;
  paidAt?: Date | string | null;
  createdAt?: Date | string | null;
}): SaleRecord | null {
  if (isAccountShopOrder(o.orderType)) return null;
  const at = toDate(o.paidAt) ?? toDate(o.createdAt);
  if (!at) return null;
  const group = shopOrderPayGroup(o.pgProvider, o.paymentMethod);
  const ps = up(o.paymentStatus);
  const cancelled = up(o.cancelStatus) === "COMPLETED" || ps === "REFUNDED";
  if (cancelled) {
    if (!o.paidAt) return null; // 결제된 적 없는 주문서
    return {
      kind: "SHOP_ORDER", group, amount: 0, partialCancelled: 0, cancelled: true,
      cancelledAmount: num(o.amount), at,
    };
  }
  if (ps !== "PAID") return null;
  const amount = cardOrderNetAmount(o);
  return {
    kind: "SHOP_ORDER", group, amount,
    partialCancelled: num(o.partialCancelledAmount),
    cancelled: false, cancelledAmount: 0, at,
  };
}

// ───── 한국시간 날짜 ─────
const KST_MS = 9 * 60 * 60 * 1000;

/** 한국시간 기준 YYYY-MM-DD */
export function kstYmd(d: Date): string {
  const k = new Date(d.getTime() + KST_MS);
  const y = k.getUTCFullYear();
  const m = String(k.getUTCMonth() + 1).padStart(2, "0");
  const day = String(k.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** "YYYY-MM" 이 올바른지 */
export function isValidMonth(month: string): boolean {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return false;
  const mm = Number(m[2]);
  const yy = Number(m[1]);
  return mm >= 1 && mm <= 12 && yy >= 2000 && yy <= 2100;
}

/** 한국시간 기준 현재 달 "YYYY-MM" */
export function currentKstMonth(now: Date = new Date()): string {
  return kstYmd(now).slice(0, 7);
}

/** 한국시간 기준 그 달 1일 00:00 ~ 다음 달 1일 00:00 (UTC Date) */
export function kstMonthRange(month: string): { start: Date; end: Date } {
  const [y, m] = month.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1) - KST_MS);
  const end = new Date(Date.UTC(y, m, 1) - KST_MS);
  return { start, end };
}

/** 그 달의 일 수 */
export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// ───── 집계 결과 ─────
export interface Bucket { amount: number; count: number }
const emptyBucket = (): Bucket => ({ amount: 0, count: 0 });

export interface DayStat {
  ymd: string;
  /** 매출 (부분취소 차감 후, 전액취소 제외) */
  amount: number;
  /** 결제 건수 (전액취소 제외) */
  count: number;
  byGroup: Record<PayGroup, Bucket>;
  byKind: Record<SaleKind, Bucket>;
  /** 부분취소 누적액 (판매일 기준) */
  partialCancelled: number;
  /** 전액취소 건수·금액 (판매일 기준) */
  cancelledCount: number;
  cancelledAmount: number;
}

const emptyDay = (ymd: string): DayStat => ({
  ymd, amount: 0, count: 0,
  byGroup: { CARD: emptyBucket(), BANK: emptyBucket(), OTHER: emptyBucket() },
  byKind: { PRODUCT: emptyBucket(), SHOP_ORDER: emptyBucket() },
  partialCancelled: 0, cancelledCount: 0, cancelledAmount: 0,
});

export interface MonthSales {
  month: string;
  days: DayStat[];
  total: DayStat; // ymd = month
}

/** 집계 건들을 그 달의 일별 통계로 묶는다. 다른 달 건은 무시한다. */
export function aggregateMonth(records: (SaleRecord | null)[], month: string): MonthSales {
  const n = daysInMonth(month);
  const days: DayStat[] = Array.from({ length: n }, (_, i) =>
    emptyDay(`${month}-${String(i + 1).padStart(2, "0")}`),
  );
  const total = emptyDay(month);
  for (const r of records) {
    if (!r) continue;
    const ymd = kstYmd(r.at);
    if (ymd.slice(0, 7) !== month) continue;
    const d = days[Number(ymd.slice(8, 10)) - 1];
    if (!d) continue;
    for (const t of [d, total]) {
      if (r.cancelled) {
        t.cancelledCount += 1;
        t.cancelledAmount += r.cancelledAmount;
        continue;
      }
      t.amount += r.amount;
      t.count += 1;
      t.byGroup[r.group].amount += r.amount;
      t.byGroup[r.group].count += 1;
      t.byKind[r.kind].amount += r.amount;
      t.byKind[r.kind].count += 1;
      t.partialCancelled += r.partialCancelled;
    }
  }
  return { month, days, total };
}

/** 여러 날(기간 선택)을 합친다 */
export function sumDays(days: DayStat[], label: string): DayStat {
  const t = emptyDay(label);
  for (const d of days) {
    t.amount += d.amount;
    t.count += d.count;
    for (const g of PAY_GROUPS) {
      t.byGroup[g].amount += d.byGroup[g].amount;
      t.byGroup[g].count += d.byGroup[g].count;
    }
    for (const k of ["PRODUCT", "SHOP_ORDER"] as SaleKind[]) {
      t.byKind[k].amount += d.byKind[k].amount;
      t.byKind[k].count += d.byKind[k].count;
    }
    t.partialCancelled += d.partialCancelled;
    t.cancelledCount += d.cancelledCount;
    t.cancelledAmount += d.cancelledAmount;
  }
  return t;
}

/** 달력 칸용 짧은 금액 — 9,800 → "9,800" / 123,000 → "12.3만" / 15,400,000 → "1,540만" */
export function shortWon(v: number): string {
  const x = Math.round(v);
  if (x === 0) return "";
  if (Math.abs(x) < 10_000) return x.toLocaleString("ko-KR");
  const man = x / 10_000;
  if (Math.abs(man) < 100) return `${(Math.round(man * 10) / 10).toLocaleString("ko-KR")}만`;
  return `${Math.round(man).toLocaleString("ko-KR")}만`;
}
