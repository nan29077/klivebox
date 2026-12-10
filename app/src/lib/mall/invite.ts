import "server-only";
// 셀러 → PICK 회원(팔로워) K 브랜드몰 초대 알림톡.
// - 받는 사람마다 1인 전용 초대 링크(전화번호에 묶인 1회용 코드)를 만들어 보낸다 → 링크가 퍼져도 다른 사람은 못 씀
// - 대상: 이 셀러를 팔로우하고 알림톡 수신에 동의한(liveAlimtalkOptIn) K 라이브 박스 회원 중, 아직 몰 회원이 아닌 사람
// - 발송: 기존 알림톡 엔진(sendTemplatedAlimtalk) — 관리자 템플릿 매핑·셀러 크레딧 차감·발송 기록을 그대로 쓴다
// - 남용 방지: 셀러당 24시간에 한 번(접수 성공 기준), 같은 셀러의 동시 요청 차단
// - 미리보기·읽기 전용 DB 에서는 절대 발송하지 않는다
import { prisma } from "@/lib/prisma";
import { isAligoConfigured, normalizePhone, type AligoRecipient } from "@/lib/aligo";
import { sendTemplatedAlimtalk } from "@/lib/alimtalkEngine";
import { isReadonlyPreview } from "@/lib/izbeau/readonly";
import { MallError, randomCode, sellerEffectiveRates } from "./core";
import { getMallRates } from "./server";

export const MALL_INVITE_PURPOSE = "MALL_INVITE";
export const MALL_INVITE_COOLDOWN_HOURS = 24;
/** 1인 전용 초대 링크 사용 기간 */
export const PERSONAL_INVITE_DAYS = 14;

/** 실제 발송을 막아야 하는 환경(로컬 미리보기·읽기 전용 운영 DB 연결) */
export function mallInviteSendBlocked(): string | null {
  if (process.env.NODE_ENV !== "production" && process.env.IZBEAU_LOCAL_PREVIEW === "1")
    return "미리보기에서는 알림톡을 실제로 보내지 않아요.";
  if (isReadonlyPreview()) return "읽기 전용 환경에서는 알림톡을 보낼 수 없어요.";
  return null;
}

/** 지금 가입에 쓸 수 있는 코드인지(사용 중·기간 안·선착순 남음) */
export function codeUsable(c: {
  isActive: boolean;
  startAt: Date | null;
  endAt: Date | null;
  maxUses: number | null;
  usedCount: number;
}, now = new Date()) {
  if (!c.isActive) return { ok: false as const, reason: "사용 중지된 코드예요." };
  if (c.startAt && c.startAt > now) return { ok: false as const, reason: "아직 사용 기간이 시작되지 않은 코드예요." };
  if (c.endAt && c.endAt < now) return { ok: false as const, reason: "사용 기간이 끝난 코드예요." };
  if (c.maxUses !== null && c.usedCount >= c.maxUses) return { ok: false as const, reason: "선착순 인원이 모두 찬 코드예요." };
  return { ok: true as const, remaining: c.maxUses === null ? null : c.maxUses - c.usedCount };
}

export type InviteAudience = {
  followers: number; // 전체 알림 구독 회원(팔로워)
  optedIn: number; // 알림톡 수신 동의
  alreadyMember: number; // 이미 몰 회원(제외)
  noPhone: number; // 연락처 없음(제외)
  recipients: AligoRecipient[]; // 실제 발송 대상(전화번호 중복 제거)
};

export async function inviteAudience(sellerId: string, sellerUserId: string): Promise<InviteAudience> {
  const [followers, rows] = await Promise.all([
    prisma.sellerFollower.count({ where: { sellerId } }),
    prisma.sellerFollower.findMany({
      where: { sellerId, buyer: { liveAlimtalkOptIn: true, user: { isActive: true } } },
      select: { buyer: { select: { user: { select: { id: true, name: true, phone: true } } } } },
    }),
  ]);
  const users = rows.map((r) => r.buyer.user).filter((u) => u.id !== sellerUserId);
  const memberIds = new Set(
    users.length
      ? (
          await prisma.mallMember.findMany({
            where: { userId: { in: users.map((u) => u.id) } },
            select: { userId: true },
          })
        ).map((m) => m.userId)
      : [],
  );
  const seen = new Set<string>();
  const recipients: AligoRecipient[] = [];
  let alreadyMember = 0,
    noPhone = 0;
  for (const u of users) {
    if (memberIds.has(u.id)) {
      alreadyMember++;
      continue;
    }
    const phone = normalizePhone(u.phone);
    if (!phone) {
      noPhone++;
      continue;
    }
    if (seen.has(phone)) continue;
    seen.add(phone);
    recipients.push({ phone, name: u.name || "고객님" });
  }
  return { followers, optedIn: users.length, alreadyMember, noPhone, recipients };
}

export async function lastInviteSend(sellerId: string) {
  return prisma.aligoSendLog.findFirst({
    where: { sellerId, purpose: MALL_INVITE_PURPOSE, acceptedCount: { gt: 0 } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, acceptedCount: true, recipientCount: true },
  });
}

export function nextAllowedAt(last: { createdAt: Date } | null) {
  if (!last) return null;
  const t = new Date(last.createdAt.getTime() + MALL_INVITE_COOLDOWN_HOURS * 3600_000);
  return t > new Date() ? t : null;
}

export async function inviteTemplateStatus() {
  if (!isAligoConfigured()) return { ready: false, reason: "알림톡 발송 설정(알리고)이 되어 있지 않아요. 관리자에게 문의해 주세요." };
  const s = await prisma.alimtalkTemplateSetting.findUnique({ where: { purpose: MALL_INVITE_PURPOSE } });
  if (!s?.tplCode) return { ready: false, reason: "초대 알림톡 템플릿이 아직 준비되지 않았어요. (관리자 → 알림톡 관리에서 승인·연결 필요)" };
  if (!s.enabled) return { ready: false, reason: "관리자가 초대 알림톡을 잠시 꺼 두었어요." };
  return { ready: true as const, reason: null };
}

// 같은 셀러가 버튼을 연타하거나 창 두 개에서 동시에 보내도 한 번만 나가게 한다.
// 2026-11-24: 서버 프로그램을 여러 개로 돌려도 막히도록 DB(verification_tokens)에 잠금을 둔다(10분 뒤 자동 만료).
const lockKey = (sellerId: string) => ({ identifier: `mall-invite-lock:${sellerId}`, token: `mil:${sellerId}` });
async function acquireSendLock(sellerId: string): Promise<boolean> {
  const vt = (prisma as unknown as { verificationToken: any }).verificationToken;
  const k = lockKey(sellerId);
  await vt.deleteMany({ where: { identifier: k.identifier, expires: { lt: new Date() } } }).catch(() => undefined);
  try {
    await vt.create({ data: { ...k, expires: new Date(Date.now() + 10 * 60_000) } });
    return true;
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") return false;
    throw e;
  }
}
async function releaseSendLock(sellerId: string) {
  const vt = (prisma as unknown as { verificationToken: any }).verificationToken;
  await vt.deleteMany({ where: { identifier: lockKey(sellerId).identifier } }).catch(() => undefined);
}

export async function sendMallInvite(opts: { sellerId: string; sellerUserId: string; shopName: string; codeId: string }) {
  const blocked = mallInviteSendBlocked();
  if (blocked) throw new MallError(blocked, 409);
  if (!(await acquireSendLock(opts.sellerId))) throw new MallError("이미 보내는 중이에요. 잠시만 기다려 주세요.", 409);
  try {
    const code = await prisma.mallSellerCode.findFirst({ where: { id: opts.codeId, sellerId: opts.sellerId } });
    if (!code) throw new MallError("코드를 찾을 수 없어요.", 404);
    const usable = codeUsable(code);
    if (!usable.ok) throw new MallError(usable.reason);

    const wait = nextAllowedAt(await lastInviteSend(opts.sellerId));
    if (wait)
      throw new MallError(
        `초대 알림톡은 하루에 한 번 보낼 수 있어요. ${wait.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} 이후에 다시 보내 주세요.`,
        429,
      );

    const tpl = await inviteTemplateStatus();
    if (!tpl.ready) throw new MallError(tpl.reason ?? "초대 알림톡을 보낼 수 없어요.", 409);

    const audience = await inviteAudience(opts.sellerId, opts.sellerUserId);
    if (audience.recipients.length === 0) throw new MallError("보낼 대상이 없어요. (알림을 켠 회원 중 수신 동의했고 아직 몰 회원이 아닌 분이 없어요)");

    const rates = await sellerEffectiveRates(prisma, opts.sellerId, await getMallRates());
    // 받는 사람마다 1인 전용 초대 토큰(받은 번호로만 1번, 14일)
    const expiresAt = new Date(Date.now() + PERSONAL_INVITE_DAYS * 86400_000);
    const tokenOf = new Map<string, string>();
    const rows = audience.recipients.map((r) => {
      const token = "P" + randomCode(11);
      tokenOf.set(r.phone, token);
      return { token, sellerId: opts.sellerId, codeId: code.id, phone: r.phone, expiresAt };
    });
    await prisma.mallPersonalInvite.createMany({ data: rows });
    // 발송이 안 됐으면(잔액 부족·오류) 만든 전용 초대를 지운다 → 쓰이지 않는 코드가 남지 않게
    const dropTokens = () =>
      prisma.mallPersonalInvite
        .deleteMany({
          where: { token: { in: rows.map((r) => r.token) }, usedAt: null },
        })
        .catch(() => {});
    let result: Awaited<ReturnType<typeof sendTemplatedAlimtalk>>;
    try {
      result = await sendTemplatedAlimtalk({
        purpose: MALL_INVITE_PURPOSE,
        variables: {
          "셀러명": opts.shopName,
          "할인율": String(Number(rates.discountRate)),
          "코드": code.code,
        },
        recipientVariables: (r) => ({ "코드": tokenOf.get(r.phone) ?? code.code }),
        recipients: audience.recipients,
        sellerId: opts.sellerId,
      });
    } catch (e) {
      await dropTokens();
      throw e;
    }
    if (!result.notified) await dropTokens();
    return { ...result, target: audience.recipients.length, code: code.code };
  } finally {
    await releaseSendLock(opts.sellerId);
  }
}
