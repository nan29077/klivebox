// 방문 통계 — 일별 집계 + 조회 (서버 전용)
//
// 원본(analytics_sessions / analytics_page_views)을 한국 날짜 기준 하루 단위로 묶어 analytics_daily 에 저장한다.
//  - 따로 예약 작업을 돌리지 않는다. 관리자가 통계 화면을 열 때 필요한 날짜만 채운다.
//    · 오늘·어제: 열 때마다 다시 계산 (아직 방문이 들어오는 중)
//    · 그 전 날짜: 집계가 없을 때만 1번 계산
//  - 원본은 90일이 지나면 지운다. 지우기 전에 그 날짜 집계가 있는지 먼저 확인한다.
import { prisma } from "@/lib/prisma";
import { addDays, isDayString, kstDay, kstDayRange } from "./classify";

export const RAW_RETENTION_DAYS = 90;

type Row = Record<string, unknown>;
const n = (v: unknown) => (v == null ? 0 : Number(v));

/**
 * 하루치 집계를 다시 만든다 (그 날짜 행을 지우고 새로 채움)
 *
 * 원본 조회는 트랜잭션 밖에서 일반 읽기로 한다. INSERT ... SELECT 를 트랜잭션 안에서 돌리면
 * MySQL 이 원본 행을 잠가, 그동안 방문 기록(/api/track)이 기다리다 사이트 전체 DB 연결이 막힐 수 있다.
 * 트랜잭션에는 analytics_daily 의 그 날짜 행 지우기 + 계산된 값 넣기만 들어간다.
 */
export async function rollupDay(day: string): Promise<void> {
  if (!isDayString(day)) throw new Error(`bad day: ${day}`);
  const { start, end } = kstDayRange(day);
  const S = `FROM analytics_sessions WHERE startedAt >= ? AND startedAt < ?`;
  const P = `FROM analytics_page_views WHERE createdAt >= ? AND createdAt < ?`;
  const out: { dim: string; key: string; v: number; s: number; p: number; e: number; b: number }[] = [];

  const sessDim = async (dim: string, keyExpr: string, where = "", limit = "") => {
    const rows = await prisma.$queryRawUnsafe<Row[]>(
      `SELECT k, COUNT(DISTINCT visitorId) v, COUNT(*) s, SUM(pageViews) p, SUM(pageViews <= 1) b
       FROM (SELECT ${keyExpr} AS k, visitorId, pageViews ${S} ${where}) t GROUP BY k ${limit}`,
      start, end,
    );
    for (const r of rows) out.push({ dim, key: String(r.k ?? ""), v: n(r.v), s: n(r.s), p: n(r.p), e: 0, b: n(r.b) });
  };

  // 전체: 방문자, 방문, 페이지뷰, 신규 방문자(extra), 이탈 방문
  const pvRows = await prisma.$queryRawUnsafe<Row[]>(`SELECT COUNT(*) c ${P}`, start, end);
  const tot = await prisma.$queryRawUnsafe<Row[]>(
    `SELECT COUNT(DISTINCT visitorId) v, COUNT(*) s, COUNT(DISTINCT CASE WHEN isNew = 1 THEN visitorId END) e,
       COALESCE(SUM(pageViews <= 1), 0) b ${S}`,
    start, end,
  );
  out.push({ dim: "total", key: "-", v: n(tot[0]?.v), s: n(tot[0]?.s), p: n(pvRows[0]?.c), e: n(tot[0]?.e), b: n(tot[0]?.b) });

  await sessDim("source", "source");
  await sessDim("landing", "landingType");
  await sessDim("cross", "CONCAT(source, '|', landingType)");
  await sessDim("shopsrc", "CONCAT(shopSlug, '|', source)", "AND shopSlug IS NOT NULL");
  await sessDim("device", "device");
  await sessDim("inapp", "COALESCE(inApp, 'NONE')");
  await sessDim("hour", "LPAD(HOUR(DATE_ADD(startedAt, INTERVAL 9 HOUR)), 2, '0')");
  await sessDim("refhost", "LEFT(referrerHost, 255)", "AND source = 'OTHER_SITE' AND referrerHost IS NOT NULL", "ORDER BY COUNT(*) DESC LIMIT 200");
  await sessDim(
    "utm",
    "LEFT(CONCAT(utmSource, '|', COALESCE(utmMedium, ''), '|', COALESCE(utmCampaign, '')), 255)",
    "AND utmSource IS NOT NULL",
    "ORDER BY COUNT(*) DESC LIMIT 200",
  );
  await sessDim("entry", "LEFT(landingPath, 255)", "", "ORDER BY COUNT(*) DESC LIMIT 300");

  // 셀러샵: 그 샵 페이지를 본 방문자·방문·페이지뷰
  const shops = await prisma.$queryRawUnsafe<Row[]>(
    `SELECT shopSlug k, COUNT(DISTINCT visitorId) v, COUNT(DISTINCT sessionId) s, COUNT(*) p
     ${P} AND shopSlug IS NOT NULL GROUP BY shopSlug`,
    start, end,
  );
  for (const r of shops) out.push({ dim: "shop", key: String(r.k), v: n(r.v), s: n(r.s), p: n(r.p), e: 0, b: 0 });
  // 많이 본 페이지
  const pages = await prisma.$queryRawUnsafe<Row[]>(
    `SELECT k, COUNT(DISTINCT visitorId) v, COUNT(DISTINCT sessionId) s, COUNT(*) p
     FROM (SELECT LEFT(path, 255) AS k, visitorId, sessionId ${P}) t GROUP BY k ORDER BY COUNT(*) DESC LIMIT 300`,
    start, end,
  );
  for (const r of pages) out.push({ dim: "page", key: String(r.k), v: n(r.v), s: n(r.s), p: n(r.p), e: 0, b: 0 });

  // 저장: analytics_daily 만 건드리는 짧은 트랜잭션
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`DELETE FROM analytics_daily WHERE day = ?`, day);
    for (let i = 0; i < out.length; i += 200) {
      const chunk = out.slice(i, i + 200);
      const placeholders = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
      const params = chunk.flatMap((r) => [day, r.dim, r.key, r.v, r.s, r.p, r.e, r.b]);
      // 대소문자만 다른 주소 등이 같은 키로 겹치면 더한다
      await tx.$executeRawUnsafe(
        `INSERT INTO analytics_daily (day, dim, dimKey, visitors, sessions, pageViews, extra, bounces) VALUES ${placeholders}
         ON DUPLICATE KEY UPDATE visitors = visitors + VALUES(visitors), sessions = sessions + VALUES(sessions),
           pageViews = pageViews + VALUES(pageViews), extra = extra + VALUES(extra), bounces = bounces + VALUES(bounces)`,
        ...params,
      );
    }
  }, { timeout: 30000, maxWait: 15000 });
}

let lastCleanupAt = 0;
// 통계 화면을 두 사람이 동시에 열어도 집계는 하나씩 돌게 한다 (서버 1개 프로세스 기준)
let lock: Promise<unknown> = Promise.resolve();
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = lock.catch(() => undefined).then(fn);
  lock = run.catch(() => undefined);
  return run;
}

/** 조회 전에 필요한 날짜 집계를 채우고, 가끔 오래된 원본을 정리한다 */
export function ensureRollups(from: string, to: string): Promise<void> {
  return withLock(() => ensureRollupsInner(from, to));
}

async function ensureRollupsInner(from: string, to: string): Promise<void> {
  const today = kstDay();
  const yesterday = addDays(today, -1);
  const minRows = await prisma.$queryRawUnsafe<Row[]>(`SELECT MIN(startedAt) AS m FROM analytics_sessions`);
  const minAt = minRows[0]?.m ? new Date(minRows[0].m as string) : null;
  if (!minAt) return; // 아직 기록이 없음
  const firstDay = kstDay(minAt);

  const startDay = from < firstDay ? firstDay : from;
  const endDay = to > today ? today : to;
  if (startDay <= endDay) {
    const done = await prisma.$queryRawUnsafe<Row[]>(
      `SELECT DATE_FORMAT(day, '%Y-%m-%d') AS d FROM analytics_daily WHERE dim = 'total' AND day BETWEEN ? AND ?`,
      startDay, endDay,
    );
    const doneSet = new Set(done.map((r) => String(r.d)));
    let day = startDay;
    let guard = 0;
    while (day <= endDay && guard < 400) {
      if (day === today || day === yesterday || !doneSet.has(day)) await rollupDay(day);
      day = addDays(day, 1);
      guard++;
    }
  }

  // 원본 정리 (6시간에 1번)
  if (Date.now() - lastCleanupAt > 6 * 60 * 60 * 1000) {
    lastCleanupAt = Date.now();
    await cleanupRaw(firstDay, today).catch((e) => console.error("[analytics] cleanup failed:", e));
  }
}

async function cleanupRaw(firstDay: string, today: string): Promise<void> {
  const cutoffDay = addDays(today, -RAW_RETENTION_DAYS);
  if (firstDay >= cutoffDay) return;
  // 지울 날짜의 집계가 빠져 있으면 먼저 채운다
  const done = await prisma.$queryRawUnsafe<Row[]>(
    `SELECT DATE_FORMAT(day, '%Y-%m-%d') AS d FROM analytics_daily WHERE dim = 'total' AND day >= ? AND day < ?`,
    firstDay, cutoffDay,
  );
  const doneSet = new Set(done.map((r) => String(r.d)));
  for (let d = firstDay, i = 0; d < cutoffDay && i < 400; d = addDays(d, 1), i++) {
    if (!doneSet.has(d)) await rollupDay(d);
  }
  const { start } = kstDayRange(cutoffDay);
  // 한 번에 많이 지우지 않도록 5천 건씩
  for (let i = 0; i < 200; i++) {
    const a = await prisma.$executeRawUnsafe(`DELETE FROM analytics_page_views WHERE createdAt < ? LIMIT 5000`, start);
    if (a < 5000) break;
  }
  for (let i = 0; i < 200; i++) {
    const a = await prisma.$executeRawUnsafe(`DELETE FROM analytics_sessions WHERE startedAt < ? LIMIT 5000`, start);
    if (a < 5000) break;
  }
}

export interface DimRow { key: string; visitors: number; sessions: number; pageViews: number; extra: number; bounces: number }

export interface StatsResult {
  from: string;
  to: string;
  firstDay: string | null; // 기록 시작일
  totals: { visitors: number; uniqueVisitors: number | null; sessions: number; pageViews: number; newVisitors: number; bounces: number };
  series: { day: string; visitors: number; sessions: number; pageViews: number; newVisitors: number }[];
  dims: Record<string, DimRow[]>;
  shopNames: Record<string, string>;
}

/** 기간 통계 조회 (from~to 한국 날짜, 둘 다 포함) */
export async function getStats(from: string, to: string): Promise<StatsResult> {
  await ensureRollups(from, to);

  const rows = await prisma.$queryRawUnsafe<Row[]>(
    `SELECT dim, dimKey, SUM(visitors) v, SUM(sessions) s, SUM(pageViews) p, SUM(extra) e, SUM(bounces) b
     FROM analytics_daily WHERE day BETWEEN ? AND ? AND dim <> 'total' GROUP BY dim, dimKey`,
    from, to,
  );
  const dims: Record<string, DimRow[]> = {};
  for (const r of rows) {
    const d = String(r.dim);
    (dims[d] ||= []).push({ key: String(r.dimKey), visitors: n(r.v), sessions: n(r.s), pageViews: n(r.p), extra: n(r.e), bounces: n(r.b) });
  }
  for (const d of Object.keys(dims)) dims[d].sort((a, b) => b.sessions - a.sessions || b.pageViews - a.pageViews);
  if (dims.page) dims.page.sort((a, b) => b.pageViews - a.pageViews);
  if (dims.shop) dims.shop.sort((a, b) => b.visitors - a.visitors || b.pageViews - a.pageViews);

  const totalRows = await prisma.$queryRawUnsafe<Row[]>(
    `SELECT DATE_FORMAT(day, '%Y-%m-%d') d, visitors v, sessions s, pageViews p, extra e, bounces b
     FROM analytics_daily WHERE dim = 'total' AND day BETWEEN ? AND ? ORDER BY day`,
    from, to,
  );
  const byDay = new Map(totalRows.map((r) => [String(r.d), r]));
  const series: StatsResult["series"] = [];
  const totals = { visitors: 0, uniqueVisitors: null as number | null, sessions: 0, pageViews: 0, newVisitors: 0, bounces: 0 };
  for (let d = from, i = 0; d <= to && i < 800; d = addDays(d, 1), i++) {
    const r = byDay.get(d);
    const item = { day: d, visitors: n(r?.v), sessions: n(r?.s), pageViews: n(r?.p), newVisitors: n(r?.e) };
    series.push(item);
    totals.visitors += item.visitors;
    totals.sessions += item.sessions;
    totals.pageViews += item.pageViews;
    totals.newVisitors += item.newVisitors;
    totals.bounces += n(r?.b);
  }

  // 기간 전체의 "순 방문자"(여러 날 온 사람을 1명으로) — 원본이 남아 있는 기간일 때만
  const today = kstDay();
  if (from >= addDays(today, -RAW_RETENTION_DAYS + 1)) {
    const { start } = kstDayRange(from);
    const { end } = kstDayRange(to);
    const u = await prisma.$queryRawUnsafe<Row[]>(
      `SELECT COUNT(DISTINCT visitorId) c FROM analytics_sessions WHERE startedAt >= ? AND startedAt < ?`,
      start, end,
    );
    totals.uniqueVisitors = n(u[0]?.c);
  }

  // 셀러샵 이름
  const slugs = new Set<string>();
  for (const r of dims.shop ?? []) slugs.add(r.key);
  for (const r of dims.shopsrc ?? []) slugs.add(r.key.split("|")[0]);
  const shopNames: Record<string, string> = {};
  if (slugs.size) {
    const sellers = await prisma.sellerProfile.findMany({
      where: { slug: { in: Array.from(slugs).slice(0, 1000) } },
      select: { slug: true, shopName: true },
    });
    for (const s of sellers) shopNames[s.slug] = s.shopName;
  }

  const minRows = await prisma.$queryRawUnsafe<Row[]>(
    `SELECT DATE_FORMAT(MIN(day), '%Y-%m-%d') m FROM analytics_daily WHERE dim = 'total'`,
  );
  const firstDay = minRows[0]?.m ? String(minRows[0].m) : null;

  return { from, to, firstDay, totals, series, dims, shopNames };
}
