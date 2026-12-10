import { recordYoutubeQuota, YT_COST, youtubeApiKey } from "@/lib/youtube/quota";

// YouTube 라이브 영상의 실제 방송 시작 시각(actualStartTime)을 조회한다.
// 유튜브 플레이어의 재생 위치(초)는 이 시각을 0초로 하므로,
// "시작 시각 + 재생 위치" 로 지금 화면에 보이는 장면의 실제 시각을 알 수 있다.
// 사이트의 LiveStream.startedAt 은 셀러가 '시작'을 누른 시각이라 유튜브 송출 시작과 수 분~수십 분 어긋날 수 있다.

const START_CACHE_MS = 60 * 60 * 1000; // 시작 시각은 한 번 정해지면 바뀌지 않음
const MISS_CACHE_MS = 60 * 1000; // 아직 방송 전이거나 조회 실패 — 잠시 후 재시도
const cache = new Map<string, { startedAt: string | null; at: number }>();

// 서비스 공용 키 사용(셀러 키 입력 없음). sellerId 는 예전 호출부 호환용.
export async function getSellerYoutubeApiKey(_sellerId: string): Promise<string> {
  return youtubeApiKey();
}

export async function getYoutubeActualStart(videoId: string, sellerId: string): Promise<string | null> {
  const hit = cache.get(videoId);
  if (hit && Date.now() - hit.at < (hit.startedAt ? START_CACHE_MS : MISS_CACHE_MS)) return hit.startedAt;

  let startedAt: string | null = null;
  try {
    const apiKey = await getSellerYoutubeApiKey(sellerId);
    if (apiKey) {
      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${encodeURIComponent(videoId)}&key=${apiKey}`,
        { cache: "no-store", signal: AbortSignal.timeout(4000) },
      );
      void recordYoutubeQuota(YT_COST.videosList);
      if (res.ok) {
        const data = await res.json();
        startedAt = data.items?.[0]?.liveStreamingDetails?.actualStartTime ?? null;
      }
    }
  } catch {
    startedAt = null;
  }
  cache.set(videoId, { startedAt, at: Date.now() });
  return startedAt;
}
