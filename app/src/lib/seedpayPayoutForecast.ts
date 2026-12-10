// 시드페이(지급대행) 입금 예정 금액 추정 — 최고관리자 수동이체(지급대행 확인) 화면용.
//
// 시드페이로 결제된 카드 매출은 시드페이가 결제일 다음 영업일(D+1)에
// 수수료를 떼고 K 라이브 박스 계좌로 입금(지급대행)한다.
//   영업일 = 토·일·공휴일 제외. 예) 금·토·일 결제 → 월요일 입금,
//   수요일이 공휴일이면 화·수 결제 → 목요일 입금.
// 시드페이에서 정산 내역을 받아오는 API 는 아직 연동되어 있지 않으므로,
// 우리 DB 의 결제 기록으로 "언제 얼마가 들어올지" 를 계산해 보여 준다.
//
//  - 대상: 일반 주문(Order.pgProvider = "seedpay", 결제완료)
//          + 카드 주문서(SocialOrder.orderType = CARD, 결제완료, pgProvider 가 비었거나 SEEDPAY)
//  - 금액: 실결제액(부분취소 누적액 차감). 전액취소 확정 건은 제외.
//  - 입금 예정일: 결제일(서울 기준) + 영업일 N일 (토·일·공휴일 제외)
//  - 입금 예정액: 실결제액 − 시드페이 수수료(수수료율 %, 부가세 포함 실효율)
//
// ★ 추정치다. 실제 입금액은 시드페이 정산 내역과 다를 수 있다
//   (결제 후 취소분은 시드페이가 다음 정산에서 상계하는 등).
// prisma 를 사용하므로 서버에서만 호출할 것.

import { prisma } from "@/lib/prisma";
import { addBusinessDays, toYmd } from "@/lib/businessDays";
import { getSettingsMap } from "@/lib/settings";
import { cardOrderNetAmount, orderNetAmount } from "@/lib/shopOrderSettlement";
import { PG_FEE_RATE } from "@/lib/revenue";

export const SEEDPAY_SETTLE_DAYS_KEY = "seedpay.settleBusinessDays";
export const SEEDPAY_FEE_RATE_KEY = "seedpay.feeRate";
export const DEFAULT_SEEDPAY_SETTLE_DAYS = 1; // 시드페이 계약: 영업일 D+1
export const DEFAULT_SEEDPAY_FEE_RATE = PG_FEE_RATE; // 2.86%

// 화면에 보여 줄 범위: 지난 PAST_DAYS 일 이후의 입금 예정일 (미래는 전부)
const PAST_DAYS = 7;
// 결제일 조회 범위 — 영업일 N일 + 연휴를 감안해 넉넉히
const LOOKBACK_DAYS = 45;

// 결제일 하루치
export interface SeedpayForecastSale {
  date: string; // 결제일 YYYY-MM-DD
  count: number; // 결제 건수
  grossAmount: number; // 결제금액(실결제액) 합계
  feeAmount: number; // 수수료
  netAmount: number; // 입금 예정액
}

// 입금 예정일 하루치 (여러 결제일이 묶일 수 있다 — 예: 금·토·일 → 월)
export interface SeedpayForecastDay {
  date: string; // 입금 예정일 YYYY-MM-DD
  count: number;
  grossAmount: number;
  feeAmount: number;
  netAmount: number;
  sales: SeedpayForecastSale[]; // 결제일 오름차순
}

export interface SeedpayForecast {
  settleDays: number;
  feeRate: number;
  today: string;
  todayNet: number; // 오늘 입금 예정
  upcomingNet: number; // 내일 이후 입금 예정 합계 (아직 안 들어온 돈)
  upcomingCount: number;
  days: SeedpayForecastDay[]; // 날짜 오름차순, 7일 전 ~ 마지막 예정일
}

const seoulYmd = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);

// "YYYY-MM-DD" → 그 날짜의 로컬 0시 Date (businessDays 유틸이 로컬 날짜 기준이므로 맞춰 준다)
const ymdToLocal = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d);
};

const shiftYmd = (ymd: string, days: number) => {
  const d = ymdToLocal(ymd);
  d.setDate(d.getDate() + days);
  return toYmd(d);
};

export async function getSeedpayForecastSettings(): Promise<{ settleDays: number; feeRate: number }> {
  const map = await getSettingsMap();
  const days = parseInt(map[SEEDPAY_SETTLE_DAYS_KEY] ?? "", 10);
  const rate = parseFloat(map[SEEDPAY_FEE_RATE_KEY] ?? "");
  return {
    settleDays: Number.isFinite(days) && days >= 0 && days <= 60 ? days : DEFAULT_SEEDPAY_SETTLE_DAYS,
    feeRate: Number.isFinite(rate) && rate >= 0 && rate < 100 ? rate : DEFAULT_SEEDPAY_FEE_RATE,
  };
}

export async function getSeedpayForecast(now: Date = new Date()): Promise<SeedpayForecast> {
  const { settleDays, feeRate } = await getSeedpayForecastSettings();
  const today = seoulYmd(now);
  const since = new Date(`${shiftYmd(today, -LOOKBACK_DAYS)}T00:00:00+09:00`);

  const [orders, cardForms] = await Promise.all([
    prisma.order.findMany({
      where: {
        pgProvider: "seedpay",
        paymentStatus: "COMPLETED",
        status: { notIn: ["CANCELLED", "REFUNDED"] },
        paidAt: { gte: since },
      },
      select: { finalAmount: true, partialCancelAmount: true, paidAt: true },
    }),
    prisma.socialOrder
      .findMany({
        where: {
          orderType: "CARD",
          paymentStatus: "PAID",
          paidAt: { gte: since },
          AND: [
            { OR: [{ pgProvider: null }, { pgProvider: "SEEDPAY" }] },
            { OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] },
          ],
        },
        select: { amount: true, partialCancelledAmount: true, paidAt: true },
      })
      .catch((e: unknown) => {
        console.error("[seedpayForecast] 주문서 조회 오류:", (e as Error)?.message ?? String(e));
        return [] as { amount: unknown; partialCancelledAmount: unknown; paidAt: Date | null }[];
      }),
  ]);

  // 결제일(서울)별 합계
  const bySale = new Map<string, { count: number; gross: number }>();
  const add = (paidAt: Date | null, amount: number) => {
    if (!paidAt || amount <= 0) return;
    const k = seoulYmd(paidAt);
    const cur = bySale.get(k) ?? { count: 0, gross: 0 };
    cur.count += 1;
    cur.gross += amount;
    bySale.set(k, cur);
  };
  for (const o of orders) add(o.paidAt, orderNetAmount(o));
  for (const f of cardForms) add(f.paidAt, cardOrderNetAmount(f));

  // 결제일 → 입금 예정일로 묶기. 수수료는 결제일 단위로 계산해 합친다(표의 행 합계와 일치).
  const byDeposit = new Map<string, SeedpayForecastDay>();
  for (const [saleYmd, v] of bySale) {
    const depositYmd = toYmd(addBusinessDays(ymdToLocal(saleYmd), settleDays));
    const fee = Math.round((v.gross * feeRate) / 100);
    const sale: SeedpayForecastSale = {
      date: saleYmd,
      count: v.count,
      grossAmount: v.gross,
      feeAmount: fee,
      netAmount: v.gross - fee,
    };
    const cur =
      byDeposit.get(depositYmd) ??
      { date: depositYmd, count: 0, grossAmount: 0, feeAmount: 0, netAmount: 0, sales: [] };
    cur.count += sale.count;
    cur.grossAmount += sale.grossAmount;
    cur.feeAmount += sale.feeAmount;
    cur.netAmount += sale.netAmount;
    cur.sales.push(sale);
    byDeposit.set(depositYmd, cur);
  }
  for (const d of byDeposit.values()) d.sales.sort((a, b) => a.date.localeCompare(b.date));

  const from = shiftYmd(today, -PAST_DAYS);
  const days = [...byDeposit.values()]
    .filter((d) => d.date >= from)
    .sort((a, b) => a.date.localeCompare(b.date));

  let todayNet = 0;
  let upcomingNet = 0;
  let upcomingCount = 0;
  for (const d of days) {
    if (d.date === today) todayNet += d.netAmount;
    else if (d.date > today) {
      upcomingNet += d.netAmount;
      upcomingCount += d.count;
    }
  }

  return {
    settleDays,
    feeRate,
    today,
    todayNet,
    upcomingNet,
    upcomingCount,
    days,
  };
}
