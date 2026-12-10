// 목록 화면용 개인정보 마스킹 유틸. 상세 화면(본인 확인이 필요한 곳)에서는 원문을 쓴다.

// 010-1234-5678 / 01012345678 / +82-10-1234-5678 / 02-123-4567 → 앞자리-****-뒤4자리
// 숫자가 너무 짧아 형식을 알 수 없으면 뒤 4자리만 남기고 가린다(원문 노출 방지).
export function maskPhone(phone?: string | null): string {
  if (!phone) return "";
  let d = phone.replace(/\D/g, "");
  if (d.startsWith("82") && d.length >= 11) d = "0" + d.slice(2); // +82 국제표기 → 국내표기
  if (d.length <= 4) return "****";
  const tail = d.slice(-4);
  if (d.length < 9) return `****-${tail}`;
  const head = d.startsWith("02") ? "02" : d.slice(0, 3);
  return `${head}-****-${tail}`;
}

// abcdef@gmail.com → ab****@gmail.com
export function maskEmail(email?: string | null): string {
  if (!email) return "";
  const [id, domain] = email.split("@");
  if (!domain) return email;
  const visible = id.slice(0, Math.min(2, id.length));
  return `${visible}${"*".repeat(Math.max(2, id.length - visible.length))}@${domain}`;
}

// 소셜 가입 등으로 이메일이 없을 때 시스템이 넣는 자리표시 이메일인지
export function isPlaceholderEmail(email?: string | null): boolean {
  return !email || email.endsWith("@no-email.local");
}
