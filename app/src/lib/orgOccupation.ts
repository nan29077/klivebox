// 에이전시·파트너 '하는 일' (2026-11-28) — 화면·서버 공용(DB 접근 없음)
// 저장 모양: 목록 값 그대로("아카데미" | "MCN" | "쇼룸") 또는 직접 입력이면 "기타: 입력한 글자"
import { ORG_OCCUPATIONS } from "@/lib/accountLabels";

export const ORG_OTHER = "기타";
const OTHER_PREFIX = "기타: ";
export const ORG_OTHER_MAX = 30;

export type OrgOccupationPick = { choice: string; other: string };

/** 고른 값 + 직접 입력 → 저장할 글자. 올바르지 않으면 "" */
export function composeOrgOccupation(pick: OrgOccupationPick): string {
  const choice = (pick.choice || "").trim();
  if (!choice || !(ORG_OCCUPATIONS as readonly string[]).includes(choice)) return "";
  if (choice !== ORG_OTHER) return choice;
  const other = (pick.other || "").trim().replace(/\s+/g, " ").slice(0, ORG_OTHER_MAX);
  return other ? OTHER_PREFIX + other : "";
}

/** 화면 확인용 안내(문제 없으면 "") */
export function orgOccupationError(pick: OrgOccupationPick): string {
  if (!pick.choice) return "하는 일을 골라 주세요.";
  if (pick.choice === ORG_OTHER && !pick.other.trim()) return "기타를 골랐으면 하는 일을 직접 적어 주세요.";
  return composeOrgOccupation(pick) ? "" : "하는 일을 목록에서 골라 주세요.";
}

/** 서버: 받은 값을 확인해 저장할 글자로(올바르지 않으면 null) */
export function normalizeOrgOccupation(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (t.startsWith(OTHER_PREFIX)) return composeOrgOccupation({ choice: ORG_OTHER, other: t.slice(OTHER_PREFIX.length) }) || null;
  if (t === ORG_OTHER) return null; // 기타는 직접 입력이 있어야 한다
  return composeOrgOccupation({ choice: t, other: "" }) || null;
}

/** 저장된 글자 → 화면 고르기 상태 */
export function splitOrgOccupation(v: string | null | undefined): OrgOccupationPick {
  const t = (v || "").trim();
  if (!t) return { choice: "", other: "" };
  if (t.startsWith(OTHER_PREFIX)) return { choice: ORG_OTHER, other: t.slice(OTHER_PREFIX.length) };
  if ((ORG_OCCUPATIONS as readonly string[]).includes(t) && t !== ORG_OTHER) return { choice: t, other: "" };
  return { choice: ORG_OTHER, other: t.slice(0, ORG_OTHER_MAX) }; // 예전 값은 '기타 + 직접 입력'으로 보여 준다
}
