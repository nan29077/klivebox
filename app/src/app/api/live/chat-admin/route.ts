import { NextRequest, NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { invalidateHotCache } from "@/lib/hotCache";
import { isFacebookMessage } from "@/lib/livePlatform";
import { cancelCountdown, recentChatEffects, sendChatEffect } from "@/lib/live/productEvents";
import { activeMute, readBannedWords, readChannel, readRoom, saveBannedWords, updateChannel, updateRoom } from "@/lib/live/chatControl";
import { attachChatProfiles } from "@/lib/live/chatProfiles";
import {
  BLOCK_MAX, FLOOD_OPTIONS, MUTE_OPTIONS, PIN_MAX, QUICK_MAX, QUICK_TEXT_MAX, SLOW_OPTIONS, chatIntent,
} from "@/lib/live/chatShared";
import { EFFECT_COOLDOWN_MS, countdownEnd, effectInputProblem, isCountdownSeconds, nextEffectAt } from "@/lib/live/chatEffects";

export const dynamic = "force-dynamic";

// 진행자 [채팅 관리](2026-12-16) — 채팅·효과·설정·통계. 방송 주인 셀러와 최고관리자만 쓸 수 있다.

async function requireHost(liveId: unknown) {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 }) };
  if (typeof liveId !== "string" || !liveId) return { error: NextResponse.json({ error: "방송을 찾을 수 없어요." }, { status: 400 }) };
  const live = await prisma.liveStream.findUnique({
    where: { id: liveId },
    select: { id: true, sellerId: true, status: true, seller: { select: { userId: true, shopName: true, shopLogo: true, user: { select: { avatar: true } } } } },
  });
  if (!live) return { error: NextResponse.json({ error: "방송을 찾을 수 없어요." }, { status: 404 }) };
  const role = session.user.role;
  if (role !== "SUPER_ADMIN") {
    if (role !== "SELLER") return { error: NextResponse.json({ error: "방송 주인만 쓸 수 있어요." }, { status: 403 }) };
    const blocked = await influencerApiBlock(session);
    if (blocked) return { error: blocked };
    const me = await prisma.sellerProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } });
    if (!me || me.id !== live.sellerId) return { error: NextResponse.json({ error: "방송 주인만 쓸 수 있어요." }, { status: 403 }) };
  }
  return { live, session };
}

export async function GET(req: NextRequest) {
  const liveId = new URL(req.url).searchParams.get("liveId");
  const host = await requireHost(liveId);
  if ("error" in host) return host.error;
  const { live } = host;
  // 참여자 수·많이 쓴 사람에는 방송 주인(셀러 본인) 채팅을 넣지 않는다(2026-12-17). 사이트 밖(YouTube 등) 채팅은 회원 id 가 없어 그대로 센다.
  const viewerOnly = {
    liveStreamId: live.id, isSystem: false, isBot: false, isManager: false,
    OR: [{ userId: null }, { userId: { not: live.seller.userId } }],
  };
  const [room, channel, bannedWords, rows, total, hiddenCount, participants, top, effects] = await Promise.all([
    readRoom(live.id),
    readChannel(live.sellerId),
    readBannedWords(live.sellerId),
    prisma.liveChatMessage.findMany({ where: { liveStreamId: live.id }, orderBy: { createdAt: "desc" }, take: 200 }),
    prisma.liveChatMessage.count({ where: { liveStreamId: live.id, isSystem: false, isBot: false } }),
    prisma.liveChatMessage.count({ where: { liveStreamId: live.id, isHidden: true } }),
    prisma.liveChatMessage.groupBy({ by: ["nickname"], where: viewerOnly }),
    prisma.liveChatMessage.groupBy({
      by: ["userId", "nickname"],
      where: viewerOnly,
      _count: { _all: true },
      orderBy: { _count: { id: "desc" } },
      take: 5,
    }),
    live.status === "LIVE" ? recentChatEffects(live.id) : [],
  ]);
  const messages = await attachChatProfiles(
    rows.map(m => ({
      id: m.id, userId: m.userId, nickname: m.nickname, message: m.message, createdAt: m.createdAt,
      isManager: m.isManager, isSystem: m.isSystem, isBot: m.isBot, isYoutube: m.isYoutube, isSms: m.isSms,
      isFacebook: isFacebookMessage(m), isHidden: m.isHidden,
    })),
    { userIds: [live.seller.userId], shopName: live.seller.shopName, image: live.seller.shopLogo || live.seller.user?.avatar || null },
  );
  const now = Date.now();
  const mutes = Object.entries(room.mutes)
    .filter(([userId]) => activeMute(room, userId) !== null)
    .map(([userId, m]) => ({ userId, nickname: m.nickname, until: m.until }));
  return NextResponse.json({
    live: { id: live.id, status: live.status, sellerId: live.sellerId },
    room: { pin: room.pin, frozen: room.frozen, slowSeconds: room.slowSeconds, mutes },
    channel: { quickPhrases: channel.quickPhrases, floodSeconds: channel.floodSeconds, blocked: channel.blocked },
    bannedWords,
    messages: messages.map(m => ({ ...m, intent: m.isSystem || m.isBot || m.isManager ? null : chatIntent(m.message) })),
    stats: {
      total, hidden: hiddenCount, participants: participants.length,
      top: top.map(t => ({ userId: t.userId, nickname: t.nickname, count: t._count._all })),
    },
    serverTime: now,
    nextEffectAt: nextEffectAt(effects),
    countdownEnd: effects.reduce((end, item) => Math.max(end, countdownEnd(item)), 0),
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const host = await requireHost(body.liveId);
  if ("error" in host) return host.error;
  const { live, session } = host;
  const action = String(body.action || "");
  const done = (extra: Record<string, unknown> = {}) => {
    invalidateHotCache("live-detail:");
    return NextResponse.json({ ok: true, ...extra });
  };
  const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

  switch (action) {
    case "pin": {
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text) return bad("고정할 공지를 넣어 주세요.");
      if (text.length > PIN_MAX) return bad(`고정 공지는 ${PIN_MAX}자까지 넣을 수 있어요.`);
      await updateRoom(live.id, r => ({ ...r, pin: { text, at: Date.now() } }));
      return done();
    }
    case "unpin":
      await updateRoom(live.id, r => ({ ...r, pin: null }));
      return done();
    case "freeze":
      await updateRoom(live.id, r => ({ ...r, frozen: !!body.frozen }));
      return done();
    case "slow": {
      const sec = Number(body.seconds);
      if (!(SLOW_OPTIONS as readonly number[]).includes(sec)) return bad("느린 채팅 간격을 다시 골라 주세요.");
      await updateRoom(live.id, r => ({ ...r, slowSeconds: sec }));
      return done();
    }
    case "mute": {
      const userId = typeof body.userId === "string" ? body.userId : "";
      const opt = MUTE_OPTIONS.find(o => o.id === body.duration);
      if (!userId) return bad("사이트 회원 채팅만 채팅 금지할 수 있어요.");
      if (!opt) return bad("채팅 금지 시간을 골라 주세요.");
      if (userId === session.user!.id || userId === live.seller.userId) return bad("본인 계정은 채팅 금지할 수 없어요.");
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true } });
      if (!user) return bad("사이트 회원 채팅만 채팅 금지할 수 있어요.");
      const nickname = String(body.nickname || user.name || "회원").slice(0, 30);
      await updateRoom(live.id, r => ({ ...r, mutes: { ...r.mutes, [userId]: { until: opt.ms === null ? 0 : Date.now() + opt.ms, nickname } } }));
      return done();
    }
    case "unmute": {
      const userId = typeof body.userId === "string" ? body.userId : "";
      await updateRoom(live.id, r => {
        const mutes = { ...r.mutes };
        delete mutes[userId];
        return { ...r, mutes };
      });
      return done();
    }
    case "block": {
      const userId = typeof body.userId === "string" ? body.userId : "";
      if (!userId) return bad("사이트 회원 채팅만 차단할 수 있어요.");
      if (userId === session.user!.id || userId === live.seller.userId) return bad("본인 계정은 차단할 수 없어요.");
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true } });
      if (!user) return bad("사이트 회원 채팅만 차단할 수 있어요.");
      const nickname = String(body.nickname || user.name || "회원").slice(0, 30);
      let full = false;
      await updateChannel(live.sellerId, c => {
        if (c.blocked.some(b => b.userId === userId)) return c;
        if (c.blocked.length >= BLOCK_MAX) { full = true; return c; }
        return { ...c, blocked: [...c.blocked, { userId, nickname, at: Date.now() }] };
      });
      if (full) return bad(`차단은 ${BLOCK_MAX}명까지 할 수 있어요. 차단 목록에서 정리한 뒤 다시 해 주세요.`);
      // 차단하면서 그 사람의 이 방송 채팅을 모두 가릴 수 있다
      let hidden = 0;
      if (body.hideAll) {
        const r = await prisma.liveChatMessage.updateMany({ where: { liveStreamId: live.id, userId }, data: { isHidden: true } });
        hidden = r.count;
      }
      return done({ hidden });
    }
    case "unblock": {
      const userId = typeof body.userId === "string" ? body.userId : "";
      await updateChannel(live.sellerId, c => ({ ...c, blocked: c.blocked.filter(b => b.userId !== userId) }));
      return done();
    }
    case "hide":
    case "unhide": {
      const messageId = typeof body.messageId === "string" ? body.messageId : "";
      const r = await prisma.liveChatMessage.updateMany({ where: { id: messageId, liveStreamId: live.id }, data: { isHidden: action === "hide" } });
      if (r.count === 0) return bad("채팅을 찾을 수 없어요.", 404);
      return done();
    }
    case "settings": {
      const out: Record<string, unknown> = {};
      if (body.bannedWords !== undefined) out.bannedWords = await saveBannedWords(live.sellerId, body.bannedWords);
      if (body.quickPhrases !== undefined || body.floodSeconds !== undefined) {
        const quick = Array.isArray(body.quickPhrases)
          ? Array.from(new Set(body.quickPhrases.map((q: unknown) => String(q ?? "").trim().slice(0, QUICK_TEXT_MAX)).filter(Boolean))).slice(0, QUICK_MAX) as string[]
          : undefined;
        const flood = body.floodSeconds !== undefined ? Number(body.floodSeconds) : undefined;
        if (flood !== undefined && !(FLOOD_OPTIONS as readonly number[]).includes(flood)) return bad("도배 방지 간격을 다시 골라 주세요.");
        const c = await updateChannel(live.sellerId, c => ({ ...c, ...(quick ? { quickPhrases: quick } : {}), ...(flood !== undefined ? { floodSeconds: flood } : {}) }));
        out.quickPhrases = c.quickPhrases;
        out.floodSeconds = c.floodSeconds;
      }
      return done(out);
    }
    case "effect": {
      if (live.status !== "LIVE") return bad("방송 중에만 효과를 보낼 수 있어요.");
      const problem = effectInputProblem(body.effect, body.text, body.seconds);
      if (problem) return bad(problem);
      // 같은 방송 효과는 4초에 한 번(2026-12-17: 서버 여러 대에서도 지켜지게 DB 기준)
      const sent = await sendChatEffect(live.id, () => ({
        id: `${live.id.slice(-6)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        effect: String(body.effect),
        ...(body.effect === "countdown" && isCountdownSeconds(body.seconds) ? { seconds: body.seconds } : {}),
        text: typeof body.text === "string" ? body.text.trim() : "",
        intensity: body.intensity === "soft" ? "soft" as const : "normal" as const,
        at: Date.now(),
      }), EFFECT_COOLDOWN_MS);
      if (!sent.effect) return bad(`효과가 진행 중이에요. ${Math.ceil(sent.waitMs / 1000)}초 뒤에 다시 보내 주세요.`, 429);
      const effect = sent.effect;
      return done({ effect, serverTime: Date.now() });
    }
    case "effect-cancel": {
      const cancelled = await cancelCountdown(live.id);
      if (!cancelled) return bad("진행 중인 카운트다운이 없어요.", 409);
      return done({ effect: cancelled, serverTime: Date.now() });
    }
    default:
      return bad("알 수 없는 요청이에요.");
  }
}
