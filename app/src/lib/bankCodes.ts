// 금융기관 코드 — 쿠콘 입금이체PG 가이드 [참조1] (클라이언트 공용)
export const BANK_CODES: { code: string; name: string }[] = [
  { code: "002", name: "산업은행" },
  { code: "003", name: "기업은행" },
  { code: "004", name: "국민은행" },
  { code: "007", name: "수협은행" },
  { code: "011", name: "농협은행" },
  { code: "012", name: "지역농축협" },
  { code: "020", name: "우리은행" },
  { code: "023", name: "SC제일은행" },
  { code: "027", name: "씨티은행" },
  { code: "031", name: "대구은행" },
  { code: "032", name: "부산은행" },
  { code: "034", name: "광주은행" },
  { code: "035", name: "제주은행" },
  { code: "037", name: "전북은행" },
  { code: "039", name: "경남은행" },
  { code: "045", name: "새마을금고" },
  { code: "048", name: "신협" },
  { code: "050", name: "저축은행" },
  { code: "064", name: "산림조합" },
  { code: "071", name: "우체국" },
  { code: "081", name: "하나은행" },
  { code: "088", name: "신한은행" },
  { code: "089", name: "케이뱅크" },
  { code: "090", name: "카카오뱅크" },
  { code: "092", name: "토스뱅크" },
];

export function bankName(code: string): string {
  return BANK_CODES.find((b) => b.code === code)?.name ?? code;
}

// 은행명(자유 입력) → 은행코드 별칭 표. 키는 공백 제거 + 대문자 + "은행" 접미사 제거 기준.
const BANK_ALIASES: Record<string, string> = {
  산업: "002",
  KDB: "002",
  KDB산업: "002",
  기업: "003",
  IBK: "003",
  IBK기업: "003",
  국민: "004",
  KB: "004",
  KB국민: "004",
  수협: "007",
  농협: "011",
  NH: "011",
  NH농협: "011",
  지역농축협: "012",
  축협: "012",
  우리: "020",
  SC제일: "023",
  SC: "023",
  제일: "023",
  스탠다드차타드: "023",
  씨티: "027",
  한국씨티: "027",
  대구: "031",
  IM뱅크: "031",
  아이엠뱅크: "031",
  부산: "032",
  광주: "034",
  제주: "035",
  전북: "037",
  경남: "039",
  새마을금고: "045",
  새마을: "045",
  MG새마을금고: "045",
  신협: "048",
  저축: "050",
  상호저축: "050",
  산림조합: "064",
  산림: "064",
  우체국: "071",
  하나: "081",
  KEB하나: "081",
  외환: "081",
  신한: "088",
  케이뱅크: "089",
  K뱅크: "089",
  카카오뱅크: "090",
  카카오: "090",
  토스뱅크: "092",
  토스: "092",
};

// 셀러가 입력한 은행명을 쿠콘 은행코드로 변환한다. 매핑 실패 시 null.
// (셀러 출금 자동이체에서 사용 — 실패하면 수동 이체로 안내)
export function resolveBankCode(name: string | null | undefined): string | null {
  if (!name) return null;
  const compact = name.replace(/\s+/g, "").toUpperCase();
  if (!compact) return null;
  // 1) 공식 명칭 정확 일치
  const exact = BANK_CODES.find((b) => b.name.toUpperCase() === compact);
  if (exact) return exact.code;
  // 2) "은행" 접미사 제거 후 공식 명칭/별칭 일치
  const stripped = compact.replace(/은행$/, "");
  const strippedExact = BANK_CODES.find((b) => b.name.toUpperCase().replace(/은행$/, "") === stripped);
  if (strippedExact) return strippedExact.code;
  return BANK_ALIASES[stripped] ?? BANK_ALIASES[compact] ?? null;
}
