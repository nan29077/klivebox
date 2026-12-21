import {viewerPurchases} from "@/lib/purchaseOverlay";
import { hasActiveLease } from "@/lib/klive/lease";
import { notifyShow } from "@/lib/klive/events";
import { readRoomEffect } from "@/lib/live/roomEffectServer";
import { liveCouponExpired } from "@/lib/live/couponExpiry";
import { LIVE_SLOGAN_MAX, normalizeLiveSlogan } from "@/lib/live/share";
import { readRoomTitle } from "@/lib/live/room";
import { NextRequest, NextResponse } from "next/server";
import { integrationNotReady } from "@/lib/integrations";
import { liveProductProblemMessage, liveSaleStates } from "@/lib/productAccess";
import { parseLiveSiteSettings } from "@/lib/liveSiteSettings";
import { LIVE_PRICE_GRACE_MINUTES, livePriceWindowOpen, shownLivePrice } from "@/lib/live/price";
import { lockLiveProducts } from "@/lib/live/productLock";
import { liveProductEvents, notifyLiveProducts, publishLivePause, recentChatEffects } from "@/lib/live/productEvents";
import { livePriceInputProblem, livePriceToSave, hasLivePriceInput, viewerLivePrices, livePriceIssues } from "@/lib/live/priceServer";
import { startSimulcast } from "@/lib/simulcast";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { notifyLiveStartToFollowers, type LiveNotifyResult } from "@/lib/liveNotify";
import { createLiveStartNotifications } from "@/lib/notifications";
import { forwardSiteChatToYoutube } from "@/lib/youtubeChatForward";
import { detectLivePlatform, isFacebookMessage, isFacebookUrl } from "@/lib/livePlatform";
import { facebookForwardFlags, forwardSiteChatToFacebook, resetFacebookSync, setFacebookForward } from "@/lib/facebook/chat";
import { getSellerFanCount } from "@/lib/sellerFans";
import { getFeatureFlags } from "@/lib/settings";
import { sellerProfileImage } from "@/lib/sellerLive";
import { getYoutubeVideoId, isYoutubeVideoAvailable } from "@/lib/youtubeAvailability";
import { getYoutubeActualStart } from "@/lib/youtubeLiveTiming";
import { countLiveViewers } from "@/lib/liveViewers";
import { endFields, endedData, afterLiveEnd, endRunningLive } from "@/lib/liveEnd";
import { ensureSellerIvsChannel, isIvsConfigured } from "@/lib/ivs";
import { alertKeyChangedOnCreate, clearKeyChange, pendingKeyChange } from "@/lib/live/pointAlerts";
import { getIvsRates, recordingPlaybackUrl } from "@/lib/ivsUsage";
import { IVS_PLATFORM } from "@/lib/ivsRatesShared";
import { canIssueSellerStreamKey, walletBalance } from "@/lib/livePoints";
import { debtBlockMessage, debtOf } from "@/lib/live/pointDebt";
import { channelLiveInfo, type ChannelLiveInfo, slotOf, walletMembers, appearanceOfLive, checkAppearSeller, LiveChannelError, personalLiveBlock, setAppearance, startLiveProblem, syncChannelOf } from "@/lib/liveChannel";
import { hotCached, invalidateHotCache } from "@/lib/hotCache";
import { canViewOriginalVod } from "@/lib/vodAccess";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { checkViewerChat, publicChatState } from "@/lib/live/chatControl";
import { attachChatProfiles } from "@/lib/live/chatProfiles";

// 공개 시청 페이지 라이브 상세 캐시 (공유코드별)
const LIVE_DETAIL_CACHE = "live-detail:";
const LIVE_DETAIL_TTL_MS = 2000;

// 공개 목록과 상세의 공통 허용 필드. 송출·녹화·연동 정보는 자동으로 포함하지 않는다.
const publicLiveFields = {
  id: true, sellerId: true, shareCode: true, title: true, shareSlogan: true, description: true, thumbnailImage: true,
  status: true, scheduledAt: true, startedAt: true, endedAt: true, platform: true,
  viewerCount: true, peakViewerCount: true, likeCount: true, createdAt: true, isPaused: true,
} as const;

// 공개 시청 페이지용 라이브 상세 — 모든 시청자에게 같은 값(사용자별 데이터 없음). 시청자 수는 호출부에서 실시간으로 채운다.
async function loadLiveDetail(code: string) {
  const live = await prisma.liveStream.findUnique({
    where: { shareCode: code },
    select: {
      ...publicLiveFields, externalUrl: true, isVodSaved: true, vodUrl: true, ivsRecordPrefix: true,
      offThumbnailUrl: true, offLinkUrl: true, offLinkText: true,
      seller: { select: { id: true, userId: true, shopName: true, shopLogo: true, user: { select: { avatar: true } }, slug: true, totalFans: true, liveSiteSettings: true, ivsPlaybackUrl: true, _count: { select: { followers: true, liveStreams: true } } } },
      // 셀러가 노출을 끈 상품은 시청 화면에 내려보내지 않는다(2026-12-03)
      products: {
        where: { isVisible: true },
        include: { product: { select: { id: true, name: true, thumbnail: true, basePrice: true, comparePrice: true, badges: true, shippingFee: true, freeShipping: true, freeShippingThreshold: true, _count: { select: { variants: { where: { isActive: true } } } } } } },
        orderBy: { sortOrder: "asc" },
      },
      // 스팸 필터로 숨김 처리된 메시지는 공개 시청 페이지에서 제외
      chatMessages: { where: { isHidden: false }, orderBy: { createdAt: "desc" }, take: 50 },
      coupons: {
        select: { id: true, code: true, discountType: true, discountValue: true, validDays: true, maxCount: true, minOrderAmount: true, issuedCount: true },
      },
    },
  });
  if (!live || live.status === "CANCELLED") return null;
  const { vodUrl, ivsRecordPrefix, ...liveSafe } = live;
  const { user: _sellerUser, ivsPlaybackUrl, liveSiteSettings, userId: sellerUserId, ...sellerRest } = live.seller;
  const { siteTitle } = parseLiveSiteSettings(liveSiteSettings);
  // 지난 방송: 유튜브에서 영상을 내렸으면(삭제·비공개) 시청 페이지가 노시그널 화면을 띄운다
  const ytVideoId = live.status === "ENDED" ? getYoutubeVideoId(live.externalUrl) : null;
  const ytUnavailable = ytVideoId ? !(await isYoutubeVideoAvailable(ytVideoId)) : false;
  // 자체 송출(IVS): 진행 중·예정이면 채널 HLS, 종료면 녹화 다시보기(있을 때만)
  // 일시정지 중(2026-12-16)에는 영상 주소(외부 방송·자체 송출 재생 주소)를 내려 주지 않는다 — 시청 화면은 휴식 화면을 보여 준다
  const paused = live.status === "LIVE" && live.isPaused;
  const playbackUrl = live.platform === IVS_PLATFORM && !paused
    ? (live.status === "ENDED" ? (vodUrl && /^https?:\/\//.test(vodUrl) ? vodUrl : null) : ivsPlaybackUrl)
    : null;
  // 방송 중 돌려보기(2026-12-20): 방송하면서 함께 저장되는 녹화(S3)를 재생한다. 녹화 공개 주소가 설정돼 있을 때만.
  const rewindUrl = live.platform === IVS_PLATFORM && live.status === "LIVE" && !paused && ivsPlaybackUrl && ivsRecordPrefix
    ? recordingPlaybackUrl(ivsRecordPrefix)
    : null;
  // 방송 특가(2026-12-02) — 시청자에게는 "방송 중이고 결제에도 실제로 적용되는 값"만 내려준다.
  // 예정 방송은 정가로 팔고 upcomingLivePrice(방송 중 특가 예정)로만 알린다.
  // 끝난 방송은 예전 그대로 둔다(아래 GET 에서 셀러 본인·최고관리자가 아니면 비운다).
  // 2026-12-17: 끝난 지 30분 안(결제 유예 시간)이면 결제 화면과 같은 특가를 보여 준다 — 보이는 값 = 결제 값
  const priceGraceUntil = live.status === "ENDED" && live.endedAt && livePriceWindowOpen({ status: live.status, endedAt: live.endedAt }, "order")
    ? new Date(live.endedAt.getTime() + LIVE_PRICE_GRACE_MINUTES * 60_000)
    : null;
  const viewerPrices = live.status === "ENDED" && !priceGraceUntil
    ? null
    : await viewerLivePrices({ sellerId: live.sellerId, status: priceGraceUntil ? "LIVE" : live.status }, live.products.map((p) => ({ productId: p.productId, livePrice: p.livePrice })));
  // 판매 상태(품절·판매 종료) — 끝난 방송은 표시하지 않는다(2026-12-03)
  const saleStates = live.status === "ENDED" ? null : await liveSaleStates(live.sellerId, live.products.map((p) => p.productId));
  // 채널 방송실 방송이면 채널(방송실 1) 이름·사진으로 보여 준다. seller.id(주문 기준)는 방송실 그대로
  const chInfo = (await channelLiveInfo([{ id: live.id, sellerId: live.sellerId }]).catch(() => new Map<string, ChannelLiveInfo>())).get(live.id) ?? null;
  const chRoot = chInfo && chInfo.root.id !== live.sellerId
    ? await prisma.sellerProfile.findUnique({ where: { id: chInfo.root.id }, select: { userId: true, shopName: true, slug: true, totalFans: true, shopLogo: true, user: { select: { avatar: true } }, _count: { select: { followers: true, liveStreams: true } } } }).catch(() => null)
    : null;
  // 채팅 프로필·방송 주인 표시(2026-12-16) — 주인은 그 방송의 셀러 계정(채널 방송이면 채널 대표 계정도)
  // 대시보드의 실제 팬 집합을 기준으로 표시한다. 셀러별 집계 결과만 공유해 시청자 수에 비례한 재조회를 막는다.
  const fanSellerId = chRoot && chInfo ? chInfo.root.id : live.sellerId;
  const fanCount = await hotCached("watch:fans:" + fanSellerId, 60000, async () => {
    const referral = await hotCached("watch:referral", 60000, async () => (await getFeatureFlags()).referral);
    return getSellerFanCount(fanSellerId, referral);
  }).catch(() => null);
  const shownShopName = chRoot?.shopName ?? live.seller.shopName;
  const shownShopImage = chRoot ? sellerProfileImage(chRoot as any) : sellerProfileImage(live.seller);
  const chatRows = live.chatMessages.map(m => ({
    id: m.id, userId: m.userId, nickname: m.nickname, message: m.message, createdAt: m.createdAt,
    isManager: m.isManager, isSystem: m.isSystem, isBot: m.isBot, isYoutube: m.isYoutube,
    isSms: m.isSms, isFacebook: isFacebookMessage(m),
  }));
  const chatMessages = await attachChatProfiles(chatRows, {
    userIds: [sellerUserId, chRoot?.userId ?? ""], shopName: shownShopName, image: shownShopImage,
  }).catch(() => chatRows.map(m => ({ ...m, avatar: null, avatarFallback: null, isOwner: false })));
  const chatState = live.status === "LIVE" ? await publicChatState(live.id) : null;
  return {
    ...liveSafe,
    externalUrl: paused ? null : liveSafe.externalUrl,
    isPaused: paused,
    siteTitle,
    roomTitle: await readRoomTitle(live.sellerId),
    // Facebook 댓글에서 온 채팅 표시(FB 배지) — 2026-11-30 / 프로필·방송 주인 — 2026-12-16
    chatMessages,
    // 고정 공지·얼리기·느린 채팅(방송 중일 때만)
    chatState,
    ytUnavailable,
    playbackUrl,
    rewindUrl,
    priceGraceUntil,
    seller: chRoot
      ? { ...sellerRest, fanCount, shopName: chRoot.shopName, slug: chRoot.slug, totalFans: chRoot.totalFans, _count: chRoot._count, shopLogo: sellerProfileImage(chRoot as any) }
      : { ...sellerRest, fanCount, shopLogo: sellerProfileImage(live.seller) },
    // 2026-12-08 2차: 채널 방송이면 진행 셀러·채널 이름
    appearSeller: chInfo?.appear ? { shopName: chInfo.appear.shopName, image: chInfo.appear.image, slug: chInfo.appear.slug } : null,
    channelName: chInfo ? chInfo.root.shopName : null,
    products: live.products.map(p => ({
      ...p,
      product: { ...p.product, hasVariants: p.product._count.variants > 0, shippingFee: Number(p.product.shippingFee), freeShippingThreshold: p.product.freeShippingThreshold == null ? null : Number(p.product.freeShippingThreshold), basePrice: Number(p.product.basePrice), comparePrice: p.product.comparePrice ? Number(p.product.comparePrice) : null },
      livePrice: viewerPrices ? (viewerPrices.get(p.productId)?.livePrice ?? null) : (p.livePrice ? Number(p.livePrice) : null),
      upcomingLivePrice: viewerPrices ? (viewerPrices.get(p.productId)?.upcomingLivePrice ?? null) : null,
      saleState: saleStates ? (saleStates.get(p.productId) ?? "ON") : "ON",
    })),
    coupons: live.coupons.map(c => ({ ...c, discountValue: Number(c.discountValue), minOrderAmount: c.minOrderAmount ? Number(c.minOrderAmount) : null })),
  };
}

/** 채팅 한 번에 보낼 수 있는 글자 수 */
const CHAT_MAX = 300;

// B방식(OBS/PRISM → YouTube 송출)용 고정 RTMP 서버 주소
const YOUTUBE_RTMP_URL = "rtmp://a.rtmp.youtube.com/live2";

function generateShareCode(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let code = "";
  for (let i = 0; i < 8; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

// datetime-local 값은 timezone 정보가 없어 Node.js 에서 UTC 로 해석됨.
// 셀러는 KST 기준으로 입력하므로 +09:00 을 명시해 파싱한다.
function parseKstDateTime(value: string | null | undefined): Date | null {
  if (!value) return null;
  const hasTimezone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(value);
  if (hasTimezone) return new Date(value);
  const withSeconds = /T\d{2}:\d{2}:\d{2}/.test(value) ? value : `${value}:00`;
  return new Date(`${withSeconds}+09:00`);
}

// 예약 시간이 이미 지났는가(기기 시계 차이를 생각해 5분 여유) — 2026-12-17
const SCHEDULE_PAST_SLACK_MS = 5 * 60_000;
function scheduledInPast(at: Date): boolean {
  return at.getTime() < Date.now() - SCHEDULE_PAST_SLACK_MS;
}

// 요청자가 해당 라이브의 소유 셀러인지 검증한다.
// 통과하면 error 가 null, 실패하면 error 에 그대로 반환할 응답이 담긴다.
async function requireLiveOwner(
  userId: string,
  role: string | undefined,
  liveId: string | undefined,
): Promise<{ error: NextResponse | null; sellerId: string | null }> {
  if (role !== "SELLER") {
    return { error: NextResponse.json({ error: "라이브 셀러만 가능" }, { status: 403 }), sellerId: null };
  }
  if (!liveId || typeof liveId !== "string") {
    return { error: NextResponse.json({ error: "liveId 가 필요합니다." }, { status: 400 }), sellerId: null };
  }
  const seller = await prisma.sellerProfile.findUnique({ where: { userId } });
  if (!seller) {
    return { error: NextResponse.json({ error: "라이브 셀러 프로필 없음" }, { status: 404 }), sellerId: null };
  }
  const live = await prisma.liveStream.findUnique({ where: { id: liveId }, select: { sellerId: true } });
  if (!live) {
    return { error: NextResponse.json({ error: "라이브를 찾을 수 없습니다." }, { status: 404 }), sellerId: null };
  }
  if (live.sellerId !== seller.id) {
    return { error: NextResponse.json({ error: "권한 없음" }, { status: 403 }), sellerId: null };
  }
  return { error: null, sellerId: seller.id };
}

// GET: 셀러의 라이브 목록 또는 라이브 검색
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("mode"); // "seller" | "search" | "detail"
  const code = searchParams.get("code");
  const query = searchParams.get("q");

  if (mode === "claimed_coupons" && code) {
    const userId = (await auth())?.user?.id;
    const rows = userId ? await prisma.userCoupon.findMany({
      where: { userId, liveCoupon: { liveStream: { shareCode: code } } }, select: { liveCouponId: true },
    }) : [];
    return NextResponse.json({ ids: rows.map(row => row.liveCouponId) }, { headers: { "Cache-Control": "private, no-store" } });
  }

  // 채팅 다시보기: 유튜브 영상 재생 위치에 맞춰 채팅을 보여주기 위한 전체 채팅 + 유튜브 실제 방송 시작 시각
  if (mode === "chat_replay" && code) {
    const live = await prisma.liveStream.findUnique({
      where: { shareCode: code },
      select: { id: true, sellerId: true, platform: true, externalUrl: true },
    });
    if (!live) return NextResponse.json({ error: "라이브를 찾을 수 없습니다." }, { status: 404 });
    const videoId = getYoutubeVideoId(live.externalUrl);
    const ytStartedAt = videoId ? await getYoutubeActualStart(videoId, live.sellerId) : null;
    if (!ytStartedAt) return NextResponse.json({ ytStartedAt: null, messages: [] });
    const messages = await prisma.liveChatMessage.findMany({
      where: { liveStreamId: live.id, isHidden: false },
      select: { id: true, nickname: true, message: true, isManager: true, isSystem: true, isBot: true, isYoutube: true, isSms: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 5000,
    });
    return NextResponse.json({ ytStartedAt, messages });
  }

  const liveId = searchParams.get("liveId");
  // 시청 화면의 관리 버튼 권한은 모든 시청자가 공유하는 방송 상세 캐시에 넣지 않는다.
  if (mode === "product_access" && liveId) {
    const viewer = await auth();
    const owner = viewer?.user?.role === "SELLER" && !(await influencerApiBlock(viewer))
      ? await prisma.liveStream.findFirst({
          where: { id: liveId, status: "LIVE", seller: { userId: viewer.user.id } },
          select: { sellerId: true },
        })
      : null;
    return NextResponse.json({
      canManage: !!owner,
      canRegister: !!owner && !viewer?.user.channelSlotNo && !(await slotOf(owner.sellerId)),
    }, { headers: { "Cache-Control": "private, no-store" } });
  }

  // 라이브 상세 (liveId 직접 조회 - 셀러 채팅·상품 관리용)
  if (mode === "detail" && liveId) {
    // 셀러 채팅 관리용 — 숨긴 채팅·예정 특가가 들어 있어 방송 주인 셀러·최고관리자만 (2026-12-03)
    const viewer = await auth();
    if (!viewer) return NextResponse.json({ error: "인증 필요" }, { status: 401 });
    if (viewer.user?.role !== "SUPER_ADMIN") {
      const me = viewer.user?.role === "SELLER" ? await prisma.sellerProfile.findUnique({ where: { userId: viewer.user!.id }, select: { id: true } }) : null;
      const owner = await prisma.liveStream.findUnique({ where: { id: liveId }, select: { sellerId: true } });
      if (!owner) return NextResponse.json({ error: "라이브를 찾을 수 없습니다." }, { status: 404 });
      if (!me || me.id !== owner.sellerId) return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    }
    const live = await prisma.liveStream.findUnique({
      where: { id: liveId },
      include: {
        chatMessages: { orderBy: { createdAt: "desc" }, take: 100 },
        products: {
          include: { product: { select: { id: true, name: true, thumbnail: true, basePrice: true, comparePrice: true, badges: true } } },
          orderBy: { sortOrder: "asc" },
        },
      },
    });
    if (!live) return NextResponse.json({ error: "라이브를 찾을 수 없습니다." }, { status: 404 });
    // 스트림 키는 송출용 비밀값 — 인증 없는 상세 조회 응답에서 제외
    const { streamKey: _sk1, ...liveSafe } = live;
    const saleStates = searchParams.get("saleStates") === "1"
      ? await liveSaleStates(live.sellerId, live.products.map(p => p.productId))
      : null;
    return NextResponse.json({
      live: {
        ...liveSafe,
        chatMessages: live.chatMessages.map((m) => ({ ...m, isFacebook: isFacebookMessage(m) })),
        products: live.products.map(p => ({
          ...p, saleState: saleStates?.get(p.productId),
          product: { ...p.product, basePrice: Number(p.product.basePrice), comparePrice: p.product.comparePrice ? Number(p.product.comparePrice) : null },
          livePrice: p.livePrice ? Number(p.livePrice) : null,
        })),
      },
    });
  }

  // 라이브 상세 (공유코드로)
  // 시청 페이지가 시청자마다 8초 간격으로 다시 부르므로, 같은 공유코드는 2초 동안 한 번만 DB 에서 읽는다(사용자별 데이터 없음).
  // 라이브를 바꾸는 POST 가 끝나면 캐시를 비워 셀러·채팅 변경은 바로 반영된다. 시청자 수만 매 요청 실시간으로 채운다.
  if ((mode === "detail" || mode === "product_events") && code) {
    const result = await hotCached(`${LIVE_DETAIL_CACHE}${code}`, LIVE_DETAIL_TTL_MS, () => loadLiveDetail(code));
    if (!result) return NextResponse.json({ error: "라이브를 찾을 수 없습니다." }, { status: 404 });
    if (mode === "product_events") {
      return (result.status === "LIVE" || result.status === "SCHEDULED") ? liveProductEvents(result.id, req.signal) : new Response(null, { status: 204 });
    }
    // 지난 방송 원본은 셀러 본인·최고관리자만 — 시청자에게는 녹화·유튜브 다시보기와 라이브 특가를 주지 않는다(2026-11-22)
    if (result.status === "ENDED" && !(await canViewOriginalVod(result.seller.id))) {
      return NextResponse.json({
        live: {
          ...result,
          playbackUrl: null,
          externalUrl: null,
          isVodSaved: false,
          vodPrivate: true,
          // 끝난 지 30분 안이면 결제 화면과 같은 유예 특가는 보여 준다(2026-12-17)
          products: result.products.map((p) => ({ ...p, livePrice: result.priceGraceUntil && result.priceGraceUntil.getTime() > Date.now() ? p.livePrice : null })),
        },
      });
    }
    return NextResponse.json({
      live: {
        ...result,
        viewerCount: result.status === "LIVE" ? countLiveViewers(result.id) : result.viewerCount,
        // 실시간 연결이 끊긴 시청 화면도 받을 수 있게 최근 20초의 방송 효과(최대 4개)를 함께 내려 준다(2026-12-16)
        purchaseAlerts: result.status==="LIVE" && !result.isPaused ? await viewerPurchases(result.id,result.sellerId).catch(()=>null) : null,
        roomEffect: await readRoomEffect(result.id, result.status),
        effectTime: Date.now(),
        chatEffects: result.status === "LIVE" ? await recentChatEffects(result.id) : [],
      },
      // 시청 화면이 '입장 후 채팅' 기준 시각을 서버 시계로 맞출 때 쓴다(2026-12-17)
      serverTime: Date.now(),
    });
  }

  // 라이브 검색 (공유코드 또는 키워드, 빈 쿼리일 경우 진행중인 라이브 반환)
  if (mode === "search") {
    const searchWhere = query ? {
      OR: [
        { shareCode: { contains: query } },
        { title: { contains: query } },
        { seller: { shopName: { contains: query } } },
      ],
      status: { in: ["LIVE", "SCHEDULED", "ENDED"] as any },
    } : {
      status: { in: ["LIVE", "SCHEDULED"] as any },
    };
    const lives = await prisma.liveStream.findMany({
      where: searchWhere,
      select: {
        ...publicLiveFields,
        seller: { select: { shopName: true, shopLogo: true, user: { select: { avatar: true } }, slug: true } },
        products: { where: { isVisible: true }, include: { product: { select: { name: true, thumbnail: true, basePrice: true } } }, take: 3 },
        _count: { select: { products: { where: { isVisible: true } } } },
      },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 20,
    });
    return NextResponse.json({
      lives: lives.map(l => {
        const { user: _u, ...sellerRest } = l.seller;
        return {
          ...l,
          seller: { ...sellerRest, shopLogo: sellerProfileImage(l.seller) },
          // 방송 중인 방송만 특가를 내려준다(예정·지난 방송은 정가)
          products: l.products.map(p => ({ ...p, product: { ...p.product, basePrice: Number(p.product.basePrice) }, livePrice: shownLivePrice(l.status, p.livePrice, p.product.basePrice) })),
        };
      }),
    });
  }

  // 셀러 자신의 라이브 목록
  const session = await auth();
  if (!session) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const role = session.user?.role;
  if (role !== "SELLER") return NextResponse.json({ error: "라이브 셀러만 접근 가능" }, { status: 403 });
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }

  const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id } });
  if (!seller) return NextResponse.json({ error: "라이브 셀러 프로필 없음" }, { status: 404 });

  const lives = await prisma.liveStream.findMany({
    where: { sellerId: seller.id },
    include: {
      products: {
        include: { product: { select: { id: true, name: true, thumbnail: true, basePrice: true, comparePrice: true } } },
        orderBy: { sortOrder: "asc" },
      },
      _count: { select: { chatMessages: true, products: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  // Facebook 방송: 댓글 보내기 켜짐 여부·최근 연동 오류 (표가 없으면 기본값 켜짐)
  const fbFlags = await facebookForwardFlags(lives.filter((l) => l.platform === "FACEBOOK").map((l) => l.id));
  // 예정·진행 방송의 특가 중 지금 규칙에 안 맞아 결제 때 빠지는 것(예: 나중에 들어온 인터넷 최저가로 몰 회원가가 더 낮아짐)을 알려 준다
  const openRows = lives.filter((l) => l.status === "LIVE" || l.status === "SCHEDULED").flatMap((l) => l.products);
  const priceIssues = await livePriceIssues(seller.id, openRows);
  return NextResponse.json({
    roomId: seller.id,
    roomTitle: await readRoomTitle(seller.id),
    lives: lives.map(l => ({
      ...l,
      ...(l.platform === "FACEBOOK" ? { fbChatForward: fbFlags[l.id]?.forward ?? true, fbLastError: fbFlags[l.id]?.lastError ?? null } : {}),
      products: l.products.map(p => ({
        ...p, product: { ...p.product, basePrice: Number(p.product.basePrice), comparePrice: p.product.comparePrice ? Number(p.product.comparePrice) : null }, livePrice: p.livePrice ? Number(p.livePrice) : null,
        livePriceIssue: (l.status === "LIVE" || l.status === "SCHEDULED") && p.livePrice ? priceIssues.get(p.productId) ?? null : null,
      })),
    })),
  });
}

// POST: 라이브 생성 / 시작 / 종료 / 상품관리 / 채팅
// 라이브를 바꾸는 요청(채팅·상품 교체·시작/종료·쿠폰 등)이 끝나면 시청 페이지 상세 캐시를 비워 바로 반영되게 한다.
// 쓰기는 조회보다 훨씬 드물어 전체 비우기로 충분하다.
export async function POST(req: NextRequest) {
  try {
    return await handlePost(req);
  } finally {
    invalidateHotCache(LIVE_DETAIL_CACHE);
  }
}

async function handlePost(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const body = await req.json();
  const { action } = body;

  if (action === "create") {
    const role = session.user?.role;
    if (role !== "SELLER") return NextResponse.json({ error: "라이브 셀러만 라이브 생성 가능" }, { status: 403 });
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }

    const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id } });
    if (!seller) return NextResponse.json({ error: "라이브 셀러 프로필 없음" }, { status: 404 });

    // 2026-12-08 K 라이브 박스: 소속 파트너·에이전시가 개인 방송을 꺼 두었으면 만들 수 없다 / 채널 방송실이면 진행 셀러 확인
    const personalBlock = await personalLiveBlock(seller.id);
    if (personalBlock) return NextResponse.json({ error: personalBlock }, { status: 403 });
    await syncChannelOf(seller.id); // 방송실이면 채널 스튜디오 설정을 먼저 맞춘다(2026-12-08 2차)
    let appear: Awaited<ReturnType<typeof checkAppearSeller>> = null;
    try {
      appear = await checkAppearSeller(seller.id, body.appearSellerId);
    } catch (e) {
      if (e instanceof LiveChannelError) return NextResponse.json({ error: e.message }, { status: e.status });
      throw e;
    }

    // 방송 제목 길이(2026-12-03 — 너무 길면 이유 없이 실패하던 문제)
    const titleText = typeof body.title === "string" ? body.title.trim() : "";
    if (titleText.length > 100) return NextResponse.json({ error: "방송 제목은 100자까지 넣을 수 있어요." }, { status: 400 });
    if (body.shareSlogan != null && typeof body.shareSlogan !== "string") {
      return NextResponse.json({ error: "공유 카드 슬로건을 글자로 입력해 주세요." }, { status: 400 });
    }
    const shareSlogan = normalizeLiveSlogan(body.shareSlogan);
    if (shareSlogan.length > LIVE_SLOGAN_MAX) {
      return NextResponse.json({ error: `공유 카드 슬로건은 ${LIVE_SLOGAN_MAX}자까지 넣을 수 있어요.` }, { status: 400 });
    }
    // 같은 상품이 두 번 와도 한 번만 올린다
    if (Array.isArray(body.productIds)) body.productIds = Array.from(new Set(body.productIds.map((x: unknown) => String(x)).filter(Boolean)));

    let shareCode = generateShareCode();
    while (await prisma.liveStream.findUnique({ where: { shareCode } })) {
      shareCode = generateShareCode();
    }

    // 외부 플랫폼: YOUTUBE | FACEBOOK | INSTAGRAM | TIKTOK, 자체 송출: IVS(유료 셀러만)
    // 링크를 넣으면 링크로 서비스를 정한다(셀러는 링크 칸 하나에 YouTube·Facebook 링크를 넣는다 — 2026-11-30)
    const allowedPlatforms = ["YOUTUBE", "FACEBOOK", "INSTAGRAM", "TIKTOK", IVS_PLATFORM] as const;
    let platform: string | null = typeof body.platform === "string" && (allowedPlatforms as readonly string[]).includes(body.platform)
      ? body.platform
      : null;
    const isIvs = platform === IVS_PLATFORM;
    const externalUrl = !isIvs && typeof body.externalUrl === "string" && body.externalUrl.trim().length > 0
      ? body.externalUrl.trim()
      : null;
    if (externalUrl && externalUrl.length > 1000) return NextResponse.json({ error: "방송 링크가 너무 길어요. 주소를 다시 확인해 주세요." }, { status: 400 });
    const detectedPlatform = externalUrl ? detectLivePlatform(externalUrl) : null;
    if (detectedPlatform) platform = detectedPlatform;
    if (platform === "FACEBOOK" && externalUrl && !isFacebookUrl(externalUrl)) {
      return NextResponse.json({ error: "Facebook 방송 링크가 아니에요. 주소를 다시 확인해 주세요." }, { status: 400 });
    }
    // YouTube 라이브(B방식): 셀러가 입력한 YouTube 스트림 키 + 유튜브 고정 RTMP 서버 저장
    const isYoutube = platform === "YOUTUBE";
    const youtubeStreamKey = typeof body.streamKey === "string" && body.streamKey.trim().length > 0
      ? body.streamKey.trim()
      : null;

    // 자체 송출(IVS): 포인트가 있는 셀러만. 셀러 채널(1개 재사용)의 RTMPS 주소·스트림 키를 라이브에 복사해 송출 설정에 보여 준다.
    // 2026-12-16: 자체 송출·유튜브 키 방식이 아닌 외부 방송(Facebook 등)에는 쓰지 않는 송출 주소·가짜 키를 저장하지 않는다
    let rtmpUrl: string | null = isYoutube ? YOUTUBE_RTMP_URL : null;
    let keyChangedAt: number | null = null;
    let streamKey: string | null = isYoutube ? youtubeStreamKey : null;
    if (isIvs) {
      if (!isIvsConfigured()) return integrationNotReady("ivs", "SELLER");
      const issuable = await canIssueSellerStreamKey(seller.id);
      if (!issuable.ok) {
        if (debtOf(issuable.balance)) return NextResponse.json({ error: debtBlockMessage(debtOf(issuable.balance), issuable.minStartPoints) }, { status: 402 });
        return NextResponse.json({ error: `자체 송출 포인트가 부족합니다. (최소 ${issuable.minStartPoints.toLocaleString()}P 필요) 방송 관리의 [충전 요청]을 누르거나 K 라이브 박스 고객센터에 포인트 충전을 요청한 뒤 만들어 주세요.` }, { status: 402 });
      }
      try {
        const ch = await ensureSellerIvsChannel(seller.id);
        rtmpUrl = ch.ingestUrl;
        streamKey = ch.streamKey;
        // 2026-12-20 키가 바뀐 뒤 아직 새 키로 방송하지 않았으면 새 라이브를 만들 때도 안내한다
        keyChangedAt = await pendingKeyChange(seller.id).catch(() => null);
      } catch (e: any) {
        return NextResponse.json({ error: `송출 채널 준비 실패: ${e?.message || e}` }, { status: 500 });
      }
    }

    // 라이브에 올릴 상품 확인 (2026-11-26) — 본인 등록 상품 또는 승인된 내 샵 상품만
    if (Array.isArray(body.productIds) && body.productIds.length > 0) {
      const productError = await liveProductProblemMessage(seller.id, body.productIds);
      if (productError) return NextResponse.json({ error: productError }, { status: 400 });
      // 방송 특가 확인 (2026-12-02) — 판매가보다 낮은지, 옵션가가 같은 상품인지, 공급가 아래로 내려가지 않는지
      const priceError = await livePriceInputProblem(seller.id, body.productIds, body.livePrices);
      if (priceError) return NextResponse.json({ error: priceError }, { status: 400 });
    }

    // 함께 만드는 쿠폰 확인 (2026-12-03) — 쿠폰 따로 만들기(seller/live/[id]/coupon)와 같은 규칙
    if (body.coupon?.code && body.coupon?.discountValue) {
      const v = parseFloat(body.coupon.discountValue);
      if (!(v > 0)) return NextResponse.json({ error: "쿠폰 할인 값을 확인해 주세요." }, { status: 400 });
      if (body.coupon.discountType !== "AMOUNT" && v > 100) {
        return NextResponse.json({ error: "정률 할인은 100%를 초과할 수 없습니다." }, { status: 400 });
      }
      // 이미 쓰인 쿠폰 코드면 방송을 만들기 전에 막는다(예전에는 방송만 만들어지고 오류가 났다)
      const dupCode = await prisma.liveCoupon.findUnique({ where: { code: String(body.coupon.code).toUpperCase() }, select: { id: true } });
      if (dupCode) return NextResponse.json({ error: "이미 사용 중인 쿠폰 코드입니다. 다른 코드를 넣어 주세요." }, { status: 409 });
    }

    // 2026-12-17: 이미 지난 예약 시간은 받지 않는다(화면 선택기와 같은 규칙, 몇 분 여유)
    const createScheduledAt = parseKstDateTime(body.scheduledAt);
    if (createScheduledAt) {
      if (!Number.isFinite(createScheduledAt.getTime())) return NextResponse.json({ error: "예약 시간을 다시 골라 주세요." }, { status: 400 });
      if (scheduledInPast(createScheduledAt)) return NextResponse.json({ error: "이미 지난 시간이에요. 예약 시간을 다시 골라 주세요." }, { status: 400 });
    }

    const live = await prisma.liveStream.create({
      data: {
        sellerId: seller.id,
        title: titleText || "새 라이브",
        shareSlogan: shareSlogan || null,
        description: body.description || null,
        thumbnailImage: body.thumbnailImage || null,
        scheduledAt: createScheduledAt,
        platform,
        externalUrl,
        shareCode,
        rtmpUrl,
        streamKey,
      },
    });

    // 채널 방송의 진행 셀러
    if (appear) await setAppearance(live.id, appear.slot, appear.appearSellerId);

    // 상품 추가
    if (body.productIds?.length > 0) {
      await prisma.liveStreamProduct.createMany({
        data: body.productIds.map((pid: string, idx: number) => ({
          liveStreamId: live.id,
          productId: pid,
          sortOrder: idx,
          livePrice: livePriceToSave(body.livePrices?.[pid]),
          // 처음에는 첫 상품만 '지금 소개 중'(예전에는 전부 켜져 모든 상품에 LIVE 표시가 붙었다)
          isActive: idx === 0,
          isVisible: true,
        })),
      });
    }

    // 쿠폰 생성 (코드와 할인값이 있을 때만)
    if (body.coupon?.code && body.coupon?.discountValue) {
      await prisma.liveCoupon.create({
        data: {
          liveStreamId: live.id,
          code: String(body.coupon.code).toUpperCase(),
          discountType: body.coupon.discountType === "AMOUNT" ? "AMOUNT" : "PERCENT",
          discountValue: parseFloat(body.coupon.discountValue),
          validDays: parseInt(body.coupon.validDays) || 7,
          maxCount: body.coupon.maxCount ? parseInt(body.coupon.maxCount) : null,
          minOrderAmount: body.coupon.minOrderAmount ? parseFloat(body.coupon.minOrderAmount) : null,
        },
      });
    }

    if (keyChangedAt) await alertKeyChangedOnCreate(seller.id, live.id, live.title).catch(() => {});
    return NextResponse.json({ live, keyChanged: keyChangedAt ? { at: keyChangedAt } : null });
  }

  if (action === "start") {
    const owned = await requireLiveOwner(session.user!.id, session.user?.role, body.liveId);
    if (owned.error) return owned.error;
    // 2026-12-03: 끝난 방송은 다시 시작하지 않고, 한 셀러는 한 번에 방송 하나만
    const cur = await prisma.liveStream.findUnique({ where: { id: body.liveId }, select: { status: true } });
    if (cur?.status === "ENDED" || cur?.status === "CANCELLED") {
      return NextResponse.json({ error: "끝난 방송은 다시 시작할 수 없어요. 새 방송을 만들어 주세요." }, { status: 400 });
    }
    if (cur?.status === "LIVE") {
      return NextResponse.json({ error: "이미 방송 중이에요." }, { status: 409 });
    }
    const replacing = typeof body.replaceLiveId === "string" ? body.replaceLiveId : undefined;
    const running = await prisma.liveStream.findFirst({ where: { sellerId: owned.sellerId!, status: "LIVE" }, select: { id: true } });
    if (running?.id !== replacing) {
      return NextResponse.json({ error: "진행 중인 방송이 변경됐어요. 목록을 다시 확인해 주세요." }, { status: 409 });
    }
    // 2026-12-08 K 라이브 박스: 개인 방송 허용·한 셀러 한 방송(채널 출연 포함) 확인
    const channelProblem = await startLiveProblem(body.liveId, owned.sellerId!, replacing);
    if (channelProblem) return NextResponse.json({ error: channelProblem }, { status: 409 });
    // 자체 송출: 최소 잔액 이상이어야 시작 가능 (방송 중 잔액이 바닥나면 계량 크론이 송출을 끊는다)
    const target = await prisma.liveStream.findUnique({
      where: { id: body.liveId },
      select: { platform: true, seller: { select: { livePointBalance: true, ivsStreamKey: true } } },
    });
    if (target?.platform === IVS_PLATFORM) {
      const rates = await getIvsRates();
      const balance = await walletBalance(owned.sellerId!);
      if (debtOf(balance)) {
        return NextResponse.json({ error: debtBlockMessage(debtOf(balance), rates.minStartPoints) }, { status: 402 });
      }
      if (balance < rates.minStartPoints) {
        return NextResponse.json({ error: `자체 송출 포인트가 부족합니다. (잔액 ${Math.floor(balance).toLocaleString()}P / 시작에 필요한 최소 ${rates.minStartPoints.toLocaleString()}P)` }, { status: 402 });
      }
      if (!target.seller.ivsStreamKey) {
        return NextResponse.json({ error: "스트림 키가 없습니다. 송출 설정을 열어 새 키를 확인한 뒤 OBS 에 입력해 주세요." }, { status: 409 });
      }
    }
    await syncChannelOf(owned.sellerId!); // 방송실이면 채널 스튜디오 설정을 먼저 맞춘다(2026-12-08 2차)
    // 2026-12-08 2차: 같은 셀러가 두 방송을 동시에 시작하지 못하게 — 진행 셀러(채널 방송) 또는 본인(개인 방송) 행을 잠그고 다시 확인한 뒤 시작
    const lockSellerId = (await appearanceOfLive(body.liveId)) ?? owned.sellerId!;
    // 같은 방송실과 진행 셀러를 고정 순서로 잠근다. 교체 대상은 사용자가 확인한 방송으로 제한한다.
    const result = await prisma.$transaction(async tx => {
      for (const id of Array.from(new Set([owned.sellerId!, lockSellerId])).sort()) {
        await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${id} FOR UPDATE`;
      }
      if (await hasActiveLease(tx, owned.sellerId!)) return { error: "K-LIVE 앱이 송출 중이거나 준비 중입니다. 앱 연결을 먼저 확인해 주세요." };
      const status = await lockLiveProducts(tx, body.liveId, owned.sellerId!);
      if (status !== "SCHEDULED") return { error: "이미 방송 중이거나 끝난 방송이에요." };
      if (replacing && await lockLiveProducts(tx, replacing, owned.sellerId!) !== "LIVE") {
        return { error: "교체할 방송 상태가 바뀌었어요. 목록을 다시 확인해 주세요." };
      }
      const conflict = await startLiveProblem(body.liveId, owned.sellerId!, replacing);
      if (conflict) return { error: conflict };
      const active = await tx.liveStream.findMany({ where: { sellerId: owned.sellerId!, status: "LIVE" }, select: endFields });
      if (active.length > 1 || active[0]?.id !== replacing) return { error: "진행 중인 방송이 바뀌었어요. 목록을 다시 확인해 주세요." };
      const previous = active[0];
      // 두 상태 변경과 수동 스위치는 함께 성공하거나 모두 취소한다.
      if (previous) await tx.liveStream.update({ where: { id: previous.id }, data: endedData(previous) });
      const live = await tx.liveStream.update({
        where: { id: body.liveId, status: "SCHEDULED", platform: target?.platform },
        data: { status: "LIVE", startedAt: new Date(), isPaused: false },
      });
      await tx.sellerProfile.update({
        where: { id: live.sellerId }, data: { isManualLive: false, purchaseOverlayResetAt: new Date() },
      });
      return { previous, live };
    }, { timeout: 15000, maxWait: 10000 });
    if (!result.live) return NextResponse.json({ error: result.error }, { status: 409 });
    const { live, previous } = result;
    invalidateHotCache("live-room:" + live.sellerId);
    if (previous) {
      afterLiveEnd(previous);
      // 교체로 끝난 방송을 보고 있던 시청 화면도 바로 종료 화면으로 바뀌게 한다(일반 종료와 같게)
      invalidateHotCache(LIVE_DETAIL_CACHE);
      notifyLiveProducts(previous.id);
    }
    // 방송 시작 시 팔로워에게 카카오 알림톡 자동 발송 (실패해도 방송 시작은 막지 않음)
    const notify = await notifyLiveStartToFollowers(body.liveId).catch((e): LiveNotifyResult => {
      console.error("[live:start] 알림톡 발송 오류:", e);
      return { notified: false, reason: String(e?.message || e) };
    });
    // 인앱 알림 생성 (알림톡과 별개로 항상 저장 — 알림 벨/목록에 노출)
    await createLiveStartNotifications(body.liveId).catch((e) => {
      console.error("[live:start] 인앱 알림 생성 오류:", e);
    });
    // 자체 송출 → YouTube 동시 송출(셀러가 켜 둔 경우만). 응답을 기다리지 않고, 실패해도 방송 시작에는 영향 없음.
    if (live.platform === IVS_PLATFORM) void startSimulcast(live.id);
    // 2026-12-20 새 키로 방송을 시작했으면 '키 바뀜' 안내를 끝낸다
    if (live.platform === IVS_PLATFORM) await clearKeyChange(live.sellerId).catch(() => {});
    return NextResponse.json({ live, notify });
  }

  if (action === "end") {
    const owned = await requireLiveOwner(session.user!.id, session.user?.role, body.liveId);
    if (owned.error) return owned.error;
    const live = await endRunningLive(body.liveId, owned.sellerId!);
    if (!live) return NextResponse.json({ error: "진행 중인 방송만 종료할 수 있어요." }, { status: 409 });
    return NextResponse.json({ live });
  }

  if (action === "update_products") {
    // 라이브 중 상품 교체
    const { liveId, productIds, livePrices, visible } = body;
    const owned = await requireLiveOwner(session.user!.id, session.user?.role, liveId);
    if (owned.error) return owned.error;
    { const blocked = await influencerApiBlock(session); if (blocked) return blocked; }
    if (!Array.isArray(productIds)) return NextResponse.json({ error: "상품 목록을 확인해 주세요." }, { status: 400 });
    // 방송 상품 저장 (2026-12-02) — 있는 줄은 고쳐 쓰고, 빠진 상품만 지우고, 새 상품만 만든다.
    //  · livePrices 에 그 상품 값이 오면 그 값으로(빈 칸·0 = 특가 지움), 안 오면 기존 특가를 그대로 둔다
    // 2026-12-03
    //  · '지금 소개 중'(isActive)·노출 스위치(isVisible)는 저장해도 그대로 둔다(예전에는 전부 켜졌다)
    //  · visible 에 그 상품 값이 오면 노출 스위치를 그 값으로 저장한다. 새 상품은 켜짐
    //  · 올릴 수 있는지 확인은 새로 넣는 상품만 한다 — 이미 올라가 있다가 판매 중지·품절된 상품 때문에 저장이 막히지 않게
    //    (그런 상품은 시청 화면에 '판매 종료·품절'로 보인다)
    const ids: string[] = Array.from(new Set((Array.isArray(productIds) ? productIds : []).map((x: unknown) => String(x)).filter(Boolean)));
    const priceMap: Record<string, unknown> = livePrices && typeof livePrices === "object" ? livePrices : {};
    const visibleMap: Record<string, unknown> = visible && typeof visible === "object" ? visible : {};
    const feature = body.featuredProductId;
    const result = await prisma.$transaction(async tx => {
      const status = await lockLiveProducts(tx, liveId, owned.sellerId!);
      if (status !== "LIVE" && (status !== "SCHEDULED" || feature != null)) {
        return NextResponse.json({ error: "방송 상태를 다시 확인해 주세요." }, { status: 409 });
      }
      const existing = await tx.liveStreamProduct.findMany({
        where: { liveStreamId: liveId }, orderBy: { sortOrder: "asc" },
        select: { productId: true, livePrice: true, isActive: true, isVisible: true },
      });
      const before = body.initialProducts;
      const changes = new Set<string>();
      if (before !== undefined || body.initialProductIds !== undefined) {
        if (!Array.isArray(before)) changes.add("편집 화면 버전");
        else {
          if (before.length !== existing.length) changes.add("상품 수");
          existing.forEach((row, index) => {
            const initial = before[index];
            if (row.productId !== initial?.id) { changes.add("상품 목록·순서"); return; }
            if (row.isVisible !== initial.visible) changes.add("노출 상태");
            if (row.isActive !== initial.active) changes.add("소개 상품");
            if ((row.livePrice == null ? null : Number(row.livePrice)) !== initial.price) changes.add("방송 특가");
          });
        }
      }
      if (changes.size) {
        return NextResponse.json({
          error: `${[...changes].join(", ")} 변경으로 저장하지 못했어요. 입력 내용을 확인한 뒤 상품 관리를 다시 열어 주세요.`,
        }, { status: 409 });
      }
      const existingByProduct = new Map(existing.map((r) => [r.productId, r]));
      const newIds = ids.filter((pid) => !existingByProduct.has(pid));
      if (newIds.length > 0) {
        const productError = await liveProductProblemMessage(owned.sellerId!, newIds);
        if (productError) return NextResponse.json({ error: productError }, { status: 400 });
      }
      const hasInput = (pid: string) => Object.prototype.hasOwnProperty.call(priceMap, pid);
      // 저장될 최종 특가(새 입력 또는 유지되는 기존 값)를 같은 규칙으로 확인한다
      const finalPrices: Record<string, unknown> = {};
      for (const pid of ids) {
        if (hasInput(pid)) { if (hasLivePriceInput(priceMap[pid])) finalPrices[pid] = priceMap[pid]; }
        else if (existingByProduct.get(pid)?.livePrice != null) finalPrices[pid] = Number(existingByProduct.get(pid)!.livePrice);
      }
      const priceError = await livePriceInputProblem(owned.sellerId!, ids, finalPrices);
      if (priceError) return NextResponse.json({ error: priceError }, { status: 400 });
      const visibleOf = (pid: string) => {
        if (Object.prototype.hasOwnProperty.call(visibleMap, pid)) return Boolean(visibleMap[pid]);
        return existingByProduct.get(pid)?.isVisible ?? true;
      };
      if (feature != null && (!ids.includes(feature) || !visibleOf(feature))) {
        return NextResponse.json({ error: "노출을 켠 방송 상품만 소개할 수 있어요." }, { status: 400 });
      }
      const activeId = feature === undefined ? existing.find(row => row.isActive)?.productId : feature;
      await tx.liveStreamProduct.deleteMany({ where: { liveStreamId: liveId, productId: { notIn: ids } } });
      await Promise.all(ids.map((pid, idx) => {
        const vis = visibleOf(pid);
        const data = { sortOrder: idx, livePrice: livePriceToSave(finalPrices[pid]), isVisible: vis, isActive: vis && activeId === pid };
        return tx.liveStreamProduct.upsert({
          where: { liveStreamId_productId: { liveStreamId: liveId, productId: pid } },
          update: data,
          create: { liveStreamId: liveId, productId: pid, ...data },
        });
      }));
      return NextResponse.json({ success: true });
    });
    if (result.ok) notifyLiveProducts(liveId);
    return result;
  }

  if (action === "toggle_visible") {
    // 셀러 노출 스위치(2026-12-03) — 켜면 시청 화면에 보이고 이 방송 특가로 살 수 있다. 끄면 숨김(특가·순서는 보관)
    const owned = await requireLiveOwner(session.user!.id, session.user?.role, body.liveId);
    if (owned.error) return owned.error;
    if (typeof body.visible !== "boolean") return NextResponse.json({ error: "노출 상태를 확인해 주세요." }, { status: 400 });
    const vis = body.visible;
    const result = await prisma.$transaction(async tx => {
      const status = await lockLiveProducts(tx, body.liveId, owned.sellerId!);
      if (status !== "LIVE" && status !== "SCHEDULED") return null;
      return tx.liveStreamProduct.updateMany({
        where: { liveStreamId: body.liveId, productId: String(body.productId ?? "") },
        data: vis ? { isVisible: true } : { isVisible: false, isActive: false },
      });
    });
    if (!result) return NextResponse.json({ error: "종료된 방송의 노출은 변경할 수 없어요." }, { status: 409 });
    if (!result.count) return NextResponse.json({ error: "방송에 없는 상품이에요." }, { status: 404 });
    notifyLiveProducts(body.liveId);
    return NextResponse.json({ success: true, isVisible: vis });
  }

  if (action === "update_external_url") {
    // SCHEDULED/LIVE 상태일 때만 외부 라이브 URL(및 플랫폼) 수정 허용.
    const role = session.user?.role;
    if (role !== "SELLER") return NextResponse.json({ error: "라이브 셀러만 가능" }, { status: 403 });
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id } });
    if (!seller) return NextResponse.json({ error: "라이브 셀러 프로필 없음" }, { status: 404 });

    const target = await prisma.liveStream.findUnique({ where: { id: body.liveId } });
    if (!target || target.sellerId !== seller.id) {
      return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    }
    if (target.status !== "SCHEDULED" && target.status !== "LIVE") {
      return NextResponse.json({ error: "진행 중이거나 예정된 라이브만 수정 가능합니다" }, { status: 400 });
    }

    const data: { externalUrl?: string | null; platform?: string | null } = {};
    if (Object.prototype.hasOwnProperty.call(body, "externalUrl")) {
      data.externalUrl = typeof body.externalUrl === "string" && body.externalUrl.trim().length > 0
        ? body.externalUrl.trim()
        : null;
    }
    if (Object.prototype.hasOwnProperty.call(body, "platform")) {
      const allowedPlatforms = ["YOUTUBE", "FACEBOOK", "INSTAGRAM", "TIKTOK"] as const;
      data.platform = typeof body.platform === "string" && (allowedPlatforms as readonly string[]).includes(body.platform)
        ? body.platform
        : null;
    }
    // 자체 송출 방송은 링크로 서비스를 바꾸지 않는다. 그 밖에는 링크로 서비스를 정한다(2026-11-30)
    if (target.platform === "IVS") delete data.platform;
    else if (data.externalUrl) {
      const detected = detectLivePlatform(data.externalUrl);
      if (detected) data.platform = detected;
    }

    // 2026-12-17: 유튜브가 아닌 외부 방송으로 바뀌면 예전 유튜브 송출 주소·키를 지운다(자체 송출은 그대로)
    const nextPlatform = data.platform !== undefined ? data.platform : target.platform;
    const extra = target.platform !== "IVS" && nextPlatform !== "YOUTUBE" && (target.streamKey || target.rtmpUrl)
      ? { streamKey: null, rtmpUrl: null }
      : {};
    const updated = await prisma.liveStream.update({ where: { id: body.liveId }, data: { ...data, ...extra } });
    // 링크가 바뀌면 Facebook 댓글 읽기 위치를 처음부터 다시 잡는다
    if (data.externalUrl !== undefined && data.externalUrl !== target.externalUrl) await resetFacebookSync(body.liveId);
    return NextResponse.json({ live: updated });
  }

  if (action === "update_stream_key") {
    // B방식(OBS/PRISM → YouTube 송출)용 스트림 키 저장. 셀러 본인 라이브만 가능.
    const role = session.user?.role;
    if (role !== "SELLER") return NextResponse.json({ error: "라이브 셀러만 가능" }, { status: 403 });
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id } });
    if (!seller) return NextResponse.json({ error: "라이브 셀러 프로필 없음" }, { status: 404 });

    const target = await prisma.liveStream.findUnique({ where: { id: body.liveId } });
    if (!target || target.sellerId !== seller.id) {
      return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    }
    if (target.status !== "SCHEDULED" && target.status !== "LIVE") {
      return NextResponse.json({ error: "진행 중이거나 예정된 라이브만 수정 가능합니다" }, { status: 400 });
    }

    const streamKey = typeof body.streamKey === "string" && body.streamKey.trim().length > 0
      ? body.streamKey.trim()
      : null;
    const updated = await prisma.liveStream.update({
      where: { id: body.liveId },
      data: { streamKey, rtmpUrl: YOUTUBE_RTMP_URL },
    });
    return NextResponse.json({ live: updated });
  }

  if (action === "switch_product") {
    // 라이브 중 특정 상품 활성화/비활성화
    const owned = await requireLiveOwner(session.user!.id, session.user?.role, body.liveId);
    if (owned.error) return owned.error;
    const result = await prisma.$transaction(async tx => {
      const liveStreamId = body.liveId;
      const status = await lockLiveProducts(tx, liveStreamId, owned.sellerId!);
      if (status !== "LIVE") return NextResponse.json({ error: "진행 중인 방송에서만 소개할 수 있어요." }, { status: 409 });
      const target = body.productId ? await tx.liveStreamProduct.findUnique({
        where: { liveStreamId_productId: { liveStreamId, productId: body.productId } },
        select: { id: true, isVisible: true },
      }) : null;
      if (body.productId && !target) return NextResponse.json({ error: "방송에 없는 상품이에요." }, { status: 404 });
      if (target && !target.isVisible) return NextResponse.json({ error: "노출이 꺼진 상품이에요. 노출을 먼저 켜 주세요." }, { status: 400 });
      await tx.liveStreamProduct.updateMany({ where: { liveStreamId, isActive: true }, data: { isActive: false } });
      if (target) await tx.liveStreamProduct.update({ where: { id: target.id }, data: { isActive: true } });
      return NextResponse.json({ success: true });
    });
    if (result.ok) notifyLiveProducts(body.liveId);
    return result;
  }

  if (action === "toggle_past_in_shop") {
    // 종료된 방송을 셀러샵 "지난 방송 상품" 영역에 노출할지 셀러가 방송별로 on/off
    const role = session.user?.role;
    if (role !== "SELLER") return NextResponse.json({ error: "라이브 셀러만 가능" }, { status: 403 });
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id } });
    if (!seller) return NextResponse.json({ error: "라이브 셀러 프로필 없음" }, { status: 404 });

    const target = await prisma.liveStream.findUnique({ where: { id: body.liveId } });
    // 2026-12-08 2차: 채널 스튜디오(방송실 1)는 공식 샵에 보일 모든 방송실의 지난 방송을 고른다
    const canToggle = !!target && (target.sellerId === seller.id || ((await slotOf(seller.id))?.slotNo === 1 && (await walletMembers(seller.id)).includes(target.sellerId)));
    if (!target || !canToggle) {
      return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    }

    await prisma.liveStream.update({
      where: { id: body.liveId },
      data: { showPastInShop: Boolean(body.show) },
    });
    return NextResponse.json({ success: true, showPastInShop: Boolean(body.show) });
  }

  if (action === "chat") {
    const target = await prisma.liveStream.findUnique({ where: { id: body.liveId } });
    if (!target) return NextResponse.json({ error: "라이브를 찾을 수 없습니다." }, { status: 404 });
    // 2026-12-03: 빈 채팅·너무 긴 채팅·끝난 방송 채팅 막기
    const text = typeof body.message === "string" ? body.message.trim() : "";
    if (!text) return NextResponse.json({ error: "채팅 내용을 입력해 주세요." }, { status: 400 });
    if (text.length > CHAT_MAX) return NextResponse.json({ error: `채팅은 ${CHAT_MAX}자까지 보낼 수 있어요.` }, { status: 400 });
    if (target.status === "ENDED" || target.status === "CANCELLED") {
      return NextResponse.json({ error: "끝난 방송에는 채팅을 남길 수 없어요." }, { status: 400 });
    }
    body.message = text;
    if (typeof body.nickname === "string") body.nickname = body.nickname.trim().slice(0, 30);

    // 매니저/공지 배지는 클라이언트 값을 믿지 않고 서버가 판정한다.
    // 해당 라이브를 소유한 셀러 본인일 때만 isManager/isSystem 을 허용.
    let isOwner = false;
    if (session.user?.role === "SELLER") {
      const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id } });
      isOwner = !!seller && seller.id === target.sellerId;
    }

    // 채팅 관리(2026-12-16): 차단·채팅 금지·얼리기·느린 채팅·도배 방지·같은 내용 반복·금칙어 확인. 진행자·최고관리자는 거치지 않는다.
    const check = await checkViewerChat({
      liveId: target.id, sellerId: target.sellerId, userId: session.user!.id, text: body.message,
      isHost: isOwner || session.user?.role === "SUPER_ADMIN",
    });
    if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status });

    const msg = await prisma.liveChatMessage.create({
      data: {
        liveStreamId: body.liveId,
        userId: session.user!.id,
        nickname: body.nickname || session.user!.name || "익명",
        message: body.message,
        isManager: isOwner ? Boolean(body.isManager) : false,
        isSystem: isOwner ? Boolean(body.isSystem) : false,
        // 금칙어에 걸린 채팅은 저장은 하되 다른 사람에게는 가린다
        isHidden: check.hidden,
      },
    });
    if (check.hidden) return NextResponse.json({ message: msg, hidden: true });
    // 사이트 채팅 → YouTube 라이브 채팅 전달 (시스템 메시지 제외, 실패해도 채팅 저장에 영향 없음)
    if (!msg.isSystem) {
      if (target.platform === "FACEBOOK") {
        // 사이트 채팅 → Facebook 댓글(셀러 페이지 이름으로 "[닉네임] 내용") — 실패해도 채팅 저장에 영향 없음
        await forwardSiteChatToFacebook(body.liveId, msg.nickname, msg.message).catch((e) =>
          console.error("[live:chat] Facebook 댓글 전달 오류:", e),
        );
      } else {
        await forwardSiteChatToYoutube(body.liveId, msg.nickname, msg.message).catch((e) =>
          console.error("[live:chat] YouTube 채팅 전달 오류:", e),
        );
      }
    }
    return NextResponse.json({ message: msg });
  }

  if (action === "toggle_yt_forward") {
    // 사이트 채팅 → YouTube 전달 on/off (셀러 본인 라이브만)
    const role = session.user?.role;
    if (role !== "SELLER") return NextResponse.json({ error: "라이브 셀러만 가능" }, { status: 403 });
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id } });
    if (!seller) return NextResponse.json({ error: "라이브 셀러 프로필 없음" }, { status: 404 });

    const target = await prisma.liveStream.findUnique({ where: { id: body.liveId } });
    if (!target || target.sellerId !== seller.id) {
      return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    }

    const updated = await prisma.liveStream.update({
      where: { id: body.liveId },
      data: { ytChatForward: Boolean(body.enabled) },
    });
    return NextResponse.json({ success: true, ytChatForward: updated.ytChatForward });
  }

  if (action === "toggle_fb_forward") {
    // 사이트 채팅 → Facebook 댓글 보내기 on/off (셀러 본인 Facebook 방송만, 2026-11-30)
    const owner = await requireLiveOwner(session.user!.id, session.user?.role, body.liveId);
    if (owner.error) return owner.error;
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    const enabled = Boolean(body.enabled);
    try {
      await setFacebookForward(body.liveId, enabled);
    } catch {
      return NextResponse.json({ error: "Facebook 연동을 준비하고 있어요. 준비되면 바로 켤 수 있어요." }, { status: 503 });
    }
    return NextResponse.json({ success: true, fbChatForward: enabled });
  }

  if (action === "kakao_notify") {
    // 카카오 알림톡 수동 발송/재발송 (force: 이미 발송된 라이브도 다시 전송)
    const owned = await requireLiveOwner(session.user!.id, session.user?.role, body.liveId);
    if (owned.error) return owned.error;
    const result = await notifyLiveStartToFollowers(body.liveId, { force: true }).catch((e): LiveNotifyResult => {
      console.error("[live:kakao_notify] 알림톡 발송 오류:", e);
      return { notified: false, reason: String(e?.message || e) };
    });
    if (!result.notified) {
      return NextResponse.json(
        { success: false, message: `알림톡 발송 실패: ${result.reason || "알 수 없는 오류"}`, result },
        { status: 400 },
      );
    }
    return NextResponse.json({
      success: true,
      message: (result.queued ?? 0) > 0
        ? `알림톡 ${result.successCount}명 먼저 보냈어요. 남은 ${result.queued}명은 ${result.waitingBalance ? "충전하면" : "1분마다"} 이어서 보내요.`
        : `알림톡 발송 요청 완료 (접수 ${result.successCount}/${result.attempted}건)`,
      result,
    });
  }

  if (action === "claim_coupon") {
    if (!session) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });

    const coupon = await prisma.liveCoupon.findUnique({ where: { id: body.couponId }, include: { liveStream: { select: { endedAt: true } } } });
    if (!coupon) return NextResponse.json({ error: "쿠폰을 찾을 수 없습니다." }, { status: 404 });

    // 2026-12-09 이미 받은 사람은 수량이 다 찼어도 '이미 받은 쿠폰'으로 안내한다(예전엔 소진 확인이 먼저라 '모두 소진'으로 보였다)
    const existing = await prisma.userCoupon.findUnique({
      where: { liveCouponId_userId: { liveCouponId: body.couponId, userId: session.user!.id } },
    });
    if (existing) {
      return NextResponse.json({ alreadyClaimed: true, message: "이미 받으신 쿠폰입니다.", couponCode: coupon.code });
    }

    if (liveCouponExpired(coupon.liveStream.endedAt, coupon.validDays)) {
      return NextResponse.json({ error: "만료된 쿠폰입니다." }, { status: 410 });
    }

    // 수량 소진 확인(빠른 안내용 — 실제 잠금은 아래 트랜잭션)
    if (coupon.maxCount !== null && coupon.issuedCount >= coupon.maxCount) {
      return NextResponse.json({ error: "쿠폰이 모두 소진되었습니다.", soldOut: true }, { status: 400 });
    }

    // 쿠폰 발급 — 2026-12-09 수량 한정 쿠폰을 여러 명이 동시에 받으면 초과 발급되던 문제:
    // 남은 수량이 있을 때만 발급 수를 올리고(조건부 증가), 실패하면 소진으로 돌려보낸다. 같은 사람이 동시에 두 번 누르면 한 장만.
    const claimResult = await prisma
      .$transaction(async (tx) => {
        const bumped = await tx.liveCoupon.updateMany({
          where: { id: body.couponId, ...(coupon.maxCount !== null ? { issuedCount: { lt: coupon.maxCount } } : {}) },
          data: { issuedCount: { increment: 1 } },
        });
        if (bumped.count !== 1) return "SOLD_OUT" as const;
        await tx.userCoupon.create({ data: { liveCouponId: body.couponId, userId: session.user!.id } });
        return "OK" as const;
      })
      .catch((e: any) => {
        if (e?.code === "P2002") return "ALREADY" as const;
        throw e;
      });
    if (claimResult === "SOLD_OUT") {
      return NextResponse.json({ error: "쿠폰이 모두 소진되었습니다.", soldOut: true }, { status: 400 });
    }
    if (claimResult === "ALREADY") {
      return NextResponse.json({ alreadyClaimed: true, message: "이미 받으신 쿠폰입니다.", couponCode: coupon.code });
    }

    return NextResponse.json({ success: true, couponCode: coupon.code });
  }

  if (action === "delete") {
    const owned = await requireLiveOwner(session.user!.id, session.user?.role, body.liveId);
    if (owned.error) return owned.error;
    // 진행 중인 방송은 시청자가 보고 있으므로 삭제 불가 — 종료 후 지난 방송에서 삭제한다
    const target = await prisma.liveStream.findUnique({ where: { id: body.liveId }, select: { status: true } });
    if (target?.status === "LIVE") {
      return NextResponse.json({ error: "진행 중인 라이브는 삭제할 수 없습니다. 먼저 종료해 주세요." }, { status: 400 });
    }
    // 구매자가 받아 두고 아직 쓰지 않은(기한 안) 쿠폰이 있으면 지우지 않는다 — 방송을 지우면 받은 쿠폰도 사라지기 때문(2026-12-03)
    //  쿠폰 기한 = 방송 종료 시각 + 쿠폰 유효 일수(주문·쿠폰 확인과 같은 규칙). 아직 안 끝난 방송이면 기한 안으로 본다
    const liveInfo = await prisma.liveStream.findUnique({ where: { id: body.liveId }, select: { endedAt: true } });
    const unused = await prisma.userCoupon.findMany({
      where: { usedAt: null, liveCoupon: { liveStreamId: body.liveId } },
      select: { liveCoupon: { select: { validDays: true } } },
    });
    if (unused.length > 0) {
      const maxDays = unused.reduce((m, c) => Math.max(m, c.liveCoupon.validDays || 0), 0);
      const until = liveInfo?.endedAt ? new Date(liveInfo.endedAt).getTime() + maxDays * 86_400_000 : Infinity;
      if (until > Date.now()) {
        const untilText = Number.isFinite(until) ? `(${new Date(until + 9 * 3600_000).toISOString().slice(0, 10)}까지)` : "";
        return NextResponse.json({ error: `구매자가 받아 둔 쿠폰을 아직 쓸 수 있어 방송을 지울 수 없어요${untilText}. 쿠폰 기한이 지난 뒤 지워 주세요.` }, { status: 400 });
      }
    }
    await prisma.liveChatMessage.deleteMany({ where: { liveStreamId: body.liveId } });
    await prisma.liveStreamProduct.deleteMany({ where: { liveStreamId: body.liveId } });
    await prisma.liveStream.delete({ where: { id: body.liveId } });
    return NextResponse.json({ success: true });
  }

  // 일시정지·재개(2026-12-16) — 시청 화면의 영상·소리만 멈추고 휴식 화면을 보여 준다. 채팅·구매·쿠폰은 계속 된다.
  // 실제 송출(OBS·외부 플랫폼)과 녹화는 멈추지 않는다. 두 기기에서 동시에 눌러도 한 번만 바뀌게 조건부로 저장한다.
  if (action === "pause" || action === "resume") {
    const owned = await requireLiveOwner(session.user!.id, session.user?.role, body.liveId);
    if (owned.error) return owned.error;
    const pause = action === "pause";
    const changed = await prisma.liveStream.updateMany({
      where: { id: body.liveId, sellerId: owned.sellerId!, status: "LIVE", isPaused: !pause },
      data: { isPaused: pause },
    });
    if (changed.count === 0) {
      return NextResponse.json({ error: "방송 상태가 바뀌었어요. 목록을 다시 확인해 주세요." }, { status: 409 });
    }
    publishLivePause(body.liveId);
    notifyShow(body.liveId,"status");
    return NextResponse.json({ success: true, isPaused: pause });
  }

  if (action === "update") {
    const owned = await requireLiveOwner(session.user!.id, session.user?.role, body.liveId);
    if (owned.error) return owned.error;
    // 2026-12-16: 끝났거나 취소된 방송은 고칠 수 없다. 제목은 앞뒤 공백을 빼고 1~100자
    const current = await prisma.liveStream.findUnique({ where: { id: body.liveId }, select: { status: true, scheduledAt: true } });
    if (current?.status === "ENDED" || current?.status === "CANCELLED") {
      return NextResponse.json({ error: "끝났거나 취소된 방송은 수정할 수 없어요." }, { status: 400 });
    }
    let title: string | undefined;
    if (body.title !== undefined) {
      const trimmed = typeof body.title === "string" ? body.title.trim() : "";
      title = trimmed;
      if (trimmed.length < 1 || trimmed.length > 100) {
        return NextResponse.json({ error: "방송 제목은 1~100자로 넣어 주세요." }, { status: 400 });
      }
    }
    // 2026-12-17: 공유 카드 슬로건도 고칠 수 있다(빈 값 = 기본 문구). 소개는 빈 값이면 지운다
    let shareSlogan: string | null | undefined;
    if (body.shareSlogan !== undefined) {
      if (body.shareSlogan !== null && typeof body.shareSlogan !== "string") {
        return NextResponse.json({ error: "공유 카드 슬로건을 글자로 입력해 주세요." }, { status: 400 });
      }
      const normalized = normalizeLiveSlogan(body.shareSlogan);
      if (normalized.length > LIVE_SLOGAN_MAX) {
        return NextResponse.json({ error: `공유 카드 슬로건은 ${LIVE_SLOGAN_MAX}자까지 넣을 수 있어요.` }, { status: 400 });
      }
      shareSlogan = normalized || null;
    }
    let description: string | null | undefined;
    if (body.description !== undefined) {
      if (body.description !== null && typeof body.description !== "string") return NextResponse.json({ error: "방송 소개를 글자로 입력해 주세요." }, { status: 400 });
      const d = typeof body.description === "string" ? body.description.trim() : "";
      if (d.length > 2000) return NextResponse.json({ error: "방송 소개는 2,000자까지 넣을 수 있어요." }, { status: 400 });
      description = d || null;
    }
    // 예약 시간은 아직 시작하지 않은 방송만 바꾼다
    if (body.scheduledAt && current?.status !== "SCHEDULED") {
      return NextResponse.json({ error: "예약 시간은 시작 전 방송만 바꿀 수 있어요." }, { status: 400 });
    }
    const scheduledAt = body.scheduledAt ? parseKstDateTime(body.scheduledAt) : undefined;
    if (scheduledAt && !Number.isFinite(scheduledAt.getTime())) return NextResponse.json({ error: "예약 시간을 다시 골라 주세요." }, { status: 400 });
    // 바꾸지 않은 예약 시간(이미 지난 채로 남은 값)은 그대로 둔다 — 제목만 고칠 때 막히지 않게
    if (scheduledAt && scheduledAt.getTime() !== current?.scheduledAt?.getTime() && scheduledInPast(scheduledAt)) return NextResponse.json({ error: "이미 지난 시간이에요. 예약 시간을 다시 골라 주세요." }, { status: 400 });
    const changed = await prisma.liveStream.updateMany({
      where: { id: body.liveId, status: { notIn: ["ENDED", "CANCELLED"] } },
      data: { title, description, shareSlogan, thumbnailImage: body.thumbnailImage, scheduledAt },
    });
    if (changed.count === 0) return NextResponse.json({ error: "끝났거나 취소된 방송은 수정할 수 없어요." }, { status: 400 });
    const live = await prisma.liveStream.findUnique({ where: { id: body.liveId } });
    const { streamKey: _sk, ...liveSafe } = live ?? ({} as any);
    return NextResponse.json({ live: live ? liveSafe : null });
  }

  return NextResponse.json({ error: "알 수 없는 액션" }, { status: 400 });
}
