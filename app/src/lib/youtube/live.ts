import "server-only";
// 셀러 본인 YouTube 채널에 라이브 방송을 만들고(동시 송출용) 끝내는 헬퍼.
// 셀러가 한 번 연결한 OAuth(youtube.force-ssl) 토큰을 쓴다 — 셀러는 YouTube 스튜디오에서 따로 방송을 만들 필요가 없다.
// 쿼터: 방송/스트림 생성·연결·종료는 각 50단위(서비스 공용 쿼터에 기록).
import { recordYoutubeQuota, YT_COST } from "./quota";

const API = "https://www.googleapis.com/youtube/v3";

export class YoutubeLiveError extends Error {
  constructor(message: string, public reason?: string) {
    super(message);
  }
}

async function call(token: string, method: "POST" | "GET", path: string, query: Record<string, string>, body: unknown, units: number) {
  const res = await fetch(`${API}/${path}?${new URLSearchParams(query)}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  void recordYoutubeQuota(units);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason: string | undefined = data?.error?.errors?.[0]?.reason;
    throw new YoutubeLiveError(friendly(reason, data?.error?.message), reason);
  }
  return data;
}

function friendly(reason?: string, msg?: string) {
  switch (reason) {
    case "liveStreamingNotEnabled":
      return "이 YouTube 채널은 아직 라이브 스트리밍이 켜져 있지 않아요. YouTube 스튜디오에서 라이브 스트리밍을 먼저 사용 설정해 주세요(처음엔 최대 24시간 걸려요).";
    case "insufficientLivePermissions":
    case "forbidden":
      return "YouTube 채널 권한이 부족해요. 채널 연결을 해제한 뒤 다시 연결해 주세요.";
    case "quotaExceeded":
    case "rateLimitExceeded":
      return "오늘 YouTube 사용량 한도에 닿아 동시 송출을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.";
    case "authError":
    case "unauthorized":
      return "YouTube 연결이 만료됐어요. 채널을 다시 연결해 주세요.";
    default:
      return msg ? `YouTube 오류: ${String(msg).slice(0, 160)}` : "YouTube 방송을 만들지 못했어요.";
  }
}

export type CreatedYoutubeLive = { broadcastId: string; streamId: string; rtmpUrl: string; liveChatId: string | null };

/** 방송(공개 범위 지정) + 송출 스트림을 만들고 서로 연결한다. 실패 시 만든 것은 정리를 시도한다. */
export async function createYoutubeLive(token: string, opts: { title: string; description?: string; privacy?: "public" | "unlisted" | "private" }): Promise<CreatedYoutubeLive> {
  const title = opts.title.slice(0, 100) || "라이브 방송";
  const broadcast = await call(
    token,
    "POST",
    "liveBroadcasts",
    { part: "snippet,status,contentDetails" },
    {
      snippet: { title, description: (opts.description ?? "").slice(0, 4800), scheduledStartTime: new Date().toISOString() },
      status: { privacyStatus: opts.privacy ?? "public", selfDeclaredMadeForKids: false },
      // 신호가 잠깐 끊겨도 유튜브 방송이 끝나지 않게 자동 종료를 끈다. 종료는 우리 방송이 끝날 때 completeYoutubeLive 가 한다(2026-12-22).
      contentDetails: { enableAutoStart: true, enableAutoStop: false, latencyPreference: "ultraLow", enableDvr: true },
    },
    YT_COST.broadcastInsert,
  );
  const stream = await call(
    token,
    "POST",
    "liveStreams",
    { part: "snippet,cdn,contentDetails" },
    { snippet: { title: `${title} (동시 송출)` }, cdn: { ingestionType: "rtmp", resolution: "variable", frameRate: "variable" }, contentDetails: { isReusable: false } },
    YT_COST.streamInsert,
  );
  const ing = stream?.cdn?.ingestionInfo;
  if (!ing?.ingestionAddress || !ing?.streamName) throw new YoutubeLiveError("YouTube 송출 주소를 받지 못했어요.");
  await call(token, "POST", "liveBroadcasts/bind", { id: broadcast.id, streamId: stream.id, part: "id,contentDetails" }, null, YT_COST.broadcastBind);
  return {
    broadcastId: broadcast.id,
    streamId: stream.id,
    rtmpUrl: `${String(ing.ingestionAddress).replace(/\/$/, "")}/${ing.streamName}`,
    liveChatId: broadcast?.snippet?.liveChatId ?? null,
  };
}

/** 이어 보낼 수 있는 방송이면 송출 주소를 다시 읽는다. 이미 끝난 방송이면 null */
export async function resumableYoutubeLive(token: string, broadcastId: string, streamId: string): Promise<string | null> {
  const [broadcast, stream] = await Promise.all([
    call(token, "GET", "liveBroadcasts", { part: "status", id: broadcastId }, null, 1),
    call(token, "GET", "liveStreams", { part: "cdn", id: streamId }, null, 1),
  ]);
  const status = broadcast?.items?.[0]?.status?.lifeCycleStatus;
  const ing = stream?.items?.[0]?.cdn?.ingestionInfo;
  if (!status || status === "complete" || status === "revoked" || !ing?.ingestionAddress || !ing?.streamName) return null;
  return `${String(ing.ingestionAddress).replace(/\/$/, "")}/${ing.streamName}`;
}

/** 방송 종료. 자동 종료를 쓰지 않으므로 실패하면 두 번까지 다시 시도한다. 이미 끝났으면 무시. */
export async function completeYoutubeLive(token: string, broadcastId: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await call(token, "POST", "liveBroadcasts/transition", { broadcastStatus: "complete", id: broadcastId, part: "status" }, null, YT_COST.broadcastTransition);
      return true;
    } catch (e) {
      // 이미 끝났거나 시작하지 않은 방송은 다시 시도해도 같다
      if (["redundantTransition", "invalidTransition", "liveBroadcastNotFound"].includes((e as YoutubeLiveError).reason ?? "")) return false;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
  return false;
}
