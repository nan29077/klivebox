/**
 * 취소·부분취소가 셀러 정산(출금)에 주는 영향 계산 — 순수 함수 모음.
 *
 * 배경 (2026-11-16 천송이쇼핑):
 *   셀러가 출금 가능 금액을 전액 출금 신청한 뒤 취소가 들어오면, 정산 가능액이 줄어
 *   "이미 신청(또는 지급)한 금액 > 정산 가능액" 인 부족분(carryOverDeficit)이 생긴다.
 *   예전에는 관리자 지급 단계에서 정산 가능액만 보고 막아 버려 출금이 묶였다.
 *
 * 원칙 (사용자 확정):
 *   - 취소는 막지 않는다(구매자 환불이 우선). 대신 셀러·관리자에게 부족분을 안내한다.
 *   - 부족분은 '정산 예정 금액'(정산일 전 매출)에서 먼저 차감한다.
 *     → 이미 들어간 출금 신청은 정산 예정 금액으로 메울 수 있으면 그대로 지급한다.
 *       (정산 예정은 아직 PG 에서 입금 전인 돈이라, 그만큼은 회사가 먼저 지급하는 셈 — 감수하기로 함)
 *   - 정산 예정 금액으로도 모자라면 지금처럼 지급을 막는다.
 *
 * prisma·React 를 import 하지 않는다 (서버·화면·테스트 공용).
 */

import { feeMultiplier } from "@/lib/utils";

/** 정산 요약 중 계산에 필요한 값 (SellerSettlementSummary 의 부분집합) */
export interface SettlementPosition {
  /** 정산일이 지난 확정 정산액 (수기 조정 포함) */
  availableTotal: number;
  /** 정산일 전 정산 예정액 (취소 진행중 제외) */
  scheduledTotal: number;
  /** 지급 완료(PAID) 출금 합계 */
  reservedAmount: number;
  /** 진행중(REQUESTED/APPROVED) 출금 합계 */
  inProgressAmount: number;
}

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

/**
 * 출금 여유분(부호 유지) = 정산 가능액 − 지급완료 − 진행중.
 * 음수면 그만큼 부족분이다. (withdrawableAmount 는 이 값을 0 에서 자른 것)
 */
export function settlementHeadroom(p: SettlementPosition): number {
  return n(p.availableTotal) - n(p.reservedAmount) - n(p.inProgressAmount);
}

/** 부족분이 정산 예정 금액에서 얼마나 메워지는지 */
export interface DeficitCoverage {
  /** 부족분 전체 (= max(0, −여유분)) */
  deficit: number;
  /** 그중 정산 예정에서 메우는 금액 */
  coveredByScheduled: number;
  /** 정산 예정으로도 못 메우는 금액 */
  uncovered: number;
  /** 정산 예정 − 메운 금액 (화면에 보여줄 차감 후 정산 예정) */
  scheduledNet: number;
}

export function deficitCoverage(p: SettlementPosition): DeficitCoverage {
  const deficit = Math.max(0, -settlementHeadroom(p));
  const scheduled = Math.max(0, n(p.scheduledTotal));
  const coveredByScheduled = Math.min(deficit, scheduled);
  return {
    deficit,
    coveredByScheduled,
    uncovered: deficit - coveredByScheduled,
    scheduledNet: scheduled - coveredByScheduled,
  };
}

/** 관리자 지급 직전 검증 결과 */
export interface PayoutCoverage {
  ok: boolean;
  /** 확정 정산액(출금 가능분)으로 나가는 금액 */
  fromAvailable: number;
  /** 정산 예정에서 먼저 당겨 지급하는 금액 */
  fromScheduled: number;
  /** 정산 예정까지 합쳐도 모자란 금액 (ok=false 일 때 > 0) */
  shortfall: number;
  /** 이 출금을 빼고 계산한 확정 여유분 (음수 가능) */
  availableRoom: number;
}

/**
 * 진행 중인 출금 1건을 지금 지급해도 되는지.
 *
 * @param p          셀러 정산 요약 (이 출금 건이 inProgressAmount 에 포함된 상태 그대로)
 * @param amount     이 출금 건 금액
 * @param inProgress 이 출금 건이 아직 진행중(REQUESTED/APPROVED)인지 — true 면 진행중 합계에서 이 건을 뺀다
 */
export function payoutCoverage(p: SettlementPosition, amount: number, inProgress = true): PayoutCoverage {
  const amt = Math.max(0, n(amount));
  const otherInProgress = Math.max(0, n(p.inProgressAmount) - (inProgress ? amt : 0));
  const availableRoom = n(p.availableTotal) - n(p.reservedAmount) - otherInProgress;
  const scheduled = Math.max(0, n(p.scheduledTotal));
  // 확정 여유분이 이미 음수면(다른 부족분) 그만큼 정산 예정이 먼저 쓰인다.
  const total = availableRoom + scheduled;
  const fromAvailable = Math.min(amt, Math.max(0, availableRoom));
  const ok = amt <= total;
  const shortfall = ok ? 0 : amt - total;
  // 지급 후 정산 예정에서 메워야 할 금액(기존 부족분 포함) = max(0, 출금액 − 확정 여유분), 정산 예정 한도 내
  const fromScheduled = Math.min(scheduled, Math.max(0, amt - availableRoom));
  return { ok, fromAvailable, fromScheduled, shortfall, availableRoom };
}

/** 취소할 주문의 현재 정산 상태 */
export type CancelLineState =
  /** 정산일이 지나 확정 정산액에 들어가 있음 */
  | "AVAILABLE"
  /** 정산일 전이라 정산 예정에 들어가 있음 */
  | "SCHEDULED"
  /** 이미 정산에서 빠져 있음 (전액취소 진행중, 취소 완료, 정산 대상 아님 등) */
  | "EXCLUDED";

export type CancelImpactLevel =
  /** 출금 가능 금액으로 감당 — 안내 불필요 */
  | "OK"
  /** 출금 가능 금액이 모자라 정산 예정에서 차감 */
  | "FROM_SCHEDULED"
  /** 정산 예정으로도 모자람 */
  | "SHORTFALL";

export interface CancelImpact {
  level: CancelImpactLevel;
  /** 이번 취소로 정산에서 빠지는 셀러 몫 */
  deduct: number;
  /** 취소 전·후 출금 가능 금액 */
  withdrawableBefore: number;
  withdrawableAfter: number;
  /** 이번 취소로 새로 생기는(늘어나는) 부족분 — 정산 예정에서 차감될 금액 */
  addedDeficit: number;
  /** 취소 후 부족분 중 정산 예정에서 메우는 금액(누적) */
  coveredByScheduled: number;
  /** 취소 후 정산 예정으로도 못 메우는 금액(누적) */
  uncovered: number;
  /** 취소 후 정산 예정(차감 반영 전 원래 값) */
  scheduledAfter: number;
  /** 진행중 출금 합계 (안내용) */
  inProgressAmount: number;
}

/**
 * 취소(또는 부분취소)가 확정되면 정산·출금이 어떻게 바뀌는지.
 *
 * @param p      현재 정산 요약
 * @param deduct 이번 취소로 정산에서 빠지는 셀러 몫 (수수료 차감 후 금액)
 * @param state  취소할 주문이 지금 어디에 들어가 있는지
 */
export function cancelImpact(p: SettlementPosition, deduct: number, state: CancelLineState): CancelImpact {
  const d = state === "EXCLUDED" ? 0 : Math.max(0, Math.round(n(deduct)));
  const before = deficitCoverage(p);
  const after: SettlementPosition = {
    ...p,
    availableTotal: n(p.availableTotal) - (state === "AVAILABLE" ? d : 0),
    scheduledTotal: Math.max(0, n(p.scheduledTotal) - (state === "SCHEDULED" ? d : 0)),
  };
  const cov = deficitCoverage(after);
  const addedDeficit = Math.max(0, cov.deficit - before.deficit);
  let level: CancelImpactLevel;
  if (state === "EXCLUDED") {
    // 이미 정산에서 빠진 주문(예: 전액취소 요청 시점에 '취소 진행중'으로 빠짐)은 이번 처리로
    // 숫자가 더 바뀌지 않는다. 대신 관리자 승인 시 현재 부족분 상태를 알 수 있게 그대로 보고한다.
    level = cov.uncovered > 0 ? "SHORTFALL" : cov.deficit > 0 ? "FROM_SCHEDULED" : "OK";
  } else {
    level = cov.uncovered > before.uncovered
      ? "SHORTFALL"
      : addedDeficit > 0
        ? "FROM_SCHEDULED"
        : "OK";
  }
  return {
    level,
    deduct: d,
    withdrawableBefore: Math.max(0, settlementHeadroom(p)),
    withdrawableAfter: Math.max(0, settlementHeadroom(after)),
    addedDeficit,
    coveredByScheduled: cov.coveredByScheduled,
    uncovered: cov.uncovered,
    scheduledAfter: Math.max(0, n(after.scheduledTotal)),
    inProgressAmount: n(p.inProgressAmount),
  };
}

/** 상품주문 부분취소분의 셀러 몫 — settlement.ts 의 partialCancelDeduct 와 같은 식 */
export function productPartialCancelDeduct(amount: number, sellerFeeRate: number): number {
  return Math.round(Math.max(0, n(amount)) * feeMultiplier(n(sellerFeeRate)));
}

/**
 * 카드 주문서 부분취소분의 셀러 몫.
 * 주문서 정산액은 (결제액 − 부분취소 누적) 전체에 수수료를 매겨 반올림하므로,
 * 취소 전·후 정산액의 차이로 계산해야 정산 화면과 1원까지 맞는다.
 */
export function cardPartialCancelDeduct(
  netAmountBefore: number,
  cancelAmount: number,
  commissionRate: number,
): number {
  const settle = (g: number) => {
    const gross = Math.round(Math.max(0, n(g)));
    if (gross <= 0) return 0;
    return Math.max(0, Math.round(gross * feeMultiplier(n(commissionRate))));
  };
  const before = Math.round(n(netAmountBefore));
  const after = Math.max(0, before - Math.round(Math.max(0, n(cancelAmount))));
  return settle(before) - settle(after);
}

const won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}원`;

/**
 * 확인창에 붙일 안내 문구. level=OK 면 빈 문자열.
 * audience: seller(셀러 본인) | admin(최고관리자 — 셀러 이름 포함)
 */
export function cancelImpactMessage(
  r: CancelImpact,
  audience: "seller" | "admin",
  sellerName?: string | null,
): string {
  if (r.level === "OK") return "";
  const who = audience === "admin" ? `${sellerName ? `${sellerName} 셀러의 ` : "셀러의 "}` : "";
  const lines: string[] = [];
  if (r.level === "FROM_SCHEDULED") {
    lines.push(
      `⚠ ${who}출금 가능 금액이 부족해 정산 예정 금액에서 ${won(r.coveredByScheduled)}이 차감됩니다.`,
    );
  } else {
    lines.push(
      `⚠ ${who}정산 예정 금액으로도 ${won(r.uncovered)}이 부족합니다.`,
      "부족분은 이후 매출에서 차감되며, 진행 중인 출금은 지급이 보류될 수 있습니다.",
    );
  }
  if (r.inProgressAmount > 0) lines.push(`(진행 중인 출금 신청 ${won(r.inProgressAmount)})`);
  return lines.join("\n");
}
