// 세무관리(SUPER_ADMIN /admin/tax) 공용 상수·계산 유틸
// K 라이브 박스는 통신판매중개업자 — 매출은 셀러 대상 중개수수료(공급가액)만 해당.
// 수수료율은 셀러마다 다르므로 SellerProfile.commissionRate(%)를 그대로 사용한다.
// 소비자 결제금 전체는 셀러 정산채무이며 K 라이브 박스 매출이 아니다.

export const DEFAULT_COMMISSION_RATE = 5; // SellerProfile.commissionRate 기본값(%)과 동일 — 조회 실패 시 폴백
export const TAX_VAT_RATE = 0.1; // 수수료 VAT (공급가액의 10%, 과세유형 무관 고정)

/** 확정 판매액 × 셀러별 수수료율(%) → 수수료(공급가액/VAT/합계) 계산. 원 단위 반올림. */
export function calcCommission(confirmedAmount: number, commissionRatePercent: number = DEFAULT_COMMISSION_RATE) {
  const supplyAmount = Math.round(confirmedAmount * (commissionRatePercent / 100));
  const vatAmount = Math.round(supplyAmount * TAX_VAT_RATE);
  const totalAmount = supplyAmount + vatAmount;
  return { supplyAmount, vatAmount, totalAmount };
}

export const NON_BUSINESS_MONTHLY_THRESHOLD = 2_000_000; // 월 200만원
export const NON_BUSINESS_ANNUAL_THRESHOLD = 24_000_000; // 연 2,400만원

export const TAX_TYPE_LABELS: Record<string, string> = {
  GENERAL: "일반과세자",
  SIMPLIFIED: "간이과세자",
  EXEMPT: "면세사업자",
  INDIVIDUAL: "비사업자",
};

export const TAX_TYPE_TOOLTIPS: Record<string, string> = {
  GENERAL: "연 매출 8,000만원 이상. 수수료 세금계산서를 발행합니다.",
  SIMPLIFIED: "연 매출 8,000만원 미만. 영수증 발급 가능.",
  EXEMPT: "면세 재화 판매자. 수수료에는 부가세가 부과됩니다(중개 용역은 과세).",
  INDIVIDUAL: "비사업자. 연 2,400만원 초과 시 사업자등록 필요. 3.3% 원천징수 적용 불가.",
};

// 세금계산서 발행 대상(증빙 발행 의무가 있는 유형) — 비사업자는 발행 불가
export const INVOICE_ELIGIBLE_TAX_TYPES = ["GENERAL", "SIMPLIFIED", "EXEMPT"];

export interface SellerPeriodAggregate {
  sellerId: string;
  commissionRate: number; // 이 셀러의 수수료율(%) — SellerProfile.commissionRate
  totalPaid: number; // 총 결제금액
  cancelAmount: number; // 취소/환불
  confirmedAmount: number; // 확정 판매액
  supplyAmount: number; // 수수료 공급가액
  vatAmount: number; // 수수료 VAT
  feeTotal: number; // 수수료 합계
  settleable: number; // 정산가능액
  paidOut: number; // 기출금액
  unpaidBalance: number; // 미출금 잔액(정산채무)
}

export interface TaxCancelEvent {
  kind: "주문" | "주문서";
  sellerId: string;
  label: string;
  at: Date;
  amount: number;
}

/**
 * 기간 안에 환불이 끝난 내역(전액·부분). 결제한 달과 상관없이 환불한 날에 잡는다.
 * 전액 환불된 주문은 paymentStatus 가 REFUNDED 로 바뀌므로 COMPLETED 만 보면 안 된다.
 */
export async function getCancelEvents(
  prisma: any,
  { start, end, sellerId }: { start: Date; end: Date; sellerId?: string }
): Promise<TaxCancelEvent[]> {
  const sellerWhere = sellerId ? { sellerId } : {};
  const inRange = (d: Date) => d >= start && d < end;
  const [orders, socials, partials] = await Promise.all([
    // refundedAt 은 마지막 환불 시각이다. 여러 번 나눠 환불했으면 앞선 환불은 pgAuthData.cancels 에 남는다.
    prisma.order.findMany({
      where: { ...sellerWhere, paidAt: { not: null }, paymentStatus: { in: ["COMPLETED", "REFUNDED"] }, refundedAt: { gte: start } },
      select: { sellerId: true, orderNumber: true, finalAmount: true, partialCancelAmount: true, paymentStatus: true, refundedAt: true, pgAuthData: true },
    }),
    // 결제하지 않고 취소한 주문서는 환불한 돈이 없다(paidAt 없음).
    prisma.socialOrder.findMany({
      where: { ...sellerWhere, paidAt: { not: null }, cancelledAt: { gte: start, lt: end } },
      select: { sellerId: true, title: true, cancelAmount: true, cancelledAt: true },
    }),
    // 카드 주문서 부분취소 — cancelledAt 은 전액취소 때만 찍히므로 승인된 요청(processedAt)으로 센다.
    prisma.partialCancelRequest.findMany({
      where: { ...sellerWhere, status: "APPROVED", socialOrderId: { not: null }, processedAt: { gte: start, lt: end } },
      select: { sellerId: true, amount: true, processedAt: true, socialOrder: { select: { title: true } } },
    }),
  ]);
  const events: TaxCancelEvent[] = [];
  for (const o of orders) {
    const add = (at: Date, amount: number) => {
      if (amount > 0 && inRange(at)) events.push({ kind: "주문", sellerId: o.sellerId, label: o.orderNumber, at, amount });
    };
    let left = Number((o.paymentStatus === "REFUNDED" ? o.finalAmount : o.partialCancelAmount) || 0);
    let history: { at?: string; ccAmt?: number }[] = [];
    try {
      const saved = JSON.parse(o.pgAuthData || "{}")?.cancels;
      if (Array.isArray(saved)) history = saved;
    } catch {}
    for (const h of history) {
      const at = new Date(h?.at ?? "");
      const amount = Math.min(left, Number(h?.ccAmt) || 0);
      if (Number.isNaN(at.getTime()) || amount <= 0) continue;
      left -= amount;
      add(at, amount);
    }
    add(o.refundedAt, left);
  }
  for (const s of socials) {
    const amount = Number(s.cancelAmount || 0);
    if (amount > 0) events.push({ kind: "주문서", sellerId: s.sellerId, label: s.title || "주문서", at: s.cancelledAt, amount });
  }
  for (const p of partials) {
    const amount = Number(p.amount || 0);
    if (amount > 0) events.push({ kind: "주문서", sellerId: p.sellerId, label: `${p.socialOrder?.title || "주문서"} (부분취소)`, at: p.processedAt, amount });
  }
  return events.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/**
 * 기간 내 셀러별 결제/취소 집계. sellerId를 주면 해당 셀러만, 없으면 전체 셀러를 그룹으로 집계한다.
 * 원시 Order/SocialOrder에서 직접 집계하며 기존 Settlement 로직은 건드리지 않는다(세무 보조자료 전용, 단순화된 5%/10% 기준).
 */
export async function getSellerPeriodAggregates(
  prisma: any,
  { start, end, sellerId }: { start: Date; end: Date; sellerId?: string }
): Promise<Map<string, SellerPeriodAggregate>> {
  const map = new Map<string, SellerPeriodAggregate>();
  const ensure = (id: string) => {
    let v = map.get(id);
    if (!v) {
      v = {
        sellerId: id,
        commissionRate: DEFAULT_COMMISSION_RATE,
        totalPaid: 0,
        cancelAmount: 0,
        confirmedAmount: 0,
        supplyAmount: 0,
        vatAmount: 0,
        feeTotal: 0,
        settleable: 0,
        paidOut: 0,
        unpaidBalance: 0,
      };
      map.set(id, v);
    }
    return v;
  };

  const sellerWhere = sellerId ? { sellerId } : {};

  // 결제는 결제한 날에 전부 잡고(나중에 환불했어도), 환불은 환불한 날에 뺀다.
  // 환불된 주문을 결제 쪽에서 빼 버리면 이미 신고한 달의 금액이 바뀌거나 환불액이 두 번 빠진다.
  const [orders, socialOrders, cancels, payouts] = await Promise.all([
    prisma.order.findMany({
      where: { ...sellerWhere, paymentStatus: { in: ["COMPLETED", "REFUNDED"] }, paidAt: { gte: start, lt: end } },
      select: { sellerId: true, finalAmount: true },
    }),
    prisma.socialOrder.findMany({
      where: { ...sellerWhere, paymentStatus: { in: ["PAID", "REFUNDED", "CANCELLED"] }, paidAt: { gte: start, lt: end } },
      select: { sellerId: true, amount: true },
    }),
    getCancelEvents(prisma, { start, end, sellerId }),
    prisma.payoutRequest.findMany({
      where: { ...sellerWhere, status: "PAID", processedAt: { gte: start, lt: end } },
      select: { sellerId: true, amount: true },
    }),
  ]);

  for (const o of orders) ensure(o.sellerId).totalPaid += Number(o.finalAmount || 0);
  for (const s of socialOrders) ensure(s.sellerId).totalPaid += Number(s.amount || 0);
  for (const c of cancels) ensure(c.sellerId).cancelAmount += c.amount;
  for (const p of payouts) ensure(p.sellerId).paidOut += Number(p.amount || 0);

  // 셀러별 수수료율(%) — SellerProfile.commissionRate. 고정 5%가 아니라 셀러마다 다를 수 있다.
  const sellerIds = [...map.keys()];
  if (sellerIds.length > 0) {
    const rateRows = await prisma.sellerProfile.findMany({
      where: { id: { in: sellerIds } },
      select: { id: true, commissionRate: true },
    });
    const rateMap = new Map<string, number>(rateRows.map((r: any) => [r.id, Number(r.commissionRate)]));
    for (const v of map.values()) {
      v.commissionRate = rateMap.get(v.sellerId) ?? DEFAULT_COMMISSION_RATE;
    }
  }

  for (const v of map.values()) {
    v.confirmedAmount = Math.max(0, v.totalPaid - v.cancelAmount);
    const { supplyAmount, vatAmount, totalAmount } = calcCommission(v.confirmedAmount, v.commissionRate);
    v.supplyAmount = supplyAmount;
    v.vatAmount = vatAmount;
    v.feeTotal = totalAmount;
    v.settleable = v.confirmedAmount - totalAmount;
    v.unpaidBalance = v.settleable - v.paidOut;
  }

  return map;
}

export function yearMonthRange(yearMonth: string): { start: Date; end: Date } {
  const [y, m] = yearMonth.split("-").map(Number);
  const start = new Date(y, m - 1, 1);
  const end = new Date(y, m, 1);
  return { start, end };
}

export function yearRange(year: number): { start: Date; end: Date } {
  return { start: new Date(year, 0, 1), end: new Date(year + 1, 0, 1) };
}

// 부가세 과세기간
export const VAT_PERIODS = [
  { key: "1_PRELIM", label: "1기 예정", monthStart: 1, monthEnd: 3 },
  { key: "1_FINAL", label: "1기 확정", monthStart: 1, monthEnd: 6 },
  { key: "2_PRELIM", label: "2기 예정", monthStart: 7, monthEnd: 9 },
  { key: "2_FINAL", label: "2기 확정", monthStart: 7, monthEnd: 12 },
] as const;

export function vatPeriodRange(year: number, periodKey: string): { start: Date; end: Date } {
  const p = VAT_PERIODS.find((x) => x.key === periodKey) || VAT_PERIODS[0];
  return { start: new Date(year, p.monthStart - 1, 1), end: new Date(year, p.monthEnd, 1) };
}

// ─────────────────────────────────────────────
// 세무 캘린더 — D-Day 계산
// ─────────────────────────────────────────────

export interface TaxCalendarEventDef {
  key: string;
  label: string;
  description: string;
  submitTo: string;
  recur: "MONTHLY_10" | "YEARLY" | "QUARTERLY_PLUS_14";
  month?: number; // YEARLY 전용 (1~12)
  day?: number; // YEARLY 전용
}

export const TAX_CALENDAR_EVENTS: TaxCalendarEventDef[] = [
  {
    key: "VAT_MONTHLY_INVOICE",
    label: "수수료 세금계산서 발행",
    description: "전월 확정 판매분 수수료에 대한 세금계산서를 매월 10일까지 발행해야 합니다.",
    submitTo: "홈택스",
    recur: "MONTHLY_10",
  },
  {
    key: "VAT_1ST_PRELIM",
    label: "부가세 1기 예정신고",
    description: "1~3월 귀속분 부가가치세 예정신고·납부 기한입니다.",
    submitTo: "홈택스/세무사",
    recur: "YEARLY",
    month: 4,
    day: 25,
  },
  {
    key: "VAT_1ST_FINAL",
    label: "부가세 1기 확정신고",
    description: "1~6월 귀속분 부가가치세 확정신고·납부 기한입니다.",
    submitTo: "홈택스/세무사",
    recur: "YEARLY",
    month: 7,
    day: 25,
  },
  {
    key: "VAT_2ND_PRELIM",
    label: "부가세 2기 예정신고",
    description: "7~9월 귀속분 부가가치세 예정신고·납부 기한입니다.",
    submitTo: "홈택스/세무사",
    recur: "YEARLY",
    month: 10,
    day: 25,
  },
  {
    key: "VAT_2ND_FINAL",
    label: "부가세 2기 확정신고",
    description: "7~12월 귀속분 부가가치세 확정신고·납부 기한입니다.",
    submitTo: "홈택스/세무사",
    recur: "YEARLY",
    month: 1,
    day: 25,
  },
  {
    key: "PAYMENT_STMT",
    label: "지급명세서 제출",
    description: "전년도 셀러 지급총액에 대한 지급명세서 제출 기한입니다. 미제출 시 지급금액의 1% 가산세.",
    submitTo: "홈택스",
    recur: "YEARLY",
    month: 2,
    day: 28,
  },
  {
    key: "CORP_TAX",
    label: "법인세 신고",
    description: "전 사업연도 법인세 신고·납부 기한입니다.",
    submitTo: "홈택스/세무사",
    recur: "YEARLY",
    month: 3,
    day: 31,
  },
  {
    key: "QUARTERLY_ACCOUNTANT",
    label: "세무기장 자료 세무사 제출",
    description: "분기 종료 후 2주 이내 담당 세무사에게 기장 자료를 제출해야 합니다.",
    submitTo: "담당 세무사",
    recur: "QUARTERLY_PLUS_14",
  },
];

function endOfMonth(year: number, month1to12: number): Date {
  // month1to12 다음달 1일 - 1일 = 해당 월 마지막날
  return new Date(year, month1to12, 0);
}

/** 오늘(today) 기준 다음 도래하는 마감일과, 그 마감일이 속하는 "귀속 연도"를 계산한다. */
export function nextOccurrence(def: TaxCalendarEventDef, now: Date): { due: Date; year: number } {
  const y = now.getFullYear();
  const today = new Date(y, now.getMonth(), now.getDate()); // 마감일 당일은 D-Day 로 보인다

  if (def.recur === "MONTHLY_10") {
    const thisMonth10 = new Date(y, today.getMonth(), 10);
    if (today <= thisMonth10) return { due: thisMonth10, year: y };
    const next = new Date(y, today.getMonth() + 1, 10);
    return { due: next, year: next.getFullYear() };
  }

  if (def.recur === "YEARLY") {
    const month = (def.month ?? 1) - 1;
    const day = def.day ?? 28;
    // 2월처럼 달마다 말일이 다른 이벤트는 day를 "말일"로 취급
    const due = def.key === "PAYMENT_STMT" ? endOfMonth(y, def.month ?? 2) : new Date(y, month, day);
    if (today <= due) return { due, year: y };
    const nextDue =
      def.key === "PAYMENT_STMT" ? endOfMonth(y + 1, def.month ?? 2) : new Date(y + 1, month, day);
    return { due: nextDue, year: y + 1 };
  }

  // QUARTERLY_PLUS_14
  const quarterEndMonths = [3, 6, 9, 12];
  for (const qm of quarterEndMonths) {
    const qEnd = endOfMonth(y, qm);
    const due = new Date(qEnd.getFullYear(), qEnd.getMonth(), qEnd.getDate() + 14);
    if (today <= due) return { due, year: y };
  }
  const qEnd = endOfMonth(y + 1, 3);
  const due = new Date(qEnd.getFullYear(), qEnd.getMonth(), qEnd.getDate() + 14);
  return { due, year: y + 1 };
}

export function dDayNumber(due: Date, today: Date): number {
  const d0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const d1 = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  return Math.round((d1.getTime() - d0.getTime()) / 86400000);
}

export function dDayLevel(days: number): "danger" | "warning" | "ok" {
  if (days <= 7) return "danger";
  if (days <= 30) return "warning";
  return "ok";
}
