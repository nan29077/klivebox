import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { normalizePhone, type AligoRecipient } from "@/lib/aligo";
import { sendTemplatedAlimtalk } from "@/lib/alimtalkEngine";
import { liveRecipients } from "@/lib/live/reminders";
import { createNotification } from "@/lib/notifications";
import { roomVisitorsReady } from "@/lib/live/roomVisitors";
import { subscriptionReady } from "@/lib/subscription";

// 라이브 시작 알림톡 나눠 보내기(2026-12-16, 인수인계 A6)
//  예전: 잔액이 대상 수보다 적으면 한 명에게도 보내지 않았다.
//  지금: 잔액만큼 먼저 보내고, 나머지는 대기열(klivebox_live_notice_targets)에 두었다가 1분마다 100명씩 이어서 보낸다.
//   · 대상(2026-12-26): 구독자, [알림 받기]를 켠 사람(이 방송 신청·팔로우), 한 번이라도 구매한 회원, 그 셀러의 라이브 대문에서 로그인한 회원
//     단, 라이브 알림톡 수신을 끈 회원과 이 방송 알림을 직접 끈 회원에게는 보내지 않는다
//   · 순서: 방송 알림 신청자 → 구매자(최근 구매 먼저) → 대문·시청 로그인 → 구독자·팔로워
//   · 보내기 직전마다 방송이 아직 LIVE 인지, 받는 사람이 아직 수신 동의 상태인지 다시 확인한다
//   · 잔액이 떨어지면 멈추고 셀러에게 알린다. '자동 이어 보내기'를 켜 두면 충전 후 다음 1분 안에 이어서 보낸다
//  진행 상태는 설정 표(settings) live.notice.{liveId} 에 둔다.

export const NOTICE_BATCH = 100;
const RECENT_BUYER_DAYS = 90;
const USER_CHUNK = 5000; // 대상 회원이 많아도 한 번에 묻는 수를 나눈다
const STUCK_SENDING_MS = 10 * 60_000;

export type NoticeState = "IDLE" | "RUNNING" | "WAITING_BALANCE" | "DONE" | "STOPPED" | "FAILED";
export type NoticePlan = {
  state: NoticeState;
  autoResume: boolean;
  reason: string | null;
  billSellerId: string | null;
  startedAt: number | null;
  updatedAt: number | null;
  waitNotifiedAt: number | null; // 잔액 부족 알림을 보낸 시각(충전·재개되면 비움)
};
const EMPTY_PLAN: NoticePlan = { state: "IDLE", autoResume: true, reason: null, billSellerId: null, startedAt: null, updatedAt: null, waitNotifiedAt: null };
const planKey = (liveId: string) => `live.notice.${liveId}`;

export async function readNoticePlan(liveId: string): Promise<NoticePlan> {
  const row = await prisma.setting.findUnique({ where: { key: planKey(liveId) } }).catch(() => null);
  if (!row?.value) return { ...EMPTY_PLAN };
  try { return { ...EMPTY_PLAN, ...JSON.parse(row.value) }; } catch { return { ...EMPTY_PLAN }; }
}

async function writeNoticePlan(liveId: string, patch: Partial<NoticePlan>): Promise<NoticePlan> {
  const next = { ...(await readNoticePlan(liveId)), ...patch, updatedAt: Date.now() };
  const value = JSON.stringify(next);
  await prisma.setting.upsert({ where: { key: planKey(liveId) }, update: { value }, create: { key: planKey(liveId), value } });
  return next;
}

export async function setNoticeAutoResume(liveId: string, autoResume: boolean) {
  return writeNoticePlan(liveId, { autoResume });
}

type AudienceRow = { phone: string; name: string; userId: string; priority: number };

async function liveInfo(liveId: string) {
  return prisma.liveStream.findUnique({
    where: { id: liveId },
    select: { id: true, title: true, shareCode: true, status: true, kakaoNotified: true, sellerId: true, seller: { select: { shopName: true, slug: true } } },
  });
}

/** 이 셀러들에게서 한 번이라도 산 회원과 마지막 구매 시각 */
async function pastBuyers(sellerIds: string[]): Promise<Map<string, number>> {
  const [orders, forms] = await Promise.all([
    prisma.order.groupBy({
      by: ["userId"],
      where: { sellerId: { in: sellerIds }, paidAt: { not: null }, userId: { not: null } },
      _max: { paidAt: true },
    }),
    // 주문서: 카드 결제 완료 또는 입금 확인된 것
    prisma.socialOrder.groupBy({
      by: ["buyerUserId"],
      where: { sellerId: { in: sellerIds }, buyerUserId: { not: null }, isWaiting: false, OR: [{ paidAt: { not: null } }, { status: "CONFIRMED" }] },
      _max: { createdAt: true },
    }),
  ]);
  const last = new Map<string, number>();
  const add = (id: string | null, at: Date | null) => { if (id) last.set(id, Math.max(last.get(id) ?? 0, at?.getTime() ?? 0)); };
  for (const o of orders) add(o.userId, o._max.paidAt);
  for (const f of forms) add(f.buyerUserId, f._max.createdAt);
  return last;
}

/** 이 셀러들의 라이브 대문을 로그인한 상태로 열었거나 방송을 로그인해서 본 회원(기간 제한 없음) */
async function roomMembers(sellerIds: string[]): Promise<Set<string>> {
  const [visitors, viewers] = await Promise.all([
    roomVisitorsReady().then((ok) => ok
      ? prisma.liveRoomVisitor.findMany({ where: { sellerId: { in: sellerIds } }, select: { userId: true }, distinct: ["userId"] })
      : []),
    prisma.liveViewerLog.findMany({ where: { sellerId: { in: sellerIds }, userId: { not: null } }, select: { userId: true }, distinct: ["userId"] }),
  ]);
  return new Set([...visitors, ...viewers].map((v) => v.userId).filter((v): v is string => !!v));
}

/** 이 셀러를 구독한 회원 */
async function subscribers(sellerIds: string[]): Promise<string[]> {
  const ready = await subscriptionReady(prisma);
  const rows = ready ? await prisma.sellerSubscription.findMany({ where: { sellerId: { in: sellerIds } }, select: { userId: true } }) : [];
  return rows.map((r) => r.userId);
}

/** 지금 기준 알림톡 대상(수신 동의자만) — 우선순위 순서로 정렬, 전화번호 중복 제거 */
export async function buildNoticeAudience(liveId: string, sellerId: string) {
  const { liveAudience } = await import("@/lib/liveChannel");
  const aud = await liveAudience(liveId, sellerId);
  const select = {
    userId: true,
    user: { select: { name: true, phone: true } },
    liveReminders: { where: { liveStreamId: liveId, enabled: true }, select: { buyerId: true } },
  } as const;
  const [asked, buyerAt, members, subscribed] = await Promise.all([
    // [알림 받기]: 이 방송 신청 + 셀러 알림(팔로우) + 메인 셀러로 고른 회원
    prisma.buyerProfile.findMany({
      where: {
        liveAlimtalkOptIn: true,
        OR: [
          liveRecipients(liveId, aud.followerSellerIds, true),
          { primarySellerId: { in: aud.followerSellerIds }, liveReminders: { none: { liveStreamId: liveId } } },
        ],
      },
      select,
    }),
    pastBuyers(aud.customerSellerIds),
    roomMembers(aud.customerSellerIds),
    subscribers(aud.followerSellerIds),
  ]);
  const buyers = [...asked];
  const known = new Set(asked.map((b) => b.userId));
  const others = [...new Set([...buyerAt.keys(), ...members, ...subscribed])].filter((id) => !known.has(id));
  for (let i = 0; i < others.length; i += USER_CHUNK) {
    buyers.push(...await prisma.buyerProfile.findMany({
      where: { userId: { in: others.slice(i, i + USER_CHUNK) }, liveAlimtalkOptIn: true, liveReminders: { none: { liveStreamId: liveId } } },
      select,
    }));
  }
  const recentFrom = Date.now() - RECENT_BUYER_DAYS * 86_400_000;
  const rows: AudienceRow[] = [];
  const seen = new Set<string>();
  const ranked = buyers
    .map((b) => ({
      b,
      priority: b.liveReminders.length ? 0 : buyerAt.has(b.userId) ? 1 : members.has(b.userId) ? 2 : 3,
      recent: (buyerAt.get(b.userId) ?? 0) >= recentFrom ? 0 : 1,
    }))
    .sort((x, y) => x.priority - y.priority || x.recent - y.recent);
  for (const { b, priority } of ranked) {
    const phone = normalizePhone(b.user.phone);
    if (!phone || seen.has(phone)) continue;
    seen.add(phone);
    rows.push({ phone, name: (b.user.name || "고객님").slice(0, 100), userId: b.userId, priority });
  }
  const shownName = aud.channelName ? (aud.appearName ? `${aud.channelName}(${aud.appearName})` : aud.channelName) : null;
  return { rows, aud, shownName };
}

async function alimtalkBalance(sellerId: string) {
  const acc = await prisma.alimtalkAccount.findUnique({ where: { sellerId }, select: { balance: true } });
  return acc?.balance ?? 0;
}

async function noticeCounts(liveId: string) {
  const grouped = await prisma.liveNoticeTarget.groupBy({ by: ["status"], where: { liveStreamId: liveId }, _count: { _all: true } });
  const by = Object.fromEntries(grouped.map((g) => [g.status, g._count._all])) as Record<string, number>;
  const pending = (by.PENDING ?? 0) + (by.SENDING ?? 0);
  const sent = by.SENT ?? 0;
  const failed = by.FAILED ?? 0;
  const skipped = by.SKIPPED ?? 0;
  return { total: pending + sent + failed + skipped, pending, sent, failed, skipped };
}

/** 셀러 방송 관리 화면용 — 시작 전에는 예상 대상 수, 시작 후에는 진행 상황 */
export async function noticeOverview(liveId: string) {
  const live = await liveInfo(liveId);
  if (!live) return null;
  const plan = await readNoticePlan(liveId);
  const counts = await noticeCounts(liveId);
  let expected: number[] | null = null;
  let billSellerId = plan.billSellerId;
  if (live.status === "SCHEDULED" || counts.total === 0) {
    const { rows, aud } = await buildNoticeAudience(liveId, live.sellerId);
    expected = [0, 1, 2, 3].map((p) => rows.filter((r) => r.priority === p).length);
    billSellerId = aud.billSellerId;
  }
  if (!billSellerId) {
    const { channelRootId } = await import("@/lib/liveChannel");
    billSellerId = await channelRootId(live.sellerId).catch(() => live.sellerId);
  }
  const balance = await alimtalkBalance(billSellerId);
  return {
    status: live.status,
    plan: { state: plan.state, autoResume: plan.autoResume, reason: plan.reason },
    counts,
    expected: expected ? { total: expected.reduce((a, b) => a + b, 0), reminder: expected[0], buyer: expected[1], viewer: expected[2], follower: expected[3] } : null,
    balance,
    batch: NOTICE_BATCH,
  };
}

async function notifyWaiting(liveId: string, plan: NoticePlan, pending: number, balance: number) {
  if (plan.waitNotifiedAt || !plan.billSellerId) return;
  const seller = await prisma.sellerProfile.findUnique({ where: { id: plan.billSellerId }, select: { userId: true } });
  if (seller?.userId) {
    const how = plan.autoResume ? "충전하면 1분 안에 자동으로 이어서 보내요." : "충전한 뒤 방송 관리에서 [이어서 보내기]를 눌러 주세요.";
    await createNotification({
      userId: seller.userId,
      title: "알림톡 잔액이 부족해요",
      message: `라이브 알림톡 ${pending.toLocaleString("ko-KR")}명이 아직 남았어요(잔액 ${balance.toLocaleString("ko-KR")}건). ${how}`,
      type: "system",
      linkUrl: "/seller/alimtalk",
      eventKey: `live-notice-wait-${liveId}-${Date.now()}`,
    }).catch((e) => console.error("[noticeQueue] 알림 실패:", e?.message || e));
  }
  await writeNoticePlan(liveId, { waitNotifiedAt: Date.now() });
}

export type NoticeBatchResult = { sent: number; attempted: number; pending: number; state: NoticeState; reason: string | null };

/**
 * 대기열에서 한 묶음(최대 NOTICE_BATCH, 잔액 이내)을 보낸다.
 * 같은 방송을 크론과 버튼이 동시에 돌려도 같은 사람에게 두 번 가지 않게, 대상을 먼저 한 번의 UPDATE 로 선점한다.
 */
export async function sendNoticeBatch(liveId: string, opts: { manual?: boolean } = {}): Promise<NoticeBatchResult> {
  let plan = await readNoticePlan(liveId);
  const live = await liveInfo(liveId);
  const done = async (state: NoticeState, reason: string | null, sent = 0, attempted = 0): Promise<NoticeBatchResult> => {
    const pending = (await noticeCounts(liveId)).pending;
    if (state !== plan.state || reason !== plan.reason) plan = await writeNoticePlan(liveId, { state, reason });
    return { sent, attempted, pending, state, reason };
  };
  if (!live) return { sent: 0, attempted: 0, pending: 0, state: "STOPPED", reason: "라이브를 찾을 수 없어요." };
  if (plan.state === "STOPPED" && !opts.manual) return done("STOPPED", plan.reason);

  // 방송이 끝났으면 남은 사람에게는 보내지 않는다
  if (live.status !== "LIVE") {
    await prisma.liveNoticeTarget.updateMany({ where: { liveStreamId: liveId, status: "PENDING" }, data: { status: "SKIPPED" } });
    return done("STOPPED", "방송이 끝나 남은 알림은 보내지 않았어요.");
  }
  const billSellerId = plan.billSellerId ?? live.sellerId;
  const balance = await alimtalkBalance(billSellerId);
  const pendingNow = (await noticeCounts(liveId)).pending;
  if (pendingNow === 0) return done("DONE", null);
  if (balance <= 0) {
    const r = await done("WAITING_BALANCE", "알림톡 잔액이 없어 멈췄어요.");
    await notifyWaiting(liveId, plan, pendingNow, balance);
    return r;
  }

  const take = Math.min(NOTICE_BATCH, balance);
  const batchId = randomUUID();
  await prisma.$executeRaw`UPDATE klivebox_live_notice_targets SET status = 'SENDING', batchId = ${batchId}, sentAt = NOW(3)
    WHERE liveStreamId = ${liveId} AND status = 'PENDING' ORDER BY priority ASC, createdAt ASC, id ASC LIMIT ${take}`;
  const claimed = await prisma.liveNoticeTarget.findMany({ where: { batchId }, select: { id: true, phone: true, name: true, userId: true } });
  if (claimed.length === 0) return done(plan.state === "IDLE" ? "RUNNING" : plan.state, plan.reason);

  // 수신 동의를 끈 사람은 뺀다
  const userIds = claimed.map((c) => c.userId).filter((v): v is string => !!v);
  const consenting = new Set(
    (await prisma.buyerProfile.findMany({ where: { userId: { in: userIds }, liveAlimtalkOptIn: true }, select: { userId: true } })).map((b) => b.userId),
  );
  const optedOut = claimed.filter((c) => !c.userId || !consenting.has(c.userId)).map((c) => c.id);
  if (optedOut.length) await prisma.liveNoticeTarget.updateMany({ where: { id: { in: optedOut } }, data: { status: "SKIPPED", batchId: null } });
  const sendRows = claimed.filter((c) => c.userId && consenting.has(c.userId));
  if (sendRows.length === 0) return done("RUNNING", null);

  const { aud, shownName } = await (async () => {
    const { liveAudience } = await import("@/lib/liveChannel");
    const a = await liveAudience(liveId, live.sellerId);
    return { aud: a, shownName: a.channelName ? (a.appearName ? `${a.channelName}(${a.appearName})` : a.channelName) : live.seller.shopName };
  })();
  const recipients: AligoRecipient[] = sendRows.map((r) => ({ phone: r.phone, name: r.name }));
  const result = await sendTemplatedAlimtalk({
    purpose: "LIVE_START",
    variables: { "셀러명": shownName, "방송제목": live.title, shopid: aud.rootSlug ?? live.seller.slug, livecode: live.shareCode },
    recipients,
    sellerId: aud.billSellerId,
    liveStreamId: liveId,
  }).catch((e): Awaited<ReturnType<typeof sendTemplatedAlimtalk>> => ({ notified: false, reason: String(e?.message || e) }));
  const ids = sendRows.map((r) => r.id);

  if ((result.successCount ?? 0) > 0) {
    // 알리고는 묶음 단위로 접수 수만 알려 준다 — 접수된 묶음은 보낸 것으로 본다(다시 보내면 두 번 받는다)
    await prisma.liveNoticeTarget.updateMany({ where: { id: { in: ids } }, data: { status: "SENT", sentAt: new Date(), batchId: null } });
    const after = await noticeCounts(liveId);
    if (plan.waitNotifiedAt) plan = await writeNoticePlan(liveId, { waitNotifiedAt: null });
    return done(after.pending === 0 ? "DONE" : "RUNNING", null, result.successCount ?? 0, result.attempted ?? ids.length);
  }
  // 하나도 못 보냈으면 대상은 다시 대기로 돌려 둔다
  await prisma.liveNoticeTarget.updateMany({ where: { id: { in: ids } }, data: { status: "PENDING", batchId: null, sentAt: null } });
  if (result.blockedByBalance) {
    const r = await done("WAITING_BALANCE", "알림톡 잔액이 부족해 멈췄어요.");
    await notifyWaiting(liveId, plan, r.pending, result.balance ?? 0);
    return r;
  }
  // 알리고 미설정·템플릿 문제 등은 1분마다 다시 해도 같으니 멈춘다(셀러가 [재알림]으로 다시 시작)
  return done("FAILED", result.reason || "알림톡을 보내지 못했어요.");
}

/**
 * 방송 시작(자동) 또는 셀러의 [카카오알림·재알림](force)으로 대기열을 만들고 첫 묶음을 바로 보낸다.
 * force: 이미 보낸 방송이어도 대상 전체를 다시 넣는다.
 */
export async function startLiveNotice(liveId: string, opts: { force?: boolean } = {}) {
  const live = await liveInfo(liveId);
  if (!live) return { notified: false, reason: "라이브를 찾을 수 없습니다." };
  if (!opts.force && live.kakaoNotified) return { notified: false, reason: "이미 발송됨" };
  if (live.status !== "LIVE") return { notified: false, reason: "방송 중일 때만 보낼 수 있어요." };

  const { rows, aud } = await buildNoticeAudience(liveId, live.sellerId);
  if (rows.length === 0) return { notified: false, reason: "발송 대상 없음" };

  // 자동 발송은 플래그를 먼저 선점한다 — 시작 요청이 겹쳐도 두 번 나가지 않게
  if (!opts.force) {
    const claimed = await prisma.liveStream.updateMany({ where: { id: liveId, kakaoNotified: false }, data: { kakaoNotified: true } });
    if (claimed.count === 0) return { notified: false, reason: "이미 발송됨" };
  }

  await prisma.$transaction(async (tx) => {
    if (opts.force) await tx.liveNoticeTarget.deleteMany({ where: { liveStreamId: liveId, status: { not: "SENDING" } } });
    await tx.liveNoticeTarget.createMany({
      data: rows.map((r) => ({ liveStreamId: liveId, phone: r.phone, name: r.name, userId: r.userId, priority: r.priority })),
      skipDuplicates: true,
    });
  });
  await writeNoticePlan(liveId, { state: "RUNNING", reason: null, billSellerId: aud.billSellerId, startedAt: Date.now(), waitNotifiedAt: null });

  const first = await sendNoticeBatch(liveId, { manual: true });
  if (first.state === "FAILED" || (first.sent === 0 && first.state !== "WAITING_BALANCE" && first.pending === 0)) {
    // 하나도 못 보냈으면 선점을 풀어 다시 보낼 수 있게 한다
    if (!opts.force) await prisma.liveStream.update({ where: { id: liveId }, data: { kakaoNotified: false } }).catch(() => {});
    return { notified: false, reason: first.reason ?? undefined, attempted: rows.length, successCount: 0, failCount: rows.length };
  }
  if (opts.force && first.sent > 0) await prisma.liveStream.update({ where: { id: liveId }, data: { kakaoNotified: true } }).catch(() => {});
  return {
    notified: first.sent > 0,
    reason: first.state === "WAITING_BALANCE" ? first.reason ?? undefined : undefined,
    attempted: first.attempted,
    successCount: first.sent,
    failCount: Math.max(0, first.attempted - first.sent),
    total: rows.length,
    queued: first.pending,
    waitingBalance: first.state === "WAITING_BALANCE",
  };
}

/** 셀러가 [이어서 보내기] 또는 [그만 보내기] */
export async function resumeLiveNotice(liveId: string) {
  await writeNoticePlan(liveId, { state: "RUNNING", reason: null, waitNotifiedAt: null });
  return sendNoticeBatch(liveId, { manual: true });
}
export async function stopLiveNotice(liveId: string) {
  await writeNoticePlan(liveId, { state: "STOPPED", reason: "셀러가 남은 알림을 보내지 않기로 했어요." });
}

/** 1분 크론 — 대기 중인 방송마다 한 묶음씩 */
export async function runLiveNoticeQueue() {
  // 보내다 서버가 멈춰 '보내는 중'에 남은 줄은 보냈는지 알 수 없어 실패로 둔다(두 번 보내지 않게)
  const stuck = await prisma.liveNoticeTarget.updateMany({
    where: { status: "SENDING", sentAt: { lt: new Date(Date.now() - STUCK_SENDING_MS) } },
    data: { status: "FAILED", batchId: null },
  });
  const lives = await prisma.liveNoticeTarget.groupBy({ by: ["liveStreamId"], where: { status: "PENDING" } });
  const results: Record<string, NoticeBatchResult | string> = {};
  for (const { liveStreamId } of lives) {
    const plan = await readNoticePlan(liveStreamId);
    if (plan.state === "FAILED" || plan.state === "STOPPED") {
      // 방송이 끝났으면 정리만 한다
      const st = await prisma.liveStream.findUnique({ where: { id: liveStreamId }, select: { status: true } });
      if (st?.status !== "LIVE") await prisma.liveNoticeTarget.updateMany({ where: { liveStreamId, status: "PENDING" }, data: { status: "SKIPPED" } });
      results[liveStreamId] = `skip:${plan.state}`;
      continue;
    }
    if (plan.state === "WAITING_BALANCE" && !plan.autoResume) {
      const st = await prisma.liveStream.findUnique({ where: { id: liveStreamId }, select: { status: true } });
      if (st?.status !== "LIVE") await sendNoticeBatch(liveStreamId); // 끝난 방송 정리
      results[liveStreamId] = "waiting";
      continue;
    }
    try {
      results[liveStreamId] = await sendNoticeBatch(liveStreamId);
    } catch (e: any) {
      results[liveStreamId] = `error:${String(e?.message || e)}`;
    }
  }
  return { stuckFailed: stuck.count, lives: lives.length, results };
}
