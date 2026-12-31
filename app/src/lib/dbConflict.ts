// 잠금 대기 초과(1205)·교착(1213)·읽은 뒤 다른 요청이 바꿈(1020, MariaDB 11.6+ 기본값)
const CONFLICT_DB_CODES = new Set(["1205", "1213", "1020"]);
const CONFLICT_TEXT = /deadlock|write conflict|record has changed since last read|lock wait timeout/i;

/** 다시 실행하면 풀리는 동시 처리 충돌인가 */
export function isTxConflict(error: unknown): boolean {
  const e = error as { code?: string; meta?: { code?: unknown }; message?: string } | null;
  if (!e) return false;
  return e.code === "P2034" || CONFLICT_DB_CODES.has(String(e.meta?.code ?? "")) || CONFLICT_TEXT.test(e.message ?? "");
}
