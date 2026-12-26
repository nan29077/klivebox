"use client";

// Amazon IVS 재생 플레이어 (자체 송출 라이브·녹화 다시보기 공용).
// - IVS Player SDK 를 CDN 에서 로드해 HLS 를 재생. SDK 미지원/로드 실패 시 Safari 네이티브 HLS 로 폴백.
// - 부모는 ref 로 mute/pause 를 제어한다 (시청 페이지의 소리·일시정지 버튼).
// - 방송 전/송출 끊김이면 "방송 준비 중" 안내를 덮어 보여 주고 첫 재연결은 빠르게, 실패가 반복되면 간격을 늘린다.
// - 시청 화면(watchMode, 2026-12-20):
//   · 다른 창·앱에 갔다 오면 브라우저가 멈춰 둔 영상을 알아채 [지금 방송 이어보기] 버튼을 띄운다.
//     누르면 멈춘 장면이 아니라 지금 방송 중인 장면으로 다시 연결하고 소리도 함께 켠다.
//   · 새로고침 직후 브라우저가 소리 자동 재생을 막으면(실제는 음소거) 부모에게 알려 소리 버튼 표시를 맞추고
//     [소리 켜기] 버튼을 띄운다(한 번만 누르면 소리가 난다).
//   · 방송 중 돌려보기(timeshift): src 가 녹화 주소이고, 아래 막대로 원하는 지점을 고르고 [실시간 보기]로 돌아간다.

import { useBrandAsset } from "@/components/shared/BrandProvider";
import { type ReactNode, forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Play, Radio, Volume2, VolumeX } from "lucide-react";
import KliveboxLoader from "@/components/shared/KliveboxLoader";
import { systemPipSupported, toggleSystemPip } from "@/lib/live/miniLive";

const IVS_PLAYER_VERSION = process.env.NEXT_PUBLIC_IVS_PLAYER_VERSION || "1.40.0";
const IVS_PLAYER_SRC = `https://player.live-video.net/${IVS_PLAYER_VERSION}/amazon-ivs-player.min.js`;

export type IvsPlayerHandle = {
  setMuted: (muted: boolean) => void;
  pause: () => void;
  play: () => void;
  /** 방송 중이면 지금 방송 중인 장면으로 다시 연결해 재생한다(멈춘 장면에서 이어 틀지 않음) */
  goLive?: () => void;
  rewindTen?: () => void;
  /** IVS 서버에서 시청자까지의 지연. 카메라·인코더 구간은 포함하지 않는다. */
  liveDelay?: () => number | null;
  /** 휴대폰 홈·다른 앱 위 작은 창(화면 속 화면) 켜기/끄기(2026-12-20) */
  togglePip?: () => Promise<boolean>;
  /** 화면 속 화면을 쓸 수 있는 브라우저인지 */
  pipSupported?: () => boolean;
};

type Props = {
  src: string;
  /** 지난 방송(녹화) 재생이면 true — 오프라인 안내 대신 종료 안내 */
  isVod?: boolean;
  muted?: boolean;
  title?: string;
  className?: string;
  bufferingIndicator?: ReactNode;
  /** 재생 위치(초)를 알려 준다 — 녹화 다시보기 채팅 동기화용 */
  onTimeUpdate?: (seconds: number) => void;
  onPlayingChange?: (playing: boolean) => void;
  onControlReady?: (ready: boolean) => void;
  /** 대문 미리보기(2026-12-16): 화질을 480p 이하로 제한하고, 잠금화면 재생 정보는 넣지 않는다 */
  preview?: boolean;
  /** 라이브 시청 화면(2026-12-20): 멈춤 복귀 버튼·소리 자동 차단 안내를 쓴다 */
  watchMode?: boolean;
  /** 시청자가 직접 일시정지한 상태 — 이때는 [이어보기] 버튼을 띄우지 않는다 */
  paused?: boolean;
  /** 실제 음소거 상태가 바뀌면 알린다(브라우저 자동 음소거·이어보기로 소리 켬) */
  onMutedChange?: (muted: boolean) => void;
  /** 방송 중 돌려보기: src 가 녹화 주소. 막대와 [실시간 보기] 버튼을 보여 준다 */
  timeshift?: boolean;
  /** 시청자가 실시간으로 이동할 때만 부른다. */
  onGoLive?: () => void;
  /** 미니 플레이어처럼 작은 창(2026-12-20): 이어보기 버튼을 작게, 소리 안내는 숨긴다 */
  compact?: boolean;
  /** 방송 중이고 영상이 한 번이라도 들어왔던 방송(2026-12-22) — 영상이 없으면 '준비 중'이 아니라 '잠시 끊김'으로 안내한다 */
  interrupted?: boolean;
};

/** 돌려보기 막대용 "1:05:09" / "3:07" 표시 */
function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

/** 브라우저가 "소리 있는 자동 재생"을 막았을 때 나는 오류인지 */
function isAutoplayBlocked(err: any): boolean {
  const text = `${err?.name ?? ""} ${err?.type ?? ""} ${err?.message ?? ""}`;
  return /NotAllowed|autoplay|user gesture|interact/i.test(text);
}

/**
 * 이 화면을 연 뒤 시청자가 아직 아무것도 누르지 않았는지(2026-12-26).
 * 새로고침 직후에는 브라우저가 소리 있는 재생을 막는다. 지원하지 않는 브라우저는 false.
 */
export function noGestureYet(): boolean {
  const activation = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
  return activation ? !activation.hasBeenActive : false;
}

/** 휴대폰 잠금화면·재생 알림에 보여 줄 정사각형 로고(2026-12-16) */
function setMediaSession(title: string | undefined, artwork: string) {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: title || "라이브 방송",
      artist: "K-livebox",
      artwork: [{ src: artwork, sizes: "512x512", type: "image/png" }],
    });
  } catch {}
}

/** 미리보기는 자동 화질의 상한만 낮춘다. 입장 시 버퍼를 비우는 강제 화질 변경을 피한다. */
function limitPreview(player: any, preview: boolean) {
  try {
    const qualities: { height: number; bitrate: number }[] = player.getQualities?.() ?? [];
    const allowed = qualities.filter(q => !preview || q.height <= 480).sort((a, b) => b.bitrate - a.bitrate);
    if (allowed[0]) player.setAutoMaxQuality?.(allowed[0]);
  } catch {}
}

// iOS의 기본 HLS 경로에서만 공식 IVS 워커를 사용한다. 라이브 페이지 밖에서는 등록하지 않는다.
function mobilePlaybackOptions(video: HTMLVideoElement) {
  const scope = window.location.pathname.match(/^\/live(?:-room)?\//)?.[0];
  if (!scope || !window.isSecureContext || !("serviceWorker" in navigator) ||
      !video.canPlayType("application/vnd.apple.mpegurl") || window.MediaSource) return;
  return { serviceWorker: { url: "/ivs-worker.js", scope } };
}

function serverDelay(player: any): number | null {
  try {
    const seconds = player?.getLiveLatency?.();
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  } catch { return null; }
}

let sdkPromise: Promise<any> | null = null;
function loadIvsSdk(): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  const w = window as any;
  if (w.IVSPlayer) return Promise.resolve(w.IVSPlayer);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = IVS_PLAYER_SRC;
    s.async = true;
    s.onload = () => (w.IVSPlayer ? resolve(w.IVSPlayer) : reject(new Error("IVSPlayer 전역 없음")));
    s.onerror = () => { sdkPromise = null; reject(new Error("IVS Player SDK 로드 실패")); };
    document.head.appendChild(s);
  });
  return sdkPromise;
}

const IvsPlayer = forwardRef<IvsPlayerHandle, Props>(function IvsPlayer(
  { src, isVod = false, muted = false, title, className = "", bufferingIndicator, onTimeUpdate, onPlayingChange, onControlReady, preview = false,
    watchMode = false, paused = false, onMutedChange, timeshift = false, onGoLive, compact = false, interrupted = false },
  ref,
) {
  const artwork = useBrandAsset("media-artwork-512.png");
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerRef = useRef<any>(null);
  const [mode, setMode] = useState<"loading" | "sdk" | "native" | "unsupported">("loading");
  const [offline, setOffline] = useState(false);
  const [buffering, setBuffering] = useState(true);
  // 이 화면에서 한 번이라도 재생했으면 그 뒤의 끊김은 '잠시 끊김'이다. 방송 주소가 바뀌면 다시 센다.
  const [playedSrc, setPlayedSrc] = useState<string | null>(null);
  const dropped = interrupted || playedSrc === src;
  useEffect(() => {
    if (offline || mode === "unsupported") onControlReady?.(false);
  }, [offline, mode, onControlReady]);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const titleRef = useRef(title);
  titleRef.current = title;
  // 시청 화면 전용 상태(2026-12-20)
  const [delayed, setDelayed] = useState(false);
  const [stalled, setStalled] = useState(false); // 브라우저가 멈춰 둔 방송 → [지금 방송 이어보기]
  const [autoMuted, setAutoMuted] = useState(false); // 브라우저가 소리를 막아 음소거로 재생 중
  const [tsPos, setTsPos] = useState({ start: 0, cur: 0, end: 0 }); // 돌려보기 재생 위치·녹화 끝
  const [tsDrag, setTsDrag] = useState<number | null>(null);
  const selfPauseRef = useRef(false); // 우리가 직접 멈춘 것(일시정지 버튼)은 "멈춤"으로 보지 않는다
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const onMutedChangeRef = useRef(onMutedChange);
  onMutedChangeRef.current = onMutedChange;
  const onGoLiveRef = useRef(onGoLive);
  onGoLiveRef.current = onGoLive;
  const resumeCorrectionAt = useRef(0);
  const liveMode = watchMode && !isVod && !timeshift;
  const liveModeRef = useRef(liveMode);
  liveModeRef.current = liveMode;
  const previewRef = useRef(preview);
  previewRef.current = preview;
  const watchModeRef = useRef(watchMode);
  watchModeRef.current = watchMode;
  const [recordingRetry, setRecordingRetry] = useState(0);
  const [recordingEnded, setRecordingEnded] = useState(false);
  const lastPosition = useRef<number | null>(null);
  const queuedBack = useRef(0);
  const scrubPointer = useRef<number | null>(null);
  const rewindTen = useRef<() => void>(() => {});
  const recordingRange = useRef<{ start: number; end: number } | null>(null);
  const srcRef = useRef(src);
  srcRef.current = src;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  /** 소리 막힘 → 음소거로라도 재생하고 부모 표시를 맞춘다 */
  const fallBackToMuted = () => {
    if (!watchModeRef.current) return;
    const p = playerRef.current, v = videoRef.current;
    try { p?.setMuted?.(true); } catch {}
    if (v) { v.muted = true; v.play().catch(() => {}); }
    try { p?.play?.(); } catch {}
    setAutoMuted(true);
    onMutedChangeRef.current?.(true);
  };

  // ── 초기화 ────────────────────────────────────────────────
  useEffect(() => {
    let disposed = false;
    const video = videoRef.current;
    if (!video || timeshift) return;

    // 재생 SDK를 못 쓰는 브라우저도 끊김 안내와 자동 재연결을 받게 한다(2026-12-22)
    const nativeEvents = new AbortController();
    let startCheck: ReturnType<typeof setInterval> | undefined;
    const startNativePlayback = () => {
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        const lost = () => { if (!disposed) { setBuffering(false); setOffline(true); onPlayingChange?.(false); } };
        const listen = { signal: nativeEvents.signal };
        video.addEventListener("error", lost, listen);
        if (!isVod) video.addEventListener("ended", lost, listen);
        video.addEventListener("playing", () => { if (!disposed) { setPlayedSrc(src); setOffline(false); onPlayingChange?.(true); } }, listen);
        video.src = src;
        video.muted = mutedRef.current;
        video.play().catch((e) => { if (!disposed && isAutoplayBlocked(e)) fallBackToMuted(); });
        setMode("native");
        setBuffering(false);
      } else {
        setMode("unsupported");
        setBuffering(false);
      }
    };

    loadIvsSdk()
      .then((IVSPlayer) => {
        if (disposed) return;
        if (!IVSPlayer.isPlayerSupported) { startNativePlayback(); return; }
        const options = !isVod ? mobilePlaybackOptions(video) : undefined;
        if (options) video.crossOrigin = "anonymous";
        const player = IVSPlayer.create(options);
        playerRef.current = player;
        player.attachHTMLVideoElement(video);
        player.setAutoplay(true);
        player.setMuted(mutedRef.current);
        // 녹화 HLS를 실시간 저지연 모드로 재생하지 않는다.
        player.setLiveLowLatencyEnabled(!isVod);
        // 끊겼다 다시 재생할 때 지연이 누적되지 않도록 한다. 녹화·되감기는 제외한다.
        if (!isVod) {
          player.setRebufferToLive?.(true);
          // 망이 양호할 때만 첫 재생 대기를 줄인다. 화질·해상도와 DVR 설정은 건드리지 않는다.
          const network = (navigator as Navigator & { connection?: { effectiveType?: string; rtt?: number; saveData?: boolean } }).connection;
          if (network?.effectiveType === "4g" && !network.saveData && (network.rtt ?? Infinity) <= 150) {
            player.setInitialBufferDuration?.(0.75);
          }
        }
        const { PlayerState, PlayerEventType } = IVSPlayer;
        player.addEventListener(PlayerState.PLAYING, () => {
          setOffline(false); setBuffering(false); onPlayingChange?.(true);
          setPlayedSrc(src);
          setStalled(false);
          // 소리를 켜 둔 상태인데 브라우저가 음소거로 재생시켰으면 표시를 실제와 맞춘다(새로고침 직후)
          if (watchModeRef.current && !mutedRef.current) {
            let actuallyMuted = false;
            try { actuallyMuted = !!player.isMuted?.() || !!videoRef.current?.muted; } catch {}
            if (actuallyMuted) { setAutoMuted(true); onMutedChangeRef.current?.(true); }
          }
          if (!previewRef.current) setMediaSession(titleRef.current, artwork);
        });
        if (preview) player.addEventListener(PlayerState.READY, () => limitPreview(player, previewRef.current));
        player.addEventListener(PlayerState.BUFFERING, () => {
          if (video.currentTime > 0 && !isVod) resumeCorrectionAt.current = performance.now() + 15000;
          setBuffering(true);
        });
        player.addEventListener(PlayerState.IDLE, () => onPlayingChange?.(false));
        player.addEventListener(PlayerState.ENDED, () => {
          onPlayingChange?.(false);
          if (!isVod) setOffline(true);
        });
        player.addEventListener(PlayerEventType.ERROR, (err: any) => {
          // 소리 있는 자동 재생이 막힌 것이면 방송 준비 중이 아니다 → 음소거로 재생(2026-12-20)
          if (watchModeRef.current && isAutoplayBlocked(err)) { fallBackToMuted(); return; }
          // 404/정지(송출 전)·네트워크 오류 → 오프라인 안내 후 재시도
          setBuffering(false);
          setOffline(true);
          if (process.env.NODE_ENV !== "production") console.warn("[IvsPlayer]", err?.type, err?.code, err?.message);
        });
        player.addEventListener(PlayerEventType.TIME_UPDATE, (t: number) => onTimeUpdate?.(t));
        // 소리 자동 재생이 막히면 SDK 가 알려 준다 — 소리를 끈 채 바로 재생하고 [소리 켜기]를 띄운다(2026-12-26)
        for (const blocked of [PlayerEventType.AUDIO_BLOCKED, PlayerEventType.PLAYBACK_BLOCKED]) {
          if (blocked) player.addEventListener(blocked, () => { if (!disposed && !pausedRef.current) fallBackToMuted(); });
        }
        player.load(src);
        player.play();
        setMode("sdk");
        // 알림도 오류도 없이 그냥 멈춰 있는 브라우저도 있어 첫 15초 동안 확인한다(한 번이라도 재생됐으면 그만 본다 —
        // 그 뒤의 멈춤은 다른 창에 다녀온 경우라 [지금 방송 이어보기]가 맡는다)
        if (watchModeRef.current) {
          let checks = 0;
          startCheck = setInterval(() => {
            const v = videoRef.current;
            if (disposed || !v || ++checks > 20 || v.played.length > 0) { clearInterval(startCheck); return; }
            if (!v.paused || pausedRef.current || document.hidden) return;
            let state = "";
            try { state = String(player.getState?.() ?? ""); } catch {}
            if (state === PlayerState.PLAYING || state === PlayerState.BUFFERING || (v.readyState < 2 && checks < 5)) return;
            if (v.muted) { try { player.play(); } catch {} } else fallBackToMuted();
          }, 750);
        }
      })
      .catch(() => { if (!disposed) startNativePlayback(); });

    setDelayed(false);
    setStalled(false);
    return () => {
      disposed = true;
      clearInterval(startCheck);
      nativeEvents.abort();
      try { playerRef.current?.delete?.(); } catch {}
      playerRef.current = null;
      video.removeAttribute("src");
      video.load();
    };
    // src 가 바뀌면 플레이어를 다시 만든다
  }, [src, isVod, timeshift]);

  // 이미 준비된 대문 영상은 같은 연결로 이어서 본다. 첫 재생 이벤트가 지난 뒤에도 조작부를 활성화한다.
  const wasPreview = useRef(preview);
  useEffect(() => {
    const entered = wasPreview.current && !preview && liveMode;
    wasPreview.current = preview;
    if (!entered || offline) return;
    const video = videoRef.current;
    if (playerRef.current) limitPreview(playerRef.current, false);
    if (video && video.readyState >= 2) {
      onControlReady?.(true);
      setMediaSession(titleRef.current, artwork);
      if (!pausedRef.current) {
        video.play().catch(error => { if (isAutoplayBlocked(error)) fallBackToMuted(); });
      }
    }
  }, [preview, liveMode, offline, onControlReady, artwork]);

  // 대문에서 쌓인 지연도 입장 전에 줄인다. 자동 화질은 유지하고 여유 버퍼가 있는 동안만 보정한다.
  useEffect(() => {
    if ((!liveMode && !preview) || isVod || timeshift || mode !== "sdk" || paused || stalled || offline || buffering) return;
    const player = playerRef.current;
    const video = videoRef.current;
    if (!player?.setPlaybackRate || !video) return;
    let quality = video.getVideoPlaybackQuality?.();
    let speed = 1;
    let late = 0;
    const rate = (next: number) => {
      if (next === speed || playerRef.current !== player) return;
      try { player.setPlaybackRate(next); speed = next; } catch {}
    };
    const reset = () => { late = 0; rate(1); };
    const recover = () => {
      reset();
      resumeCorrectionAt.current = performance.now() + 15000;
    };
    const check = () => {
      try {
        // 프레임 손실이 큰 기기나 방금 버퍼링한 기기는 정상 속도로 회복할 시간을 준다.
        const next = video.getVideoPlaybackQuality?.();
        if (next && quality) {
          const total = next.totalVideoFrames - quality.totalVideoFrames;
          const dropped = next.droppedVideoFrames - quality.droppedVideoFrames;
          if (total >= 10 && dropped / total >= 0.1) recover();
        }
        quality = next;
        const lag = serverDelay(player);
        let buffer = Number(player.getBufferDuration?.());
        const ranges = video.buffered;
        for (let i = 0; i < ranges.length; i++) {
          if (video.currentTime >= ranges.start(i) && video.currentTime <= ranges.end(i)) {
            const remaining = ranges.end(i) - video.currentTime;
            buffer = Number.isFinite(buffer) ? Math.min(buffer, remaining) : remaining;
            break;
          }
        }
        if (document.hidden || video.paused || video.seeking || video.readyState < 3 ||
            performance.now() < resumeCorrectionAt.current || lag === null || lag < 3.25 ||
            !Number.isFinite(buffer) || buffer < 1.5) {
          reset();
          return;
        }
        late = lag > 4.25 && buffer >= 2 ? late + 1 : 0;
        if (late >= 2 || speed > 1) {
          rate(lag >= 8 && buffer >= 3 ? 1.08 : lag >= 5 && buffer >= 2 ? 1.05 : 1.03);
        }
      } catch { reset(); }
    };
    const timer = setInterval(check, 1000);
    document.addEventListener("visibilitychange", reset);
    video.addEventListener("waiting", recover);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", reset);
      video.removeEventListener("waiting", recover);
      reset();
    };
  }, [liveMode, preview, isVod, timeshift, mode, paused, stalled, offline, buffering, src]);

  // 신호보다 먼저 입장한 경우 20초를 기다리지 않는다. 정상 재생 중에는 재요청하지 않는다.
  useEffect(() => {
    if (!offline || isVod || timeshift || paused || mode === "unsupported") return;
    let delay = 2000;
    const retry = () => {
      if (!document.hidden) {
        const p = playerRef.current;
        if (p) { try { p.load(src); p.play(); } catch {} }
        else if (videoRef.current && mode === "native") { videoRef.current.src = src; videoRef.current.play().catch(() => {}); }
        // 방송 중에 끊긴 화면은 곧 이어지므로 더 자주 확인한다
        delay = Math.min(delay * 2, dropped ? 6000 : 20000);
      }
      timer = setTimeout(retry, delay);
    };
    let timer = setTimeout(retry, delay);
    return () => clearTimeout(timer);
  }, [offline, isVod, timeshift, paused, src, mode, liveMode, dropped]);

  // ── 외부 제어 ────────────────────────────────────────────
  useImperativeHandle(ref, () => ({
    setMuted: (m) => {
      playerRef.current?.setMuted?.(m);
      if (videoRef.current) videoRef.current.muted = m;
    },
    pause: () => {
      selfPauseRef.current = true;
      playerRef.current?.pause?.(); videoRef.current?.pause();
      setTimeout(() => { selfPauseRef.current = false; }, 500);
    },
    play: () => { playerRef.current?.play?.(); videoRef.current?.play().catch(() => {}); },
    goLive: () => resumeLive(false),
    rewindTen: () => rewindTen.current(),
    liveDelay: () => liveModeRef.current ? serverDelay(playerRef.current) : null,
    togglePip: () => toggleSystemPip(videoRef.current),
    pipSupported: () => systemPipSupported(videoRef.current),
  }), []);

  // 휴대폰 홈·다른 앱으로 나가면 자동으로 작은 창(화면 속 화면)으로 — 지원하는 브라우저만(2026-12-20)
  //  · 아이폰 사파리: autopictureinpicture 속성 · 크롬: 재생 정보의 "작은 창" 동작
  useEffect(() => {
    if (!liveMode) return;
    const v = videoRef.current as any;
    if (v) { try { v.autoPictureInPicture = true; v.setAttribute("autopictureinpicture", ""); } catch {} }
    const ms = typeof navigator !== "undefined" ? (navigator as any).mediaSession : null;
    try { ms?.setActionHandler?.("enterpictureinpicture", () => { void toggleSystemPip(videoRef.current); }); } catch {}
    return () => { try { ms?.setActionHandler?.("enterpictureinpicture", null); } catch {} };
  }, [liveMode]);

  /**
   * 지금 방송 중인 장면으로 다시 연결(2026-12-20). 멈춘 장면에서 이어 틀면 몇 분 전 화면이 나오므로 주소를 다시 불러온다.
   * withSound: [이어보기] 버튼처럼 시청자가 직접 누른 경우 소리도 함께 켠다(누른 순간이라 브라우저가 소리를 허용한다).
   */
  const resumeLive = (withSound: boolean) => {
    const p = playerRef.current, v = videoRef.current;
    setStalled(false);
    setDelayed(false);
    const wantMuted = withSound ? false : mutedRef.current;
    // 누른 그 순간에 영상 요소를 먼저 깨운다(휴대폰 사파리는 누른 순간의 재생만 소리를 허용)
    if (v) { v.muted = wantMuted; v.play().catch(() => {}); }
    if (p) {
      try { p.setMuted?.(wantMuted); p.load?.(srcRef.current); p.play?.(); } catch {}
    } else if (v && modeRef.current === "native") {
      v.src = srcRef.current; v.play().catch(() => {});
    }
    if (withSound) { setAutoMuted(false); onMutedChangeRef.current?.(false); }
  };

  // ── 다른 창·앱에 갔다 돌아왔을 때(2026-12-20) ──────────────
  // 브라우저는 안 보이는 화면의 영상을 멈춘다. 돌아왔을 때 멈춰 있으면 [지금 방송 이어보기]를 띄우고,
  // 재생 중인 영상을 다시 로드하면 버퍼가 사라진다. 지연이 큰 경우에만 이동 버튼을 제공한다.
  useEffect(() => {
    if (!liveMode) return;
    const v = videoRef.current;
    const onPause = () => {
      if (selfPauseRef.current || pausedRef.current || offline || v?.ended) return;
      // 새로고침 직후 소리를 켜려다 브라우저가 멈춘 것이면, 멈춤 화면 대신 소리를 끄고 계속 재생한다(2026-12-26)
      if (v && !v.muted && !document.hidden && noGestureYet()) { fallBackToMuted(); return; }
      // 화면을 보고 있는데 멈춘 경우(휴대폰 제어 센터 등)도, 숨은 화면에서 멈춘 경우도 이어보기 버튼 대상
      setStalled(true);
    };
    let check: ReturnType<typeof setTimeout> | undefined;
    const onVisible = () => {
      // pageshow와 visibilitychange가 함께 들어오는 경우 한 번만 확인한다.
      clearTimeout(check);
      if (document.hidden || pausedRef.current || offline) return;
      check = setTimeout(() => {
        if (document.hidden || pausedRef.current || !v) return;
        // 숨은 탭에서 새로고침돼 아직 한 번도 재생하지 못한 화면은 이어보기 대신 바로 재생한다(2026-12-26)
        if (v.paused && v.currentTime === 0 && v.readyState >= 2) {
          v.play().catch(e => { if (isAutoplayBlocked(e)) fallBackToMuted(); });
          return;
        }
        if (v.paused) { setStalled(true); return; }
        let latency = 0;
        try { latency = Number(playerRef.current?.getLiveLatency?.() ?? 0); } catch {}
        setDelayed(latency > 15);
      }, 600);
    };
    v?.addEventListener("pause", onPause);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);
    return () => {
      clearTimeout(check);
      v?.removeEventListener("pause", onPause);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
    };
  }, [liveMode, offline, src]);

  // 시청자가 일시정지를 풀면 이어보기 버튼은 필요 없다
  useEffect(() => { if (paused) setStalled(false); }, [paused]);

  // 녹화 중인 HLS는 전체 길이가 무한대일 수 있다. 녹화 목록의 실제 시작·끝으로 탐색한다.
  // 돌려보기를 누른 동안에만 녹화를 내려받는다. 실시간 SDK와 같은 영상 요소를 공유하지 않는다.
  useEffect(() => {
    if (!timeshift) return;
    const video = videoRef.current;
    if (!video) return;
    let disposed = false;
    let destroy: (() => void) | undefined;
    let positioned = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const failed = () => {
      if (disposed) return;
      clearTimeout(timeout);
      setBuffering(false);
      setOffline(true);
    };
    const ended = () => {
      if (!disposed && video.ended) setRecordingEnded(true);
    };
    const playing = () => {
      if (disposed) return;
      clearTimeout(timeout);
      setRecordingEnded(false);
      setOffline(false);
      setBuffering(false);
      onPlayingChange?.(true);
    };
    const update = () => {
      if (disposed || video.readyState < 1) return;
      const range = recordingRange.current;
      const spans = video.seekable;
      const start = Math.max(0, range?.start ?? (spans.length ? spans.start(0) : 0));
      const end = range?.end ?? (spans.length ? spans.end(spans.length - 1) : video.duration);
      if (!Number.isFinite(end) || end <= start) return;
      if (!positioned) {
        positioned = true;
        const target = (lastPosition.current ?? end - 10) - queuedBack.current;
        const initial = Math.max(start, Math.min(end - 0.25, target));
        queuedBack.current = 0;
        lastPosition.current = initial;
        if (Math.abs(video.currentTime - initial) > 1) video.currentTime = initial;
      }
      if (!video.seeking && !video.ended && video.readyState >= 2) lastPosition.current = video.currentTime;
      setTsPos({ start, cur: video.currentTime, end });
    };
    const play = () => {
      if (disposed || pausedRef.current) return;
      video.play().catch(e => { if (!disposed && isAutoplayBlocked(e)) fallBackToMuted(); });
    };
    const open = async () => {
      if (!window.MediaSource && video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = src;
      } else {
        const { default: Hls } = await import("hls.js");
        if (disposed) return;
        if (Hls.isSupported()) {
          const hls = new Hls({
            lowLatencyMode: false, liveSyncDuration: 10, liveMaxLatencyDuration: Infinity,
            maxBufferLength: 18, backBufferLength: 30,
          });
          destroy = () => hls.destroy();
          hls.on(Hls.Events.LEVEL_UPDATED, (_, { details }) => {
            if (disposed) return;
            recordingRange.current = { start: details.fragmentStart, end: details.edge };
            update();
          });
          hls.on(Hls.Events.ERROR, (_, error) => { if (error.fatal) failed(); });
          hls.attachMedia(video);
          hls.loadSource(src);
        } else if (video.canPlayType("application/vnd.apple.mpegurl")) video.src = src;
        else return failed();
      }
      play();
    };
    video.muted = mutedRef.current;
    setMode("native");
    setRecordingEnded(false);
    setBuffering(true);
    setOffline(false);
    setTsDrag(null);
    setTsPos({ start: 0, cur: 0, end: 0 });
    video.addEventListener("loadedmetadata", update);
    video.addEventListener("seeked", update);
    video.addEventListener("playing", playing);
    video.addEventListener("error", failed);
    video.addEventListener("ended", ended);
    timeout = setTimeout(failed, 15000);
    const timer = setInterval(update, 1000);
    void open().catch(failed);
    return () => {
      disposed = true;
      clearTimeout(timeout);
      clearInterval(timer);
      video.removeEventListener("loadedmetadata", update);
      video.removeEventListener("seeked", update);
      video.removeEventListener("playing", playing);
      video.removeEventListener("error", failed);
      video.removeEventListener("ended", ended);
      recordingRange.current = null;
      destroy?.();
      video.removeAttribute("src");
      video.load();
    };
  }, [src, timeshift, recordingRetry]);

  const seekTimeshift = (seconds: number) => {
    const video = videoRef.current;
    if (!video || tsPos.end <= tsPos.start) return;
    const cur = Math.max(tsPos.start, Math.min(seconds, tsPos.end - 0.25));
    lastPosition.current = cur;
    video.currentTime = cur;
    setRecordingEnded(false);
    if (video.paused && !pausedRef.current) video.play().catch(e => { if (isAutoplayBlocked(e)) fallBackToMuted(); });
    setTsPos(previous => ({ ...previous, cur }));
  };

  // 반복 탭은 완료되지 않은 이전 탐색의 목적지부터 누적한다. 녹화 목록을 기다리는 중인 입력도 보존한다.
  rewindTen.current = () => {
    const video = videoRef.current;
    if (!timeshift || !video) return;
    if (tsPos.end <= tsPos.start || video.readyState < 1) {
      queuedBack.current += 10;
      return;
    }
    const at = video.seeking && lastPosition.current !== null ? lastPosition.current : video.currentTime;
    seekTimeshift(at - 10);
  };

  useEffect(() => {
    playerRef.current?.setMuted?.(muted);
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  // 네이티브 재생 시 시간 콜백
  useEffect(() => {
    if (mode !== "native" || !onTimeUpdate) return;
    const v = videoRef.current;
    if (!v) return;
    const h = () => onTimeUpdate(v.currentTime);
    v.addEventListener("timeupdate", h);
    return () => v.removeEventListener("timeupdate", h);
  }, [mode, onTimeUpdate]);

  return (
    <div className={`absolute inset-0 bg-black ${className}`}>
      <video
        ref={videoRef}
        className="w-full h-full object-contain"
        onCanPlay={() => onControlReady?.(true)}
        onPlaying={() => { onControlReady?.(true); if (!preview) setMediaSession(titleRef.current, artwork); }}
        playsInline
        autoPlay
        muted={muted}
        title={title}
        controls={isVod}
      />
      {(buffering && !offline) && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          {bufferingIndicator ?? (<div className="rounded-2xl bg-white/95 px-5 py-4"><KliveboxLoader size={48} /></div>)}
        </div>
      )}
      {liveMode && delayed && !compact && !stalled && !offline && !paused && (
        <button type="button" data-testid="ivs-catch-up"
          className="absolute top-1/3 left-1/2 -translate-x-1/2 z-20 rounded-full bg-black/70 px-4 py-2 text-xs font-bold text-white whitespace-nowrap"
          onClick={e => { e.stopPropagation(); resumeLive(false); }}>
          실시간으로 이동
        </button>
      )}
      {/* 다른 창에 갔다 와서 멈춘 방송 → 지금 방송으로 이어보기(소리 함께) */}
      {liveMode && stalled && !offline && !paused && mode !== "unsupported" && (
        <button
          type="button"
          data-testid="ivs-resume-live"
          onClick={(e) => { e.stopPropagation(); resumeLive(true); }}
          className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/45 text-white"
          aria-label="지금 방송 이어보기"
        >
          <span className={`flex items-center justify-center rounded-full bg-white/95 text-[#dd2448] shadow-2xl ${compact ? "h-11 w-11" : "h-20 w-20"}`}>
            <Play size={compact ? 20 : 38} fill="currentColor" className="ml-0.5" />
          </span>
          {!compact && <span className="rounded-full bg-black/60 px-4 py-1.5 text-sm font-bold">지금 방송 이어보기</span>}
        </button>
      )}
      {/* 브라우저가 소리를 막아 음소거로 재생 중 → 한 번 눌러 소리 켜기 */}
      {watchMode && !compact && autoMuted && muted && !stalled && !offline && !paused && mode !== "unsupported" && (
        <button
          type="button"
          data-testid="ivs-unmute"
          onClick={() => {
            setAutoMuted(false);
            try { playerRef.current?.setMuted?.(false); } catch {}
            if (videoRef.current) { videoRef.current.muted = false; videoRef.current.play().catch(() => {}); }
            onMutedChangeRef.current?.(false);
          }}
          className="absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 inline-flex items-center gap-2 rounded-full bg-white/95 px-4 py-2.5 text-[13px] font-bold text-gray-900 shadow-xl"
        >
          <VolumeX size={17} className="text-[#dd2448]" />
          소리 켜기
          <Volume2 size={17} className="text-gray-400" />
        </button>
      )}
      {timeshift && recordingEnded && !offline && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <p className="rounded-xl bg-black/75 p-3 text-sm text-white">녹화 끝입니다. 구간을 옮기거나 실시간 보기를 누르세요.</p>
        </div>
      )}
      {/* 방송 중 돌려보기 막대 */}
      {timeshift && (
        <div data-testid="ivs-timeshift-bar"
          className="absolute inset-x-0 bottom-0 z-20 select-none bg-gradient-to-t from-black/95 to-black/40 px-3 pb-2 text-white"
          onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
          <div className="flex items-center gap-2">
            <button type="button" data-testid="ivs-back-ten" aria-label="10초 뒤로" title="10초 뒤로"
              className="h-10 min-w-11 shrink-0 rounded-full bg-white/15 text-xs font-bold hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white"
              disabled={offline}
              onClick={() => rewindTen.current()}>10초</button>
            <input
              type="range"
              min={Math.ceil(tsPos.start)}
              max={Math.max(Math.ceil(tsPos.start) + 1, Math.floor(tsPos.end))}
              disabled={offline || tsPos.end <= tsPos.start}
              step={1}
              value={Math.floor(tsDrag ?? tsPos.cur)}
              onChange={e => {
                if (scrubPointer.current === null) seekTimeshift(e.currentTarget.valueAsNumber);
                else setTsDrag(e.currentTarget.valueAsNumber);
              }}
              onPointerDown={e => {
                if (!e.isPrimary) return;
                scrubPointer.current = e.pointerId;
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerUp={e => {
                if (scrubPointer.current !== e.pointerId) return;
                scrubPointer.current = null;
                seekTimeshift(e.currentTarget.valueAsNumber);
                setTsDrag(null);
              }}
              onLostPointerCapture={() => { scrubPointer.current = null; setTsDrag(null); }}
              onPointerCancel={() => { scrubPointer.current = null; setTsDrag(null); }}
              onBlur={() => { scrubPointer.current = null; setTsDrag(null); }}
              className="block h-10 min-w-0 flex-1 touch-none cursor-pointer accent-[#dd2448]"
              aria-label="돌려보기 위치"
            />
          </div>
          <div className="flex items-center gap-2 text-[11px] tabular-nums">
            <span className="text-white/85">{tsPos.end ? fmtClock(tsDrag ?? tsPos.cur) : "녹화 확인 중"}</span>
            {tsPos.end > 0 && <span className="min-w-0 truncate text-white/75">· 녹화 끝까지 {fmtClock(Math.max(0, tsPos.end - (tsDrag ?? tsPos.cur)))}</span>}
            <button
              type="button"
              data-testid="ivs-go-live"
              onClick={() => onGoLiveRef.current?.()}
              className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#dd2448] px-3 py-1.5 text-[12px] font-bold"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-white" />실시간 보기
            </button>
          </div>
        </div>
      )}
      {mode === "unsupported" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black text-white/70 text-xs px-6 text-center">
          <Radio size={36} className="text-gray-600" />
          이 브라우저에서는 재생할 수 없습니다. 최신 Chrome·Safari 를 이용해 주세요.
        </div>
      )}
      {offline && mode !== "unsupported" && (
        <div role="status" data-testid="player-offline" data-dropped={dropped || undefined} className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-b from-gray-900 to-black text-center px-6 break-keep">
          <Radio size={40} className="text-gray-600" />
          <p className="text-white font-bold text-sm">{isVod || timeshift ? "다시보기를 불러오지 못했습니다" : dropped ? "방송 연결이 잠시 끊겼어요" : "방송 준비 중입니다"}</p>
          {timeshift && <button type="button" onClick={() => setRecordingRetry(n => n + 1)}
            className="rounded-full bg-white/15 px-4 py-2 font-bold text-white">녹화 다시 불러오기</button>}
          <p className="max-w-[210px] text-white/70 text-xs leading-relaxed sm:max-w-none">{isVod ? "녹화 파일이 아직 처리 중이거나 삭제되었습니다" : timeshift ? "녹화가 아직 준비 중이에요. [실시간 보기]로 돌아갈 수 있어요" : dropped ? "다시 연결하고 있어요. 기다리면 자동으로 이어져요" : "셀러가 송출을 시작하면 자동으로 연결됩니다"}</p>
        </div>
      )}
    </div>
  );
});

export default IvsPlayer;
