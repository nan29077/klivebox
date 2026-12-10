/**
 * 정산 확정 시각 = 정산일 낮 12시(KST) 검사 (2026-11-19 대표 결정)
 *
 *   cd app && npx tsx ../scripts/tests/settlement-noon-release.test.ts
 *   (서버 시계가 달라도 같은 결과인지 보려면 TZ=UTC / TZ=Asia/Seoul / TZ=America/Los_Angeles 로 각각 실행)
 *
 * - 결제일(한국 날짜) 다음 날부터 영업일 5일째가 정산일
 * - 정산일 0시~12시 전: "오늘 정산확정"(releasePending) — 출금 가능 금액에는 아직 안 들어감
 * - 정산일 12시 이후: 출금 가능
 */

import * as fs from "fs";
import * as path from "path";
import {
  getKstSettlementDate,
  isSettlementReleased,
  isSettlementReleasePending,
  settlementReleaseAt,
  kstTodayYmd,
  kstCalendarDay,
  toYmd,
} from "../../app/src/lib/businessDays";
import { deficitCoverage } from "../../app/src/lib/cancelSettlementImpact";
import { monthSettleDate, settleDateOf } from "../../app/src/lib/settleRuleShared";

const APP = path.resolve(__dirname, "../../app");
const read = (p: string) => fs.readFileSync(path.join(APP, p), "utf-8");

let pass = 0, fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++; else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}
function eq(label: string, a: unknown, b: unknown) {
  ok(label, JSON.stringify(a) === JSON.stringify(b), `받은 값 ${JSON.stringify(a)} / 기대 ${JSON.stringify(b)}`);
}

// 한국 시간 "YYYY-MM-DD HH:mm" → 절대 시각
const kst = (s: string) => new Date(s.replace(" ", "T") + ":00+09:00");
const D = 5;
const settleYmd = (sale: string) => toYmd(getKstSettlementDate(kst(sale), D));

function main() {
  console.log(`서버 시간대 TZ=${process.env.TZ ?? "(기본)"} / offset=${-new Date().getTimezoneOffset()}분`);

  // ── 1. 정산일 계산 (영업일 D+5, 한국 날짜 기준) ──
  eq("11/12(목) 결제 → 11/19", settleYmd("2026-11-12 14:00"), "2026-11-19");
  eq("11/13(금) 결제 → 11/20", settleYmd("2026-11-13 10:00"), "2026-11-20");
  eq("11/14(토) 결제 → 11/20", settleYmd("2026-11-14 10:00"), "2026-11-20");
  eq("11/15(일) 결제 → 11/20", settleYmd("2026-11-15 22:00"), "2026-11-20");
  eq("11/12 23:59 결제 → 11/19", settleYmd("2026-11-12 23:59"), "2026-11-19");
  // 서버가 UTC 면 예전 코드는 새벽 결제를 전날로 계산했다 → 이제 한국 날짜 그대로
  eq("11/13 00:30 결제(새벽) → 11/13 결제로 계산 → 11/20", settleYmd("2026-11-13 00:30"), "2026-11-20");
  eq("11/13 08:59 결제(새벽) → 11/20", settleYmd("2026-11-13 08:59"), "2026-11-20");
  eq("새벽 결제의 판매일(한국 날짜)", toYmd(kstCalendarDay(kst("2026-11-13 00:30"))), "2026-11-13");
  eq("성탄절 끼면 12/23 결제 → 12/31", settleYmd("2026-12-23 12:00"), "2026-12-31");
  eq("설 연휴(2/16~18) 끼면 2/13 결제 → 2/25", settleYmd("2026-02-13 12:00"), "2026-02-25");
  eq("연말 넘어감 12/30 결제 → 2027-01-07", settleYmd("2026-12-30 12:00"), "2027-01-07");

  // ── 2. 확정 시각 = 정산일 12:00 KST ──
  const sd = getKstSettlementDate(kst("2026-11-12 14:00"), D); // 11/19
  eq("확정 시각 절대값", settlementReleaseAt(sd).toISOString(), "2026-11-19T03:00:00.000Z");
  const at = (t: string) => ({
    released: isSettlementReleased(sd, kst(t)),
    pending: isSettlementReleasePending(sd, kst(t)),
  });
  eq("11/18 23:59 → 정산 예정", at("2026-11-18 23:59"), { released: false, pending: false });
  eq("11/19 00:00 → 오늘 정산확정(출금 불가)", at("2026-11-19 00:00"), { released: false, pending: true });
  eq("11/19 09:00 → 오늘 정산확정(출금 불가)", at("2026-11-19 09:00"), { released: false, pending: true });
  eq("11/19 11:59 → 오늘 정산확정(출금 불가)", at("2026-11-19 11:59"), { released: false, pending: true });
  eq("11/19 12:00 → 출금 가능", at("2026-11-19 12:00"), { released: true, pending: false });
  eq("11/19 23:59 → 출금 가능", at("2026-11-19 23:59"), { released: true, pending: false });
  eq("11/25 → 출금 가능(지난 건)", at("2026-11-25 08:00"), { released: true, pending: false });
  ok("11:59:59.999 는 아직", !isSettlementReleased(sd, new Date(Date.UTC(2026, 10, 19, 2, 59, 59, 999))));
  eq("오늘 날짜(한국) — UTC 로 전날 밤 15:30", kstTodayYmd(new Date("2026-11-18T15:30:00Z")), "2026-11-19");

  // ── 3. 셀러 요약 시뮬레이션 (settlement.ts 와 같은 분류 규칙) ──
  type O = { sale: string; amount: number; cancelPending?: boolean };
  function summarize(orders: O[], now: Date, paid = 0, inProgress = 0) {
    let available = 0, scheduled = 0, releasePending = 0, cancel = 0;
    for (const o of orders) {
      const s = getKstSettlementDate(kst(o.sale), D);
      const av = !o.cancelPending && isSettlementReleased(s, now);
      const rp = !o.cancelPending && !av && isSettlementReleasePending(s, now);
      if (o.cancelPending) cancel += o.amount;
      else if (av) available += o.amount;
      else { scheduled += o.amount; if (rp) releasePending += o.amount; }
    }
    const withdrawable = Math.max(0, available - paid - inProgress);
    const carryOverDeficit = Math.max(0, paid + inProgress - available);
    // SellerSettlementClient 표시 계산
    const scheduledDisplay = Math.max(0, scheduled - releasePending);
    const todayReleaseNet = Math.max(0, releasePending - carryOverDeficit);
    return { available, scheduled, releasePending, cancel, withdrawable, carryOverDeficit, scheduledDisplay, todayReleaseNet };
  }
  const orders: O[] = [
    { sale: "2026-11-10 10:00", amount: 50_000 },  // 11/17 확정 (지난 건)
    { sale: "2026-11-12 14:00", amount: 100_000 }, // 11/19 확정 (오늘)
    { sale: "2026-11-13 00:30", amount: 30_000 },  // 11/20
    { sale: "2026-11-14 10:00", amount: 20_000 },  // 11/20
    { sale: "2026-11-12 16:00", amount: 7_000, cancelPending: true }, // 취소 진행중
  ];
  const before = summarize(orders, kst("2026-11-19 11:59"));
  eq("11:59 출금 가능 = 지난 건만", before.withdrawable, 50_000);
  eq("11:59 오늘 정산확정 금액", before.todayReleaseNet, 100_000);
  eq("11:59 정산 예정(표시) = 내일 건", before.scheduledDisplay, 50_000);
  eq("11:59 정산 예정(서버 합계, 오늘 건 포함)", before.scheduled, 150_000);
  eq("11:59 취소 진행중은 따로", before.cancel, 7_000);
  const after = summarize(orders, kst("2026-11-19 12:00"));
  eq("12:00 출금 가능 = 지난 건 + 오늘 건", after.withdrawable, 150_000);
  eq("12:00 오늘 정산확정 안내 사라짐", after.todayReleaseNet, 0);
  eq("12:00 정산 예정 = 내일 건", after.scheduledDisplay, 50_000);
  ok("돈 합계 보존 (11:59)", before.available + before.scheduled + before.cancel === 207_000);
  ok("돈 합계 보존 (12:00)", after.available + after.scheduled + after.cancel === 207_000);
  const midnight = summarize(orders, kst("2026-11-20 00:00"));
  eq("다음날 0시: 11/20 건이 오늘 정산확정으로", midnight.todayReleaseNet, 50_000);
  eq("다음날 0시: 출금 가능은 그대로", midnight.withdrawable, 150_000);

  // 출금 진행 중 + 취소로 부족분이 생긴 경우 — 오늘 12시 금액에서 먼저 빠진다
  const def = summarize(orders, kst("2026-11-19 11:00"), 0, 80_000); // 지난 건 5만 < 진행중 8만
  eq("부족분 3만 → 오늘 확정 10만 중 7만만 안내", def.todayReleaseNet, 70_000);
  eq("부족분 → 출금 가능 0", def.withdrawable, 0);
  const defNoon = summarize(orders, kst("2026-11-19 12:00"), 0, 80_000);
  eq("12시가 되면 출금 가능 = 15만 − 8만", defNoon.withdrawable, 70_000);
  // 관리자 지급 검증(정산 예정에서 부족분 메우기)이 12시 전후로 같은 결론인지
  const covBefore = deficitCoverage({ availableTotal: def.available, scheduledTotal: def.scheduled, reservedAmount: 0, inProgressAmount: 80_000 });
  eq("12시 전: 부족분을 정산 예정(오늘 건 포함)으로 메움", covBefore.uncovered, 0);

  // ── 4. 회원별 영업일·월 정산 규칙 ──
  const sale = kst("2026-11-14 22:00");
  const monthly = settleDateOf(kst("2026-01-15 15:00"), { mode: "MONTHLY", value: 31 });
  eq("결제 후 0영업일은 결제일", toYmd(settleDateOf(sale, { mode: "BIZ_DAYS", value: 0 })), "2026-11-14");
  eq("회원별 영업일도 주말을 건너뜀", toYmd(settleDateOf(sale, { mode: "BIZ_DAYS", value: 2 })), "2026-11-17");
  eq("월 정산 31일이 없는 달은 말일", toYmd(monthly), "2026-02-28");
  eq("월 정산도 한국 시간 낮 12시에 확정", settlementReleaseAt(monthly).toISOString(), "2026-02-28T03:00:00.000Z");
  eq("월 수수료의 영업일 정산은 말일 기준", toYmd(monthSettleDate("2026-11", { mode: "BIZ_DAYS", value: 2 })), "2026-12-02");

  // ── 5. 코드 연결 확인 (빠뜨린 곳 없는지) ──
  const settle = read("src/lib/settlement.ts");
  ok("settlement.ts: 옛 0시 비교 제거", !/settlementDate\.getTime\(\)\s*<=\s*today/.test(settle));
  ok("settlement.ts: 12시 확정 4곳(셀러 3 + 공급자 1)", (settle.match(/isSettlementReleased\(settlementDate, now\)/g) || []).length === 4);
  ok("settlement.ts: 셀러·파트너 규칙을 정산일에 적용", settle.includes('resolveSettleRule("SELLER", sellerId)') && settle.includes('resolveSettleRule("PARTNER", opts.recipientId)') && settle.includes("settleDateOf(d, settle.rule)") && settle.includes("settleDateOf(d, partnerSettle.rule)"));
  ok("settlement.ts: 옛 getSettlementDate 미사용", !/\bgetSettlementDate\(/.test(settle));
  for (const p of [
    "src/app/(dashboard)/admin/brand-settlements/page.tsx",
    "src/app/(dashboard)/admin/brands/page.tsx",
    "src/app/(dashboard)/admin/middle-admins/page.tsx",
  ]) {
    const s = read(p);
    ok(`${p}: 12시 확정`, s.includes("isSettlementReleased(settlementDate, now)"));
    ok(`${p}: 옛 비교 제거`, !/getTime\(\)\s*<=\s*today\.getTime/.test(s) && !/\bgetSettlementDate\(/.test(s));
  }
  const client = read("src/components/seller/SellerSettlementClient.tsx");
  ok("셀러 화면 문구", client.includes("낮 12시 이후 출금 신청이 가능해요"));
  ok("브랜드·중간관리자(readOnly)에는 문구 없음", client.includes("const isReleasePending = (o: SettlementOrder) => !readOnly && !!o.releasePending"));
  ok("셀러 대시보드 문구", read("src/app/(dashboard)/seller/page.tsx").includes("낮 12시 이후 출금 가능"));
  const payout = read("src/app/api/seller/payouts/route.ts");
  ok("출금 신청 서버 검증은 withdrawableAmount 기준(12시 전 금액 제외)", payout.includes("summary.withdrawableAmount"));

  console.log("──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}`);
  if (fail > 0) process.exit(1);
}

main();
