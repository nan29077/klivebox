import "server-only";
// 폐쇄몰 가입 전화번호 확인(③ 전화번호 1개당 몰 회원 1명, ② 1인 전용 초대의 기준).
//  - 카카오·네이버 간편로그인으로 받은 번호(각 서비스가 확인한 번호)는 그대로 쓴다 → 추가 입력 없음
//  - 그 밖(이메일·구글·번호 미동의)은 몰에 처음 등록할 때 문자 인증번호로 한 번 확인한다(알리고 문자)
// 인증번호·확인 상태는 새 테이블 없이 기존 verification_tokens 테이블을 쓴다.
//   인증번호: identifier "mall-phone:<userId>", token "mp:<userId>:<phone>:<sha256>:<시도횟수>" (3분)
//   확인 완료: identifier "mall-phone-ok:<userId>", token "mpok:<userId>:<phone>" (30분, 등록하면 지움)
//   발송 횟수(회원): identifier "mall-phone-count:<userId>", token "mpc:<userId>:<YYYY-MM-DD>:<횟수>:<마지막 발송 ms>" (하루 5번, 30초 간격)
//   발송 횟수(번호): identifier "mall-phone-num:<phone>", token "mpn:<phone>:<YYYY-MM-DD>:<횟수>:<마지막 발송 ms>" (같은 번호 하루 5번 — 여러 계정으로 같은 번호 도배 방지)
//   횟수는 "읽은 값 그대로일 때만 바꾸기"(조건부 갱신)로 올려서, 동시에 여러 번 눌러도 제한을 넘지 못한다.
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { isAligoConfigured, sendSms } from "@/lib/aligo";
import { getSocialPhone } from "@/lib/socialPhone";
import type { JoinPhone } from "./core";
import { mallPhoneOwner } from "@/lib/buyerWithdrawal";
import { MallError } from "./core";

const CODE_TTL_MS = 3 * 60 * 1000;
const OK_TTL_MS = 30 * 60 * 1000;
const RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_ATTEMPTS = 5;
const DAILY_SENDS = 5;
const DAILY_SENDS_PER_PHONE = 5;

export const normalizeMobile = (raw: unknown): string | null => {
  const d = String(raw ?? "").replace(/[^0-9]/g, "");
  return /^01[016789][0-9]{7,8}$/.test(d) ? d : null;
};
export const maskMobile = (p: string) => p.replace(/^(\d{3})(\d+)(\d{4})$/, (_m, a, b, c) => `${a}-${"*".repeat(b.length)}-${c}`);

const vt = () => (prisma as unknown as { verificationToken: any }).verificationToken;
const hash = (userId: string, phone: string, code: string) => crypto.createHash("sha256").update(`mall|${userId}|${phone}|${code}`, "utf8").digest("hex");
const kstDay = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

/** 간편로그인(카카오·네이버)이 로그인 때 알려 준 번호가 있으면 그 번호 (마이페이지에서 고친 번호는 믿지 않는다) */
export async function socialPhone(userId: string): Promise<JoinPhone | null> {
  const r = await getSocialPhone(userId);
  if (!r) return null;
  return { phone: r.phone, source: r.provider === "kakao" ? "KAKAO" : "NAVER" };
}

/** 카카오·네이버 계정은 있는데 확인된 번호 기록이 없는지(다시 로그인하면 인증 없이 등록 가능하다는 안내용) */
export async function hasSocialAccount(userId: string): Promise<boolean> {
  const n = await prisma.account.count({ where: { userId, provider: { in: ["kakao", "naver"] } } }).catch(() => 0);
  return n > 0;
}

/** 이번 등록에 쓸 확인된 번호(간편로그인 번호 → 문자 인증 완료 번호 순) */
export async function resolveJoinPhone(userId: string): Promise<JoinPhone | null> {
  const s = await socialPhone(userId);
  if (s) return s;
  const ok = await vt().findFirst({ where: { identifier: `mall-phone-ok:${userId}`, expires: { gt: new Date() } } });
  const phone = ok ? normalizeMobile(String(ok.token).split(":")[2]) : null;
  return phone ? { phone, source: "SMS" } : null;
}

export async function clearPhoneVerification(userId: string) {
  await vt().deleteMany({ where: { identifier: { in: [`mall-phone:${userId}`, `mall-phone-ok:${userId}`] } } }).catch(() => {});
}

async function assertPhoneFree(userId: string, phone: string) {
  const owner = await mallPhoneOwner(prisma, phone, userId);
  if (owner && !owner.withdrawn) throw new MallError("이 전화번호로 이미 등록된 몰 회원이 있어요. 한 사람당 한 계정만 등록할 수 있어요.", 409);
}

const isUniqueErr = (e: unknown) => (e as { code?: string })?.code === "P2002";

/**
 * 하루 횟수 계수기 하나를 1 올린다(조건부 갱신 — 동시에 여러 요청이 와도 한 번에 하나만 성공).
 * 성공하면 이번이 몇 번째인지, 실패하면 MallError.
 */
async function bumpDaily(opts: {
  identifier: string;
  prefix: string; // 토큰 앞부분(예: "mpc:<userId>")
  limit: number;
  limitMsg: string;
  cooldownMs?: number;
}): Promise<number> {
  const day = kstDay();
  const now = Date.now();
  const expires = new Date(now + 2 * 86400_000);
  let cur = await vt().findFirst({ where: { identifier: opts.identifier } });
  if (!cur) {
    // 처음 만드는 계수기는 정해진 이름으로 만든다 → 동시에 만들면 하나만 성공(고유 토큰)
    try {
      cur = await vt().create({ data: { identifier: opts.identifier, token: `${opts.prefix}:${day}:0:0`, expires } });
    } catch (e) {
      if (!isUniqueErr(e)) throw e;
      cur = await vt().findFirst({ where: { identifier: opts.identifier } });
      if (!cur) throw new MallError("잠시 뒤 다시 시도해 주세요.", 429);
    }
  }
  const parts = String(cur.token).split(":");
  const cDay = parts[parts.length - 3];
  const sameDay = cDay === day;
  const sent = sameDay ? Number(parts[parts.length - 2]) || 0 : 0;
  const last = Number(parts[parts.length - 1]) || 0;
  if (sent >= opts.limit) throw new MallError(opts.limitMsg, 429);
  if (opts.cooldownMs && now - last < opts.cooldownMs)
    throw new MallError(`${Math.ceil((opts.cooldownMs - (now - last)) / 1000)}초 뒤에 다시 보낼 수 있어요.`, 429);
  const r = await vt().updateMany({
    where: { identifier: opts.identifier, token: cur.token },
    data: { token: `${opts.prefix}:${day}:${sent + 1}:${now}`, expires },
  });
  if (r.count !== 1) throw new MallError("요청이 겹쳤어요. 잠시 뒤 다시 시도해 주세요.", 429);
  return sent + 1;
}

/** 인증번호 보내기. 개발 환경에서 문자 설정이 없으면 화면 확인용 번호를 함께 돌려준다(운영은 절대 안 돌려줌). */
export async function sendPhoneCode(userId: string, rawPhone: unknown): Promise<{ maskedPhone: string; expiresAt: string; devCode?: string }> {
  const phone = normalizeMobile(rawPhone);
  if (!phone) throw new MallError("휴대폰 번호를 정확히 입력해 주세요. (예: 010-1234-5678)");

  // 1) 이 회원의 하루 횟수·30초 간격(먼저 올린다 → '이미 등록된 번호' 확인도 이 횟수 안에서만 가능)
  await bumpDaily({
    identifier: `mall-phone-count:${userId}`,
    prefix: `mpc:${userId}`,
    limit: DAILY_SENDS,
    limitMsg: "오늘은 인증번호를 더 보낼 수 없어요. 내일 다시 시도해 주세요.",
    cooldownMs: RESEND_COOLDOWN_MS,
  });
  // 2) 이미 다른 몰 회원이 쓰는 번호인지
  await assertPhoneFree(userId, phone);
  // 3) 같은 번호로 가는 문자 하루 횟수(여러 계정으로 한 번호에 보내는 것 방지)
  await bumpDaily({
    identifier: `mall-phone-num:${phone}`,
    prefix: `mpn:${phone}`,
    limit: DAILY_SENDS_PER_PHONE,
    limitMsg: "이 번호로는 오늘 인증번호를 더 보낼 수 없어요. 내일 다시 시도해 주세요.",
  });

  const now = Date.now();
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const production = process.env.NODE_ENV === "production";
  const devEcho = !production && !isAligoConfigured();
  if (!devEcho) {
    const r = await sendSms({ receiver: phone, message: `[인증번호 ${code}] 몰 회원 등록 확인 번호예요. 3분 안에 입력해 주세요.`, title: "인증번호" });
    if (!r.ok) throw new MallError("인증번호 문자를 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.", 502);
  }
  await vt().deleteMany({ where: { identifier: `mall-phone:${userId}` } });
  await vt().create({ data: { identifier: `mall-phone:${userId}`, token: `mp:${userId}:${phone}:${hash(userId, phone, code)}:0`, expires: new Date(now + CODE_TTL_MS) } });
  return { maskedPhone: maskMobile(phone), expiresAt: new Date(now + CODE_TTL_MS).toISOString(), ...(devEcho ? { devCode: code } : {}) };
}

/** 인증번호 확인 → 30분 동안 이 번호로 몰 회원 등록 가능 */
export async function verifyPhoneCode(userId: string, rawCode: unknown): Promise<{ maskedPhone: string }> {
  const code = String(rawCode ?? "").replace(/[^0-9]/g, "");
  if (code.length !== 6) throw new MallError("인증번호 6자리를 입력해 주세요.");
  const rec = await vt().findFirst({ where: { identifier: `mall-phone:${userId}` } });
  if (!rec) throw new MallError("인증번호를 먼저 받아 주세요.");
  if (new Date(rec.expires).getTime() < Date.now()) {
    await vt().deleteMany({ where: { identifier: `mall-phone:${userId}` } });
    throw new MallError("인증번호 시간이 지났어요. 다시 받아 주세요.");
  }
  const [, , phone, h, att] = String(rec.token).split(":");
  const attempts = Number(att) || 0;
  if (attempts >= MAX_ATTEMPTS) {
    await vt().deleteMany({ where: { identifier: `mall-phone:${userId}` } });
    throw new MallError("인증번호를 여러 번 틀렸어요. 다시 받아 주세요.", 429);
  }
  // 확인하기 전에 시도 횟수부터 올린다(조건부 갱신) → 동시에 여러 번 보내도 5번을 넘지 못한다
  const bumped = await vt().updateMany({
    where: { identifier: `mall-phone:${userId}`, token: rec.token },
    data: { token: `mp:${userId}:${phone}:${h}:${attempts + 1}` },
  });
  if (bumped.count !== 1) throw new MallError("요청이 겹쳤어요. 잠시 뒤 다시 입력해 주세요.", 429);
  const ok = crypto.timingSafeEqual(Buffer.from(h), Buffer.from(hash(userId, phone, code)));
  if (!ok) throw new MallError(`인증번호가 맞지 않아요. (${attempts + 1}/${MAX_ATTEMPTS})`);
  await assertPhoneFree(userId, phone);
  await vt().deleteMany({ where: { identifier: { in: [`mall-phone:${userId}`, `mall-phone-ok:${userId}`] } } });
  await vt().create({ data: { identifier: `mall-phone-ok:${userId}`, token: `mpok:${userId}:${phone}`, expires: new Date(Date.now() + OK_TTL_MS) } });
  return { maskedPhone: maskMobile(phone) };
}
