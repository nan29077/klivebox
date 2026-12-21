// 방송 미니 플레이어(2026-12-20) — 시청 화면을 떠나 사이트 안 다른 화면으로 가도 방송을 구석 작은 창으로 이어 본다.
// 시청 화면이 떠날 때 openMiniLive 로 정보를 남기고, 사이트 공통 MiniLivePlayer 가 받아서 띄운다.
// 같은 탭 안에서만 쓰도록 sessionStorage 에 둔다(새로고침해도 같은 탭이면 이어서 띄움).

export type MiniLiveInfo = {
  code: string;
  roomId?: string;
  title: string;
  platform: "IVS" | "YOUTUBE";
  /** 자체 송출 재생 주소 또는 유튜브 삽입 주소 */
  src: string;
  sellerName?: string | null;
  muted?: boolean;
  openedAt: number;
};

export const MINI_LIVE_KEY = "klb.miniLive";
export const MINI_LIVE_EVENT = "klb:mini-live";

export function readMiniLive(): MiniLiveInfo | null {
  try {
    const raw = sessionStorage.getItem(MINI_LIVE_KEY);
    if (!raw) return null;
    const info = JSON.parse(raw) as MiniLiveInfo;
    if (!info?.code || !info.src || (info.platform !== "IVS" && info.platform !== "YOUTUBE")) return null;
    // 너무 오래된 기록(12시간)은 쓰지 않는다
    if (Date.now() - (info.openedAt || 0) > 12 * 3600_000) return null;
    return info;
  } catch {
    return null;
  }
}

export function openMiniLive(info: Omit<MiniLiveInfo, "openedAt">) {
  try { sessionStorage.setItem(MINI_LIVE_KEY, JSON.stringify({ ...info, openedAt: Date.now() })); } catch {}
  try { window.dispatchEvent(new Event(MINI_LIVE_EVENT)); } catch {}
}

export function closeMiniLive() {
  try { sessionStorage.removeItem(MINI_LIVE_KEY); } catch {}
  try { window.dispatchEvent(new Event(MINI_LIVE_EVENT)); } catch {}
}

/** 이 브라우저에서 영상 "화면 속 화면"(휴대폰 홈·다른 앱 위 작은 창)을 쓸 수 있는지 */
export function systemPipSupported(video?: HTMLVideoElement | null): boolean {
  if (typeof document === "undefined") return false;
  const v = video as any;
  if ((document as any).pictureInPictureEnabled && (!v || !v.disablePictureInPicture)) return true;
  return !!v && typeof v.webkitSupportsPresentationMode === "function" && v.webkitSupportsPresentationMode("picture-in-picture");
}

/** 화면 속 화면 켜기/끄기. 성공하면 true */
export async function toggleSystemPip(video: HTMLVideoElement | null): Promise<boolean> {
  if (!video) return false;
  const v = video as any;
  try {
    if ((document as any).pictureInPictureElement === video) { await (document as any).exitPictureInPicture(); return true; }
    if (typeof v.requestPictureInPicture === "function" && (document as any).pictureInPictureEnabled) {
      await v.requestPictureInPicture();
      return true;
    }
    if (typeof v.webkitSetPresentationMode === "function") {
      v.webkitSetPresentationMode(v.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture");
      return true;
    }
  } catch {}
  return false;
}
