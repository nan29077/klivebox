// 라이브 방송 링크 → 어느 서비스 방송인지 구분 (화면·서버 공용, 2026-11-30)
// 셀러는 링크 칸 하나에 YouTube·Facebook(·Instagram·TikTok) 방송 링크를 넣고, 여기서 자동으로 구분한다.

export type ExternalPlatform = "YOUTUBE" | "FACEBOOK" | "INSTAGRAM" | "TIKTOK";

export const PLATFORM_LABEL: Record<string, string> = {
  YOUTUBE: "YouTube",
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  TIKTOK: "TikTok",
  IVS: "자체 송출",
};

export const PLATFORM_COLOR: Record<string, string> = {
  YOUTUBE: "#FF0000",
  FACEBOOK: "#1877F2",
  INSTAGRAM: "#E4405F",
  TIKTOK: "#111111",
};

const FB_HOST = /^(?:[a-z0-9-]+\.)*(?:facebook\.com|fb\.watch|fb\.com)$/i;

function hostOf(url: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    return u.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isFacebookUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const h = hostOf(url.trim());
  return !!h && FB_HOST.test(h);
}

export function isYoutubeUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const h = hostOf(url.trim());
  return !!h && /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i.test(h);
}

/** 링크로 방송 서비스 구분. 모르는 주소면 null */
export function detectLivePlatform(url: string | null | undefined): ExternalPlatform | null {
  const s = (url || "").trim();
  if (!s) return null;
  if (isYoutubeUrl(s)) return "YOUTUBE";
  if (isFacebookUrl(s)) return "FACEBOOK";
  const h = hostOf(s);
  if (!h) return null;
  if (/(^|\.)instagram\.com$/i.test(h)) return "INSTAGRAM";
  if (/(^|\.)tiktok\.com$/i.test(h)) return "TIKTOK";
  return null;
}

/**
 * Facebook 방송 링크에서 영상 번호 꺼내기.
 *  - facebook.com/{페이지}/videos/{번호}
 *  - facebook.com/watch/?v={번호}, facebook.com/watch/live/?v={번호}
 *  - facebook.com/video.php?v={번호}, facebook.com/{페이지}/live_videos/{번호}
 * fb.watch 짧은 주소·공유(share) 주소는 번호가 없어 null — 서버가 페이지 방송에서 찾아 연결한다.
 */
export function facebookVideoIdFromUrl(url: string | null | undefined): string | null {
  if (!url || !isFacebookUrl(url)) return null;
  const s = url.trim();
  const patterns = [/\/videos\/(?:[^/?#]+\/)?(\d{6,})/i, /[?&]v=(\d{6,})/i, /\/live_videos\/(\d{6,})/i, /\/reel\/(\d{6,})/i];
  for (const p of patterns) {
    const m = s.match(p);
    if (m) return m[1];
  }
  return null;
}

/** Facebook 공식 삽입 플레이어 주소(공개 방송만 재생된다) */
export function facebookEmbedUrl(url: string, opts: { autoplay?: boolean; mute?: boolean } = {}): string {
  const href = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
  const p = new URLSearchParams({
    href,
    show_text: "false",
    autoplay: opts.autoplay === false ? "false" : "true",
    mute: opts.mute === false ? "false" : "true",
    allowfullscreen: "true",
  });
  return `https://www.facebook.com/plugins/video.php?${p.toString()}`;
}

/** 채팅 메시지가 Facebook 댓글에서 온 것인지(댓글 번호 앞에 fb: 를 붙여 저장한다) */
export const FB_MESSAGE_PREFIX = "fb:";
export function isFacebookMessage(m: { ytMessageId?: string | null } | null | undefined): boolean {
  return !!m?.ytMessageId && m.ytMessageId.startsWith(FB_MESSAGE_PREFIX);
}
