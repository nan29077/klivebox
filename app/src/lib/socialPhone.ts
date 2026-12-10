// 간편로그인(카카오·네이버)이 로그인할 때 직접 알려 준 휴대폰 번호 기록.
// 회원이 마이페이지에서 고친 번호(users.phone)와 따로 둔다 → 폐쇄몰 '전화번호 1개당 회원 1명' 확인은
// 이 표에 있는 번호(각 서비스가 본인 확인한 번호)만 문자 인증 없이 믿는다.
import { prisma } from "@/lib/prisma";

const normalize = (raw: unknown): string | null => {
  const t = String(raw ?? "").trim();
  let d = t.replace(/[^0-9]/g, "");
  if (t.startsWith("+82")) d = "0" + d.slice(2); // +82 10-1234-5678 → 01012345678
  return /^01[016789][0-9]{7,8}$/.test(d) ? d : null;
};

const table = () => (prisma as unknown as { socialVerifiedPhone: any }).socialVerifiedPhone;

/** 로그인 때 받은 번호를 기록한다. 번호를 안 주면(미동의) 예전 기록은 그대로 둔다. 실패해도 로그인은 막지 않는다. */
export async function recordSocialPhone(userId: string, provider: string, rawPhone: unknown) {
  const phone = normalize(rawPhone);
  if (!userId || !phone || (provider !== "kakao" && provider !== "naver")) return;
  try {
    await table().upsert({ where: { userId }, create: { userId, phone, provider }, update: { phone, provider } });
  } catch (e) {
    console.error("[socialPhone] 기록 실패", (e as Error).message);
  }
}

/** 간편로그인이 확인해 준 번호(없으면 null) */
export async function getSocialPhone(userId: string): Promise<{ phone: string; provider: "kakao" | "naver" } | null> {
  try {
    const r = await table().findUnique({ where: { userId } });
    const phone = normalize(r?.phone);
    if (!r || !phone || (r.provider !== "kakao" && r.provider !== "naver")) return null;
    return { phone, provider: r.provider };
  } catch {
    return null; // 표가 아직 없는 DB(반영 전) — 문자 인증으로 대신한다
  }
}
