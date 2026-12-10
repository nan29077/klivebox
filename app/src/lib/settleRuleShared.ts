// 정산 확정일 계산(순수 함수 — 서버·화면 공용, 2026-12-04 K 라이브 박스)
import { addBusinessDays, kstCalendarDay } from "@/lib/businessDays";

export type SettleTarget = "SELLER" | "PARTNER" | "AGENCY";
export const SETTLE_TARGETS: SettleTarget[] = ["SELLER", "PARTNER", "AGENCY"];
export const SETTLE_TARGET_LABEL: Record<SettleTarget, string> = { SELLER: "셀러", PARTNER: "파트너", AGENCY: "에이전시" };
export const MAX_SETTLE_RULE_SELECTION = 500;
export type SettleMode = "BIZ_DAYS" | "MONTHLY";
export type SettleRule = { mode: SettleMode; value: number };

/** 입력값 검사 — 영업일 0~60 / 매월 1~31. 잘못되면 null */
export function normalizeRule(raw: unknown): SettleRule | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { mode?: unknown; value?: unknown };
  const v = Math.floor(Number(r.value));
  if (!Number.isFinite(v)) return null;
  if (r.mode === "BIZ_DAYS" && v >= 0 && v <= 60) return { mode: "BIZ_DAYS", value: v };
  if (r.mode === "MONTHLY" && v >= 1 && v <= 31) return { mode: "MONTHLY", value: v };
  return null;
}

export function parseRuleJson(raw: string | undefined | null): SettleRule | null {
  if (!raw) return null;
  try {
    return normalizeRule(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function ruleLabel(rule: SettleRule): string {
  return rule.mode === "MONTHLY" ? `매월 ${rule.value}일(지난달분)` : `결제 후 ${rule.value}영업일`;
}

/** 해당 달의 N일(말일보다 크면 말일). 반환: 로컬 0시 Date(Y/M/D = 한국 날짜) */
function dayOfMonth(year: number, month0: number, day: number): Date {
  const last = new Date(year, month0 + 1, 0).getDate();
  return new Date(year, month0, Math.min(day, last));
}

/**
 * 정산 확정일(한국 달력 날짜, 로컬 0시 Date) — getKstSettlementDate 와 같은 모양으로 돌려준다.
 *  - BIZ_DAYS: 결제일(한국 날짜) + N영업일
 *  - MONTHLY : 결제한 달의 다음 달 N일
 */
export function settleDateOf(saleDate: Date, rule: SettleRule): Date {
  const day = kstCalendarDay(saleDate);
  if (rule.mode === "MONTHLY") return dayOfMonth(day.getFullYear(), day.getMonth() + 1, rule.value);
  return addBusinessDays(day, rule.value);
}

/**
 * 월 단위로 계산하는 수수료(기존 에이전시 수수료)의 확정일 — "YYYY-MM" 달의 수수료
 *  - MONTHLY : 다음 달 N일
 *  - BIZ_DAYS: 그달 말일 + N영업일 (말일이 휴일이어도 그다음 영업일부터 센다)
 */
export function monthSettleDate(month: string, rule: SettleRule): Date {
  const [y, m] = month.split("-").map(Number);
  if (rule.mode === "MONTHLY") return dayOfMonth(y, m, rule.value); // m 은 1~12 → 다음 달 0-based 와 같다
  const last = new Date(y, m, 0);
  return rule.value <= 0 ? last : addBusinessDays(last, rule.value);
}

