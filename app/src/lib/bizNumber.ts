// 사업자번호 (2026-11-28) — 파트너·에이전시 가입이 똑같이 쓰는 입력·확인 규칙. 화면·서버 공용(DB 접근 없음)
// 숫자 10자리 → 000-00-00000. 비워 두면 '없음'(선택 항목).

export const BIZ_NUMBER_ERROR = "사업자번호는 숫자 10자리예요. 없으면 비워 두세요.";

/** 입력하는 대로 줄표 넣기(최대 10자리) */
export function formatBizNumberInput(raw: string): string {
  const d = (raw || "").replace(/[^0-9]/g, "").slice(0, 10);
  if (d.length <= 3) return d;
  if (d.length <= 5) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`;
}

/** 확인: 비어 있으면 null(없음), 10자리면 000-00-00000, 그 밖은 오류 */
export function checkBizNumber(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  const d = (typeof raw === "string" ? raw : "").replace(/[^0-9]/g, "");
  if (!d) return { ok: true, value: null };
  if (d.length !== 10) return { ok: false, error: BIZ_NUMBER_ERROR };
  return { ok: true, value: `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` };
}
