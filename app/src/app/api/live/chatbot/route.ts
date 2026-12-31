import { NextRequest, NextResponse } from "next/server";
import { sendBotMessagesToFacebook } from "@/lib/facebook/chat";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { pushLiveChat } from "@/lib/live/chatPush";
import { viewerLivePrices } from "@/lib/live/priceServer";
import { liveSaleStates } from "@/lib/productAccess";
import { getValidYoutubeAccessToken, fetchLiveChatIdWithToken, sendYoutubeChatMessage } from "@/lib/youtubeOAuth";
import { withForwardPrefix } from "@/lib/youtubeChatForward";
import { isMissingDbColumnError } from "@/lib/prismaErrors";
import { youtubeQuotaRatio } from "@/lib/youtube/quota";
import { simulcastVideoId } from "@/lib/simulcast";
import { directYoutubeChatId } from "@/lib/youtube/directChat";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { FB_MESSAGE_PREFIX } from "@/lib/livePlatform";

// AI 채팅 봇 엔진 (tick 방식)
// 셀러 라이브 관리 페이지가 라이브 진행 중 주기적으로 호출하면(약 20초 간격)
// 마지막 처리 시점 이후의 앱 채팅 + YouTube 채팅을 분석해 봇 메시지를 앱 채팅에 발송한다.
// - 봇 메시지는 K 라이브 박스 앱 채팅에 표시 (isBot=true)
// - 셀러가 YouTube OAuth(youtube.force-ssl) 연결 + "YouTube로 전송" 옵션 ON 시
//   liveChat/messages insert 로 YouTube 채팅에도 동시 전송 (토큰 만료 시 자동 갱신)

const BOT_NICKNAME = "AI셀러봇";
const MAX_MESSAGES_PER_TICK = 5;

interface KeywordRule { keyword: string; response: string }
interface FaqRule { question: string; answer: string }
interface IncomingMsg { nickname: string; message: string }

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

function extractYoutubeVideoId(url: string): string | null {
  const patterns = [
    /youtube\.com\/watch\?(?:[^#]*&)?v=([^&?#]+)/,
    /youtu\.be\/([^?]+)/,
    /youtube\.com\/live\/([^?/]+)/,
    /youtube\.com\/embed\/([^?/]+)/,
  ];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return match[1];
  }
  return null;
}

// YouTube 채팅은 youtube-sync 가 서비스 공용 키로 이미 앱 채팅(isYoutube=true)에 모아 두므로,
// 봇은 YouTube 를 따로 부르지 않고 저장된 메시지를 읽는다(쿼터를 두 번 쓰지 않음).
// YouTube 메시지는 게시 시각으로 저장돼 늦게 들어올 수 있어 조금 넓게 읽고, 처리한 id 는 기억해 두 번 응답하지 않는다.
const YT_LOOKBACK_MS = 30_000;
const gseen = globalThis as unknown as { __botYtSeen?: Map<string, Set<string>>; __botFbSeen?: Map<string, Set<string>> };
const ytSeen: Map<string, Set<string>> = gseen.__botYtSeen ?? (gseen.__botYtSeen = new Map());
// Facebook 댓글도 Facebook에서 단 시각으로 저장되고(facebook-sync 5초 간격) 늦게 들어올 수 있어, YouTube와 같은 방식으로
// 조금 넓게 읽고 처리한 id 를 기억한다 (2026-11-30 — 늦게 들어온 댓글을 봇이 건너뛰던 문제 수정)
const FB_LOOKBACK_MS = 30_000;
const fbSeen: Map<string, Set<string>> = gseen.__botFbSeen ?? (gseen.__botFbSeen = new Map());

// interval(분) 경과 여부
function isDue(last: Date | null, intervalMinutes: number, now: Date): boolean {
  if (!last) return true;
  return now.getTime() - last.getTime() >= intervalMinutes * 60_000;
}

export async function POST(req: NextRequest) {
  try {
    return await handleTick(req);
  } catch (e) {
    // 새 컬럼(isYoutube 등) 미반영 DB(prisma db push 전)에서는 봇 틱을 건너뛴다
    if (isMissingDbColumnError(e)) return NextResponse.json({ skipped: "db_not_migrated" });
    console.error("[live/chatbot]", e);
    return NextResponse.json({ error: "봇 처리 중 오류가 발생했습니다." }, { status: 500 });
  }
}

async function handleTick(req: NextRequest) {
  const session = await auth();
  if (!session || session.user?.role !== "SELLER") {
    return NextResponse.json({ error: "라이브 셀러만 접근 가능" }, { status: 403 });
  }
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id } });
  if (!seller) return NextResponse.json({ error: "라이브 셀러 프로필 없음" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const liveId = String(body.liveId || "");
  if (!liveId) return NextResponse.json({ error: "liveId가 필요합니다." }, { status: 400 });

  const config = await prisma.chatBotConfig.findUnique({ where: { sellerId: seller.id } });
  if (!config || !config.enabled) return NextResponse.json({ skipped: "봇 비활성" });

  const live = await prisma.liveStream.findUnique({
    where: { id: liveId },
    include: {
      products: {
        where: { isVisible: true }, // 노출을 끈 상품은 셀러봇이 안내하지 않는다(2026-12-03)
        include: { product: { select: { name: true, basePrice: true } } },
        orderBy: { sortOrder: "asc" },
      },
      coupons: true,
    },
  });
  if (!live || live.sellerId !== seller.id) return NextResponse.json({ error: "권한 없음" }, { status: 403 });
  if (live.status !== "LIVE") return NextResponse.json({ skipped: "라이브 중이 아님" });

  const now = new Date();

  // 라이브가 바뀌면 커서 리셋 (첫 틱: 백로그 스킵, 주기 메시지는 interval 후 시작)
  const isNewLive = config.activeLiveId !== live.id;
  let lastProcessedAt = isNewLive ? now : (config.lastProcessedAt ?? new Date(now.getTime() - 60_000));
  let lastNudgeAt = isNewLive ? now : config.lastNudgeAt;
  let lastStatsAt = isNewLive ? now : config.lastStatsAt;
  let lastCouponAt = isNewLive ? now : config.lastCouponAt;
  let ytLiveChatId = (isNewLive ? null : config.ytLiveChatId) ?? live.ytLiveChatId ?? null;
  let ytPageToken = isNewLive ? null : config.ytPageToken;

  const botMessages: string[] = [];

  // ── 신규 앱 채팅 수집 (봇/시스템/매니저/숨김 제외)
  const newMsgs = isNewLive
    ? []
    : await prisma.liveChatMessage.findMany({
        where: {
          liveStreamId: live.id,
          createdAt: { gt: lastProcessedAt },
          isBot: false,
          isSystem: false,
          isManager: false,
          isHidden: false,
          // YouTube 채팅은 아래에서 별도 커서로 직접 수집하므로 앱 채팅 집계에서 제외 (이중 처리 방지)
          isYoutube: false,
          // Facebook 댓글(ytMessageId 가 "fb:" 로 시작)도 아래에서 넓게 따로 읽는다. 일반 채팅은 ytMessageId 가 비어 있다.
          OR: [{ ytMessageId: null }, { NOT: { ytMessageId: { startsWith: FB_MESSAGE_PREFIX } } }],
        },
        orderBy: { createdAt: "asc" },
        take: 500,
      });

  // ── Facebook 댓글 수집 (Facebook 방송일 때) — 늦게 저장된 댓글도 놓치지 않게 30초 넓게 읽고, 처리한 id 는 다시 쓰지 않는다.
  // 앱 채팅과 똑같이 다룬다(인사·키워드·상품 안내·스팸 숨김) — 지금까지와 같은 동작.
  if (isNewLive) fbSeen.delete(live.id);
  if (!isNewLive && live.platform === "FACEBOOK") {
    const seen = fbSeen.get(live.id) ?? new Set<string>();
    if (!fbSeen.has(live.id)) fbSeen.set(live.id, seen);
    const fbRows = await prisma.liveChatMessage.findMany({
      where: {
        liveStreamId: live.id,
        isBot: false,
        isSystem: false,
        isManager: false,
        isHidden: false,
        isYoutube: false,
        ytMessageId: { startsWith: FB_MESSAGE_PREFIX },
        createdAt: { gt: new Date(lastProcessedAt.getTime() - FB_LOOKBACK_MS) },
      },
      orderBy: { createdAt: "asc" },
      take: 200,
    });
    const freshFb = fbRows.filter((r) => !seen.has(r.id));
    freshFb.forEach((r) => seen.add(r.id));
    if (seen.size > 2000) fbSeen.set(live.id, new Set(Array.from(seen).slice(-1000)));
    newMsgs.push(...freshFb);
  }
  if (fbSeen.size > 200) for (const k of Array.from(fbSeen.keys()).slice(0, 100)) fbSeen.delete(k);

  // ── YouTube 채팅 수집 (youtube-sync 가 저장한 메시지 — 키워드 감지에만 사용)
  let ytMsgs: IncomingMsg[] = [];
  // YouTube 방송이면 그 영상, 자체 송출이면 YouTube 동시 송출 영상(있을 때) 또는 셀러가 직접 켠 YouTube 방송의 채팅방
  const videoId = live.platform === "IVS" ? await simulcastVideoId(live.id) : live.externalUrl ? extractYoutubeVideoId(live.externalUrl) : null;
  const directChatId = live.platform === "IVS" && !videoId ? (await directYoutubeChatId(live)).chatId : null;
  if (directChatId) ytLiveChatId = directChatId;
  if (isNewLive) ytSeen.delete(live.id);
  if (!isNewLive && (videoId || directChatId)) {
    const seen = ytSeen.get(live.id) ?? new Set<string>();
    if (!ytSeen.has(live.id)) ytSeen.set(live.id, seen);
    const rows = await prisma.liveChatMessage.findMany({
      where: { liveStreamId: live.id, isYoutube: true, isHidden: false, createdAt: { gt: new Date(lastProcessedAt.getTime() - YT_LOOKBACK_MS) } },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: { id: true, nickname: true, message: true },
    });
    const fresh = rows.filter((r) => !seen.has(r.id));
    fresh.forEach((r) => seen.add(r.id));
    if (seen.size > 2000) ytSeen.set(live.id, new Set(Array.from(seen).slice(-1000)));
    ytMsgs = fresh.map((r) => ({ nickname: r.nickname, message: r.message }));
  }
  if (ytSeen.size > 200) for (const k of Array.from(ytSeen.keys()).slice(0, 100)) ytSeen.delete(k);

  // ── 4. 스팸/욕설 필터: 앱 채팅은 자동 숨김 + 경고, YouTube 채팅은 응답 대상에서만 제외
  const banned = config.spamFilterEnabled ? parseJson<string[]>(config.bannedWords, []).filter(Boolean) : [];
  const containsBanned = (text: string) => banned.some(w => text.includes(w));
  let cleanAppMsgs = newMsgs;
  if (banned.length > 0) {
    const offenders = newMsgs.filter(m => containsBanned(m.message));
    if (offenders.length > 0) {
      await prisma.liveChatMessage.updateMany({
        where: { id: { in: offenders.map(o => o.id) } },
        data: { isHidden: true },
      });
      botMessages.push("부적절한 표현이 감지되어 일부 메시지가 숨김 처리되었어요. 클린한 채팅 부탁드립니다!");
      cleanAppMsgs = newMsgs.filter(m => !containsBanned(m.message));
    }
    ytMsgs = ytMsgs.filter(m => !containsBanned(m.message));
  }
  const combined: IncomingMsg[] = [
    ...cleanAppMsgs.map(m => ({ nickname: m.nickname, message: m.message })),
    ...ytMsgs,
  ];

  // ── 1. 자동 인사: 이 라이브에서 처음 채팅한 시청자 환영
  if (config.greetingEnabled && cleanAppMsgs.length > 0) {
    const nicknames = Array.from(new Set(cleanAppMsgs.map(m => m.nickname))).slice(0, 10);
    const newcomers: string[] = [];
    for (const nick of nicknames) {
      const earlier = await prisma.liveChatMessage.count({
        // 이번에 처리하는 메시지 자신은 빼고 센다 (늦게 들어온 Facebook 댓글은 createdAt 이 lastProcessedAt 보다 앞설 수 있음)
        where: { liveStreamId: live.id, nickname: nick, isBot: false, createdAt: { lte: lastProcessedAt }, id: { notIn: cleanAppMsgs.map(m => m.id) } },
      });
      if (earlier === 0) newcomers.push(nick);
    }
    if (newcomers.length > 0) {
      const greet = config.greetingMessage?.trim() || "환영합니다! 즐거운 라이브 되세요";
      botMessages.push(`@${newcomers.slice(0, 3).join("님, @")}님 ${greet}`);
    }
  }

  // ── 2 + 5. 키워드 자동 응답 & FAQ 자동 응답 (contains 매칭, 응답 중복 제거)
  const rules: KeywordRule[] = [
    ...(config.keywordEnabled ? parseJson<KeywordRule[]>(config.keywords, []) : []),
    ...(config.faqEnabled
      ? parseJson<FaqRule[]>(config.faqs, []).map(f => ({ keyword: f.question, response: f.answer }))
      : []),
  ].filter(r => r.keyword?.trim() && r.response?.trim());
  if (rules.length > 0 && combined.length > 0) {
    const matchedResponses = new Set<string>();
    for (const msg of combined) {
      for (const r of rules) {
        if (msg.message.includes(r.keyword.trim())) matchedResponses.add(r.response.trim());
      }
    }
    botMessages.push(...Array.from(matchedResponses).slice(0, 3).map(resp => resp));
  }

  // ── 3. 상품 정보 자동 안내 ("N번 상품", "가격/얼마", "재고/품절")
  if (config.productInfoEnabled && combined.length > 0 && live.products.length > 0) {
    for (const msg of combined) {
      const numMatch = msg.message.match(/(\d+)\s*번/);
      const stockQuestion = /재고|품절|남았/.test(msg.message);
      if (!(numMatch && /상품|제품|아이템|뭐예요|뭐에요/.test(msg.message)) &&
          !/가격|얼마/.test(msg.message) && !stockQuestion) continue;
      // 숨긴 번호는 빈 번호로 남긴다. 해당 번호가 없으면 다른 상품의 가격을 답하지 않는다.
      const lp = numMatch
        ? live.products.find(p => p.sortOrder + 1 === Number(numMatch[1]))
        : live.products.find(p => p.isActive);
      if (!lp) {
        botMessages.push(numMatch ? "현재 목록에 없는 번호예요. 화면의 상품 번호를 확인해 주세요." : "문의하실 상품 번호를 함께 알려주세요.");
        break;
      }
      const [states, prices] = await Promise.all([
        liveSaleStates(live.sellerId, [lp.productId]), viewerLivePrices(live, [lp]),
      ]);
      const state = states.get(lp.productId);
      const special = prices.get(lp.productId)?.livePrice;
      const label = `${lp.sortOrder + 1}번 상품 「${lp.product.name}」`;
      if (state !== "ON") botMessages.push(`${label}은 현재 ${state === "SOLD_OUT" ? "품절" : "판매 종료"}입니다.`);
      else if (stockQuestion) botMessages.push(`${label}의 옵션별 재고는 상품 상세에서 확인해 주세요.`);
      else botMessages.push(`${label}은 ${special ? "라이브 특가 " : ""}${(special ?? Number(lp.product.basePrice)).toLocaleString()}원이에요!`);
      break;
    }
  }

  // ── 6. 구매 유도 메시지 (주기)
  if (config.purchaseNudgeEnabled && isDue(lastNudgeAt, config.purchaseNudgeInterval, now)) {
    botMessages.push(`${config.purchaseNudgeMessage?.trim() || "지금 구매하시면 라이브 특가 적용! 화면의 상품을 확인해보세요"}`);
    lastNudgeAt = now;
  }

  // ── 7. 라이브 통계 공지 (주기)
  if (config.statsEnabled && isDue(lastStatsAt, config.statsInterval, now)) {
    botMessages.push(`현재 시청자 ${live.viewerCount.toLocaleString()}명 · 좋아요 ${live.likeCount.toLocaleString()}개! 함께해 주셔서 감사합니다`);
    lastStatsAt = now;
  }

  // ── 8. 쿠폰 코드 자동 공지 (주기)
  if (config.couponEnabled && live.coupons.length > 0 && isDue(lastCouponAt, config.couponInterval, now)) {
    const couponText = live.coupons
      .filter(c => c.maxCount == null || c.issuedCount < c.maxCount)
      .slice(0, 3)
      .map(c => `[${c.code}] ${Number(c.discountValue).toLocaleString()}${c.discountType === "PERCENT" ? "%" : "원"} 할인`)
      .join(" · ");
    if (couponText) botMessages.push(`라이브 쿠폰 안내! ${couponText} — 쿠폰 탭에서 받아가세요`);
    lastCouponAt = now;
  }

  // ── 발송: 최근 2분 내 동일 봇 메시지는 스킵(도배 방지), 틱당 최대 5건
  const recentBot = await prisma.liveChatMessage.findMany({
    where: { liveStreamId: live.id, isBot: true, createdAt: { gt: new Date(now.getTime() - 2 * 60_000) } },
    select: { message: true },
  });
  const recentSet = new Set(recentBot.map(b => b.message));
  const toSend = Array.from(new Set(botMessages)).filter(m => !recentSet.has(m)).slice(0, MAX_MESSAGES_PER_TICK);

  if (toSend.length > 0) {
    await prisma.liveChatMessage.createMany({
      data: toSend.map(m => ({ liveStreamId: live.id, nickname: BOT_NICKNAME, message: m, isBot: true })),
    });
    pushLiveChat(live.id, now);
  }

  // ── YouTube 채팅 동시 전송 (OAuth 연결 + "YouTube로 전송" ON + 라이브 채팅 확보 시)
  let ytSent = 0;
  // YouTube 채팅 쓰기는 1건에 50단위로 비싸서, 서비스 쿼터가 70% 넘게 쓰였으면 앱 채팅에만 보낸다.
  const ytWriteAllowed = (await youtubeQuotaRatio()) < 0.7;
  if (toSend.length > 0 && config.youtubeSendEnabled && (videoId || directChatId) && ytWriteAllowed) {
    let accessToken = await getValidYoutubeAccessToken(seller.id);
    if (accessToken) {
      // API 키 폴링으로 확보한 liveChatId 재사용, 없으면 OAuth 로 조회
      let chatId = ytLiveChatId;
      if (!chatId && videoId) {
        chatId = await fetchLiveChatIdWithToken(videoId, accessToken);
        if (chatId) ytLiveChatId = chatId;
      }
      if (chatId) {
        for (const m of toSend) {
          // 프리픽스를 붙여야 (1) 봇 메시지임이 구분되고 (2) 폴링으로 되돌아온 메시지를
          // youtube-sync 에코 필터가 걸러내 사이트 채팅에 중복 표시되지 않는다.
          const result = await sendYoutubeChatMessage(seller.id, chatId, withForwardPrefix(m), accessToken);
          accessToken = result.accessToken; // 갱신된 토큰 재사용
          if (result.ok) ytSent += 1;
          else break; // 연속 실패 시 중단 (쿼터/권한 문제)
        }
      }
    }
  }

  // ── Facebook 댓글 동시 전송 (Facebook 방송 + 채널 연동에서 "챗봇 메시지 Facebook으로 보내기" ON) — 2026-11-30
  let fbSent = 0;
  if (toSend.length > 0 && live.platform === "FACEBOOK") fbSent = await sendBotMessagesToFacebook(live.id, BOT_NICKNAME, toSend);

  // 커서 저장
  await prisma.chatBotConfig.update({
    where: { id: config.id },
    data: { activeLiveId: live.id, lastProcessedAt: now, lastNudgeAt, lastStatsAt, lastCouponAt, ytLiveChatId, ytPageToken },
  });

  return NextResponse.json({ sent: toSend.length, ytSent, fbSent, messages: toSend });
}
