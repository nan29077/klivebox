import "server-only";
// 출금 원천징수(사업소득 3.3%) 신고용 주민등록번호 보관 (2026-12-10 구영 님 결정)
// - 라이브·공동구매 셀러 모두 개인이면 출금 신청 때 받는다.
// - Setting 표에 AES-256-GCM 으로 암호화해 셀러별 1건만 보관(최신 값으로 덮어씀). 키 = sha256(AUTH_SECRET).
// - 본사 화면에는 앞 7자리만 보이는 가린 번호만 내려 준다. 원문 복호화는 신고 자료를 만들 때만 쓴다.
import { prisma } from "@/lib/prisma";
import { encryptSecret, decryptSecret } from "@/lib/totp";

const KEY_PREFIX = "payout.residentNo.";

/** 숫자 13자리(앞 6자리 생년월일, 7번째 1~8)만 통과. 아니면 null */
export function normalizeResidentNo(raw: unknown): string | null {
  const d = String(raw ?? "").replace(/[^0-9]/g, "");
  if (d.length !== 13) return null;
  const mm = Number(d.slice(2, 4)), dd = Number(d.slice(4, 6)), g = Number(d[6]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || g < 1 || g > 8) return null;
  return d;
}

export function maskResidentNo(digits: string): string {
  return `${digits.slice(0, 6)}-${digits[6]}******`;
}

export async function saveSellerResidentNo(sellerId: string, digits: string): Promise<void> {
  const value = encryptSecret(digits);
  await prisma.setting.upsert({ where: { key: KEY_PREFIX + sellerId }, update: { value }, create: { key: KEY_PREFIX + sellerId, value } });
}

/** 셀러 id → 가린 주민번호. 저장 안 됐거나 복호화 실패면 빠진다. */
export async function sellerResidentMasks(sellerIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(sellerIds.filter(Boolean))];
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const rows = await prisma.setting.findMany({ where: { key: { in: ids.map((id) => KEY_PREFIX + id) } } }).catch(() => []);
  for (const r of rows) {
    const d = decryptSecret(r.value);
    if (d && normalizeResidentNo(d)) out.set(r.key.slice(KEY_PREFIX.length), maskResidentNo(d));
  }
  return out;
}
