import { prisma } from "@/lib/prisma";

// 라이브 실시간 시청자 수 집계 (서버 메모리)
//
// 시청 화면이 20초마다 보내는 신호(heartbeat)를 브라우저별로 기억하고,
// 최근 VIEWER_WINDOW_MS 안에 신호가 온 브라우저 수를 "지금 보는 사람"으로 센다.
// 집계값은 LiveStream.viewerCount / peakViewerCount 에도 반영해 셀러샵·셀러 목록·챗봇 등
// DB 를 읽는 다른 화면에서도 같은 숫자가 보이게 한다.
//
// - 앱은 pm2 단일 프로세스로 돌기 때문에 메모리 집계로 충분하다. 재시작 직후에는 0 에서 시작해 20초 안에 회복된다.
// - 백그라운드 탭은 브라우저가 타이머를 1분에 한 번으로 늦추므로 창(window)을 70초로 잡는다.

const VIEWER_WINDOW_MS = 70_000;
const SWEEP_INTERVAL_MS = 30_000;
const MIN_DB_WRITE_GAP_MS = 5_000;

type LiveViewerState = {
  viewers: Map<string, number>; // viewerKey → 마지막 신호 시각
  writtenCount: number | null; // DB 에 마지막으로 쓴 시청자 수
  writtenAt: number;
};

// 개발 서버 핫리로드에도 집계가 날아가지 않도록 globalThis 에 보관
const g = globalThis as unknown as { __liveViewers?: Map<string, LiveViewerState>; __liveViewersSweep?: ReturnType<typeof setInterval> };
const store: Map<string, LiveViewerState> = g.__liveViewers ?? (g.__liveViewers = new Map());

function stateOf(liveId: string): LiveViewerState {
  let s = store.get(liveId);
  if (!s) {
    s = { viewers: new Map(), writtenCount: null, writtenAt: 0 };
    store.set(liveId, s);
  }
  return s;
}

function prune(s: LiveViewerState, now = Date.now()) {
  for (const [key, at] of Array.from(s.viewers)) if (now - at > VIEWER_WINDOW_MS) s.viewers.delete(key);
}

export function countLiveViewers(liveId: string): number {
  const s = store.get(liveId);
  if (!s) return 0;
  prune(s);
  return s.viewers.size;
}

// DB 반영: 시청자 수가 바뀌었을 때만, 너무 잦지 않게. 최고 시청자는 더 커질 때만 올린다.
async function persist(liveId: string, s: LiveViewerState, force = false) {
  const count = s.viewers.size;
  const now = Date.now();
  if (!force && s.writtenCount === count) return;
  if (!force && now - s.writtenAt < MIN_DB_WRITE_GAP_MS) return;
  s.writtenCount = count;
  s.writtenAt = now;
  await prisma.liveStream.updateMany({ where: { id: liveId, status: "LIVE" }, data: { viewerCount: count } });
  await prisma.liveStream.updateMany({ where: { id: liveId, peakViewerCount: { lt: count } }, data: { peakViewerCount: count } });
}

export async function touchLiveViewer(liveId: string, viewerKey: string): Promise<number> {
  const s = stateOf(liveId);
  prune(s);
  s.viewers.set(viewerKey, Date.now());
  await persist(liveId, s).catch((e) => console.error("[liveViewers] persist", e));
  return s.viewers.size;
}

export async function leaveLiveViewer(liveId: string, viewerKey: string): Promise<number> {
  const s = store.get(liveId);
  if (!s) return 0;
  s.viewers.delete(viewerKey);
  prune(s);
  await persist(liveId, s).catch((e) => console.error("[liveViewers] persist", e));
  return s.viewers.size;
}

// 방송 종료 시 집계 비우기
export function clearLiveViewers(liveId: string) {
  store.delete(liveId);
}

// 모두 나가서 신호가 끊긴 방송도 DB 숫자가 내려가도록 주기적으로 정리
if (!g.__liveViewersSweep) {
  g.__liveViewersSweep = setInterval(() => {
    const now = Date.now();
    for (const [liveId, s] of Array.from(store)) {
      prune(s, now);
      persist(liveId, s, false).catch(() => {});
      if (s.viewers.size === 0 && s.writtenCount === 0) store.delete(liveId);
    }
  }, SWEEP_INTERVAL_MS);
  // 프로세스 종료를 막지 않도록
  (g.__liveViewersSweep as { unref?: () => void }).unref?.();
}
