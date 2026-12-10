/**
 * 관리자 회원·셀러 검색에서 전화번호를 찾는 규칙.
 *
 * 저장된 번호는 "010-1234-5678", "01012345678", "+82 10-..." 처럼 형태가 제각각이라
 * 글자 그대로 비교하면 하이픈 유무만으로 못 찾는다. 그래서 양쪽 모두 숫자만 남겨 비교한다.
 *  - "5678"      → 뒷자리로 찾기
 *  - "1234-5678" → 가운데+뒷자리
 *  - "010 1234"  → 앞부분
 * 숫자가 2자리 미만이면(예: "1") 거의 모든 회원이 걸리므로 전화번호 비교는 하지 않는다.
 */
export function phoneMatches(phone: string | null | undefined, query: string): boolean {
  if (!phone) return false;
  const q = query.replace(/\D/g, "");
  if (q.length < 2) return false;
  const p = phone.replace(/\D/g, "");
  if (p.includes(q)) return true;
  // +82 10... 로 저장된 번호를 010... 으로 검색하는 경우
  if (p.startsWith("82")) return ("0" + p.slice(2)).includes(q);
  return false;
}
