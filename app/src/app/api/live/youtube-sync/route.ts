import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isMissingDbColumnError } from "@/lib/prismaErrors";
import { isForwardedText } from "@/lib/youtubeChatForward";
import { pushLiveChat } from "@/lib/live/chatPush";
import { getSimulcastSetting, simulcastVideoId } from "@/lib/simulcast";
import { directYoutubeChatId, moveToNewDirectChat } from "@/lib/youtube/directChat";
import { chatPollIntervalMs, recordYoutubeQuota, YT_COST, youtubeApiKey } from "@/lib/youtube/quota";

// YouTube 라이브 채팅 → 앱 채팅(LiveChatMessage) 병합 수집 엔드포인트
//
// 라이브 방송 화면(시청자/방송자)이 라이브 진행 중 주기적으로 호출한다.
// 서버가 서비스 공용 YouTube Data API v3 키로 liveChat/messages 를 폴링해
// 새 메시지를 isYoutube=true 로 저장하면, 기존 8초 채팅 폴링(/api/live?mode=detail)이
// 모든 접속 브라우저에 그대로 전달한다. (키득마켓/레어팜의 서버 폴링 방식을 DB 저장으로 적용)
//
// - 동시 다발 호출은 ytSyncedAt 타임스탬프를 원자적으로 선점(claim)해
//   실제 YouTube 폴링은 window 당 1회만 수행 → 쿼터 절약 + 중복 방지
// - 최초 폴링은 과거 백로그가 섞여 있어 커서만 저장하고 메시지는 건너뛴다
// - videoId → activeLiveChatId 조회 후 liveChat/messages 폴링 (레어팜/키득마켓 동일)

// YouTube 폴링 간격: 서비스 공용 쿼터의 남은 양과 YouTube 가 권한 간격에 따라 늘어난다(lib/youtube/quota).
// 시청 화면이 열려 있을 때만 호출되므로 보는 사람이 없으면 폴링도 멈춘다.
const MAX_INSERT = 80; // 한 번에 저장할 최대 메시지 수

// YouTube URL → videoId 추출 (watch?v=, youtu.be/, /live/, /embed/ 지원)
function extractYoutubeVideoId(url: string): string | null {
  const patterns = [
    /youtube\.com\/watch\?(?:[^#]*&)?v=([^&?#]+)/,
    /youtu\.be\/([^?]+)/,
    /youtube\.com\/live\/([^?/]+)/,
    /youtube\.com\/embed\/([^?/]+)/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    return await handleSync(req);
  } catch (e) {
    // yt* 컬럼 미반영 DB(prisma db push 전)에서는 폴링을 건너뛴다 (클라이언트 ping 은 무해하게 종료)
    if (isMissingDbColumnError(e)) return NextResponse.json({ skipped: "db_not_migrated" });
    console.error("[live/youtube-sync]", e);
    return NextResponse.json({ skipped: "error" });
  }
}

// 시청자 전원이 5초마다 이 엔드포인트를 부른다. 실제 폴링은 라이브당 4.5초에 1번뿐이므로,
// 같은 프로세스에서 방금 시도한 라이브는 DB 를 건드리지 않고 바로 돌려보낸다(아래 DB 선점은 그대로 유지 — 정확성 담당).
const g = globalThis as unknown as { __ytSyncGate?: Map<string, number> };
const lastAttempt: Map<string, number> = g.__ytSyncGate ?? (g.__ytSyncGate = new Map());
const gs = globalThis as unknown as { __ytSuggested?: Map<string, number> };
const suggestedInterval: Map<string, number> = gs.__ytSuggested ?? (gs.__ytSuggested = new Map());

async function handleSync(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const liveId = String(body?.liveId || "");
  if (!liveId) return NextResponse.json({ error: "liveId가 필요합니다." }, { status: 400 });

  const nowMs = Date.now();
  const interval = await chatPollIntervalMs(suggestedInterval.get(liveId));
  if (interval == null) return NextResponse.json({ skipped: "quota_saving" });
  const SYNC_THROTTLE_MS = interval - 500;
  if (nowMs - (lastAttempt.get(liveId) ?? 0) < SYNC_THROTTLE_MS) return NextResponse.json({ skipped: "throttled" });
  lastAttempt.set(liveId, nowMs);
  if (lastAttempt.size > 500) {
    for (const [id, at] of Array.from(lastAttempt)) if (nowMs - at > 60_000) (lastAttempt.delete(id), suggestedInterval.delete(id));
  }

  const live = await prisma.liveStream.findUnique({
    where: { id: liveId },
    select: {
      id: true,
      sellerId: true,
      status: true,
      platform: true,
      externalUrl: true,
      ytLiveChatId: true,
      ytNextPageToken: true,
      seller: { select: { youtubeChannelId: true } },
    },
  });
  if (!live) return NextResponse.json({ error: "라이브를 찾을 수 없습니다." }, { status: 404 });
  if (live.status !== "LIVE") return NextResponse.json({ skipped: "not_live" });
  // YouTube 방송이거나, 자체 송출 중 YouTube 로도 나가는 방송(동시 송출 또는 셀러가 프리즘·OBS로 직접 송출)만 채팅을 모은다
  let videoId: string | null = null;
  if (live.platform === "YOUTUBE" && live.externalUrl) videoId = extractYoutubeVideoId(live.externalUrl);
  else if (live.platform === "IVS") videoId = await simulcastVideoId(live.id);
  else return NextResponse.json({ skipped: "not_youtube" });
  const direct = live.platform === "IVS" && !videoId;
  if (!videoId && !direct) return NextResponse.json({ skipped: "no_video_id" });
  if (direct && !(await getSimulcastSetting(live.sellerId)).enabled) return NextResponse.json({ skipped: "off" });

  // 서비스 공용 키(서비스가 승인받은 YouTube 프로젝트)로만 읽는다 — 셀러 키 입력 불필요
  const apiKey = youtubeApiKey();
  if (!apiKey) return NextResponse.json({ skipped: "no_api_key" });

  // ── 폴링 window 원자적 선점: throttle 이내면 다른 요청이 이미 처리 중 → 스킵
  const now = new Date();
  const claim = await prisma.liveStream.updateMany({
    where: {
      id: liveId,
      OR: [{ ytSyncedAt: null }, { ytSyncedAt: { lt: new Date(now.getTime() - SYNC_THROTTLE_MS) } }],
    },
    data: { ytSyncedAt: now },
  });
  if (claim.count === 0) return NextResponse.json({ skipped: "throttled" });

  try {
    // 1) liveChatId 확보 (없으면 videos.list 로 activeLiveChatId 조회 후 캐시)
    let liveChatId = live.ytLiveChatId;
    let pageToken = live.ytNextPageToken;
    if (direct) {
      const found = await directYoutubeChatId(live);
      if (!found.chatId) return NextResponse.json({ skipped: found.reason });
      liveChatId = found.chatId;
      if (found.isNew) pageToken = null;
    } else if (!liveChatId) {
      const vRes = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${encodeURIComponent(videoId!)}&key=${apiKey}`,
      );
      void recordYoutubeQuota(YT_COST.videosList);
      if (!vRes.ok) return NextResponse.json({ skipped: "video_lookup_failed" });
      const vData = await vRes.json();
      liveChatId = vData.items?.[0]?.liveStreamingDetails?.activeLiveChatId ?? null;
      if (!liveChatId) return NextResponse.json({ skipped: "no_active_chat" });
      await prisma.liveStream.update({ where: { id: liveId }, data: { ytLiveChatId: liveChatId } });
    }

    // 2) liveChat/messages 폴링 (커서 기반)
    const params = new URLSearchParams({
      liveChatId,
      part: "snippet,authorDetails",
      maxResults: "200",
      key: apiKey,
    });
    const isFirstPage = !pageToken;
    if (pageToken) params.set("pageToken", pageToken);

    const cRes = await fetch(`https://www.googleapis.com/youtube/v3/liveChat/messages?${params.toString()}`);
    void recordYoutubeQuota(YT_COST.chatList);
    if (!cRes.ok) {
      // 채팅 종료/쿼터 초과 등 → 커서 리셋해 다음 폴링에서 재시도
      await prisma.liveStream.update({ where: { id: liveId }, data: { ytLiveChatId: null, ytNextPageToken: null } });
      const ended = cRes.status === 403 || cRes.status === 404;
      return NextResponse.json({ skipped: ended ? "chat_ended" : "poll_failed" });
    }
    const cData = await cRes.json();
    const nextPageToken: string | null = cData.nextPageToken ?? null;
    if (typeof cData.pollingIntervalMillis === "number") suggestedInterval.set(liveId, Math.min(60_000, cData.pollingIntervalMillis));

    // K 라이브 박스가 셀러 계정 명의로 보낸 메시지("[K 라이브 박스] ...")가 폴링으로 되돌아와
    // 사이트 채팅에 중복 표시되는 것 방지. 셀러가 YouTube에서 직접 친 일반 채팅은 프리픽스가 없어 통과한다.
    const sellerChannelId = live.seller?.youtubeChannelId || null;
    const isForwardedEcho = (it: any): boolean => {
      const author = it?.authorDetails || {};
      const fromSellerAccount =
        author.isChatOwner === true || (sellerChannelId && author.channelId === sellerChannelId);
      return Boolean(fromSellerAccount) && isForwardedText(String(it?.snippet?.displayMessage || ""));
    };

    // 최초 폴링은 과거 백로그를 저장하지 않고 커서만 확보 (도배 방지)
    let inserted = 0;
    if (!isFirstPage) {
      const items = (cData.items || [])
        .filter((it: any) => it?.id && it?.snippet?.displayMessage && !isForwardedEcho(it))
        .slice(-MAX_INSERT)
        .map((it: any) => ({
          liveStreamId: liveId,
          nickname: String(it.authorDetails?.displayName || "YouTube"),
          message: String(it.snippet.displayMessage),
          isYoutube: true,
          ytMessageId: String(it.id).slice(0, 191),
          // YouTube 게시 시각으로 저장 → 앱 채팅과 시간순으로 자연스럽게 병합
          createdAt: it.snippet?.publishedAt ? new Date(it.snippet.publishedAt) : now,
        }));
      if (items.length > 0) {
        const res = await prisma.liveChatMessage.createMany({ data: items, skipDuplicates: true });
        inserted = res.count;
        // 새 유튜브 채팅을 상세 캐시(2초)와 열린 시청 화면에 바로 반영한다
        if (inserted > 0) pushLiveChat(liveId, items.reduce((min: Date, m: { createdAt: Date }) => m.createdAt < min ? m.createdAt : min, now));
      }
    }

    // 직접 송출하던 YouTube 영상이 꺼졌으면, 셀러가 새로 켠 방송이 있는지 보고 그 채팅방으로 옮긴다
    if (direct && cData.offlineAt && (await moveToNewDirectChat({ ...live, ytLiveChatId: liveChatId }))) {
      return NextResponse.json({ inserted, hasChat: true });
    }
    await prisma.liveStream.update({ where: { id: liveId }, data: { ytNextPageToken: nextPageToken } });
    return NextResponse.json({ inserted, hasChat: true });
  } catch (e) {
    console.error("[live/youtube-sync]", e);
    return NextResponse.json({ skipped: "error" });
  }
}
