// YouTube 영상이 아직 시청 가능한지 확인한다.
// 셀러가 유튜브에서 방송 영상을 삭제·비공개·퍼가기 금지로 바꾸면 oEmbed가 200이 아닌 응답(401/403/404)을 준다.
// 지난 방송 시청 페이지에서 "노시그널" 화면을 띄울지 판단하는 데 쓴다.

const YT_ID_PATTERNS = [
  /youtube\.com\/watch\?(?:[^#]*&)?v=([^&?#]+)/,
  /youtu\.be\/([^?]+)/,
  /youtube\.com\/live\/([^?/]+)/,
  /youtube\.com\/embed\/([^?/]+)/,
];

export function getYoutubeVideoId(url: string | null | undefined): string | null {
  if (!url) return null;
  for (const pattern of YT_ID_PATTERNS) {
    const match = url.match(pattern);
    if (match) return match[1];
  }
  return null;
}

// 같은 영상을 여러 시청자가 열 때마다 유튜브를 두드리지 않도록 10분 캐시
const CACHE_TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { available: boolean; at: number }>();

export async function isYoutubeVideoAvailable(videoId: string): Promise<boolean> {
  const hit = cache.get(videoId);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.available;

  try {
    const target = encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`);
    const res = await fetch(`https://www.youtube.com/oembed?url=${target}&format=json`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    const available = res.ok;
    cache.set(videoId, { available, at: Date.now() });
    return available;
  } catch {
    // 네트워크 오류·타임아웃은 판단 불가 — 영상을 막지 않도록 시청 가능으로 본다 (캐시하지 않음)
    return true;
  }
}
