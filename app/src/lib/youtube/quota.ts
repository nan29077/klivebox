import "server-only";
// YouTube Data API 쿼터 — 서비스(플랫폼) 프로젝트 하나로 모든 셀러의 채팅 연동을 처리하므로
// 사용량을 날짜별로 기록하고, 남은 양에 따라 채팅 폴링 간격을 늘려 하루 한도를 넘지 않게 한다.
// 쿼터는 태평양 시간 자정에 초기화된다. 기록 실패(테이블 없음 등)는 무시한다(본 기능에 영향 없음).
import { prisma } from "@/lib/prisma";

/** 호출 종류별 쿼터 비용(YouTube 공식 표 기준) */
export const YT_COST = {
  videosList: 1,
  channelsList: 1,
  broadcastsList: 1,
  chatList: 5,
  chatInsert: 50,
  search: 100,
  broadcastInsert: 50,
  streamInsert: 50,
  broadcastBind: 50,
  broadcastTransition: 50,
} as const;

export const ytDailyLimit = () => Math.max(1000, Number(process.env.YOUTUBE_DAILY_QUOTA) || 10000);
/** 채팅 폴링 기본 최소 간격(ms) */
const baseInterval = () => Math.max(3000, Number(process.env.YOUTUBE_CHAT_MIN_INTERVAL_MS) || 6000);

export function pacificDate(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

type Cache = { date: string; units: number; syncedAt: number };
const g = globalThis as unknown as { __ytQuota?: Cache };
function cache(): Cache {
  const today = pacificDate();
  if (!g.__ytQuota || g.__ytQuota.date !== today) g.__ytQuota = { date: today, units: 0, syncedAt: 0 };
  return g.__ytQuota;
}

/** 사용량 기록(실패해도 무시) */
export async function recordYoutubeQuota(units: number) {
  if (!units) return;
  const c = cache();
  c.units += units;
  const date = c.date;
  try {
    await prisma.youtubeQuotaUsage.upsert({
      where: { date },
      create: { date, units, calls: 1 },
      update: { units: { increment: units }, calls: { increment: 1 } },
    });
  } catch {
    // 동시 생성 충돌이면 한 번 더 증가만 시도
    await prisma.youtubeQuotaUsage.update({ where: { date }, data: { units: { increment: units }, calls: { increment: 1 } } }).catch(() => {});
  }
}

/** 오늘 사용량(여러 서버가 함께 쓰므로 20초마다 DB 값으로 맞춘다) */
export async function youtubeQuotaUsedToday(): Promise<number> {
  const c = cache();
  if (Date.now() - c.syncedAt > 20_000) {
    c.syncedAt = Date.now();
    try {
      const row = await prisma.youtubeQuotaUsage.findUnique({ where: { date: c.date }, select: { units: true } });
      if (row) c.units = Math.max(c.units, row.units);
    } catch {
      /* 테이블이 없으면 이 서버 기록만 사용 */
    }
  }
  return c.units;
}

/**
 * 채팅 폴링 간격(ms) — YouTube 가 알려 준 간격과 남은 쿼터 중 더 보수적인 값.
 * 사용률 50% 미만: 기본 · 75% 미만: 2배 · 90% 미만: 4배 · 97% 미만: 10배 · 그 이상: 폴링 중단(null)
 */
export async function chatPollIntervalMs(suggested?: number | null): Promise<number | null> {
  const ratio = (await youtubeQuotaUsedToday()) / ytDailyLimit();
  if (ratio >= 0.97) return null;
  const mul = ratio < 0.5 ? 1 : ratio < 0.75 ? 2 : ratio < 0.9 ? 4 : 10;
  return Math.max(suggested ?? 0, baseInterval() * mul);
}

export async function quotaSnapshot() {
  const limit = ytDailyLimit();
  const used = await youtubeQuotaUsedToday();
  let days: { date: string; units: number; calls: number }[] = [];
  try {
    days = await prisma.youtubeQuotaUsage.findMany({ orderBy: { date: "desc" }, take: 14, select: { date: true, units: true, calls: true } });
  } catch {
    days = [];
  }
  const interval = await chatPollIntervalMs(null);
  return {
    date: pacificDate(),
    limit,
    used,
    ratio: Math.round((used / limit) * 1000) / 10,
    chatIntervalSec: interval == null ? null : Math.round(interval / 100) / 10,
    platformKey: !!process.env.YOUTUBE_API_KEY,
    days,
  };
}

/** 서비스 공용 키(셀러가 키를 입력하지 않는다) */
export const youtubeApiKey = () => process.env.YOUTUBE_API_KEY?.trim() || "";

/** 오늘 사용률(0~1) */
export async function youtubeQuotaRatio() {
  return (await youtubeQuotaUsedToday()) / ytDailyLimit();
}
