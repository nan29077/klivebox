import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  classifyPage,
  classifySource,
  cleanPath,
  cleanReferrerUrl,
  cleanTag,
  externalHostOf,
  isBot,
  isExcludedPath,
  parseDevice,
} from "@/lib/analytics/classify";

export const dynamic = "force-dynamic";

// 방문 통계 수집 (공개). 공개 페이지가 열릴 때마다 AnalyticsBeacon 이 1번 보낸다.
//  - 방문자: 익명 쿠키 klb_vid (2년). 이름·전화번호·IP 는 저장하지 않는다.
//  - 방문(세션): 쿠키 klb_sid. 마지막 페이지 후 30분 안에 이어지면 같은 방문.
//    외부 사이트에서 새로 넘어오면 30분 안이라도 새 방문으로 끊는다.
//  - 검색 로봇, 관리 화면, 로그인한 운영자(최고관리자·셀러·브랜드 등)는 기록하지 않는다.
//  - 실패해도 화면에는 영향이 없도록 항상 204 로 응답한다. (테이블이 아직 없을 때 포함)

const VISITOR_COOKIE = "klb_vid";
const SESSION_COOKIE = "klb_sid";
const SESSION_IDLE_MS = 30 * 60 * 1000;
const VISITOR_MAX_AGE = 60 * 60 * 24 * 365 * 2;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 도배 방지 (메모리 카운트, 재시작 시 초기화). 1분 기준
//  - 방문자 쿠키가 있으면 "접속 주소 + 방문자" 마다 120건
//  - 쿠키가 없는 첫 요청은 접속 주소마다 300건
//  (프록시 설정에 따라 모든 방문자가 같은 주소로 보이더라도 실제 방문 기록이 막히지 않도록 방문자별로 나눈다)
const IP_WINDOW_MS = 60 * 1000;
const PER_VISITOR_MAX = 120;
const PER_IP_NO_COOKIE_MAX = 300;
const ipHits = new Map<string, { start: number; count: number }>();

// 서버 앞단(프록시)이 직접 붙인 주소를 쓴다: x-real-ip, 없으면 x-forwarded-for 의 맨 오른쪽 값.
// (맨 왼쪽 값은 방문자가 마음대로 꾸며 보낼 수 있어 도배 제한을 피해 갈 수 있음)
function clientIp(request: Request): string {
  const real = (request.headers.get("x-real-ip") || "").trim();
  if (real) return real;
  const xff = (request.headers.get("x-forwarded-for") || "").split(",").map((x) => x.trim()).filter(Boolean);
  return xff[xff.length - 1] || "unknown";
}

let lastSweepAt = 0;
function ipLimited(ip: string, now: number, max: number): boolean {
  // 1분에 한 번 오래된 기록 정리, 그래도 너무 많으면 통째로 비움 (메모리 상한)
  if (now - lastSweepAt > IP_WINDOW_MS) {
    lastSweepAt = now;
    for (const [k, v] of Array.from(ipHits.entries())) if (now - v.start > IP_WINDOW_MS) ipHits.delete(k);
  }
  if (ipHits.size > 50000) ipHits.clear();
  const cur = ipHits.get(ip);
  if (!cur || now - cur.start > IP_WINDOW_MS) {
    ipHits.set(ip, { start: now, count: 1 });
    return false;
  }
  cur.count += 1;
  return cur.count > max;
}

function readCookie(request: Request, name: string): string | null {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

function noContent() {
  return new NextResponse(null, { status: 204 });
}

export async function POST(request: Request) {
  try {
    const ua = request.headers.get("user-agent") || "";
    if (isBot(ua)) return noContent();

    const now = new Date();
    const vidCookie = readCookie(request, VISITOR_COOKIE);
    const limitKey = vidCookie ? `${clientIp(request)}|${vidCookie.slice(0, 36)}` : clientIp(request);
    if (ipLimited(limitKey, now.getTime(), vidCookie ? PER_VISITOR_MAX : PER_IP_NO_COOKIE_MAX)) return noContent();

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || typeof body.path !== "string") return noContent();

    const rawPath: string = body.path.slice(0, 1000);
    if (isExcludedPath(rawPath)) return noContent();

    // 로그인한 운영자(구매회원이 아닌 계정)는 빼고, 구매회원이면 회원 id 를 함께 남긴다
    let userId: string | null = null;
    try {
      const session = await auth();
      const role = (session?.user as any)?.role as string | undefined;
      if (role && role !== "BUYER") return noContent();
      if (role === "BUYER") userId = (session?.user as any)?.id ?? null;
    } catch {
      // 세션 확인 실패 시 비회원으로 기록
    }

    const query = new URLSearchParams(typeof body.search === "string" ? body.search.slice(0, 1000) : "");
    const path = cleanPath(rawPath);
    const { pageType, shopSlug } = classifyPage(path, query);
    const referrer = typeof body.referrer === "string" ? body.referrer.slice(0, 1000) : "";
    const utmSource = cleanTag(query.get("utm_source"));
    const utmMedium = cleanTag(query.get("utm_medium"));
    const utmCampaign = cleanTag(query.get("utm_campaign"));
    const fromTag = cleanTag(query.get("from"), 40);

    let visitorId = vidCookie;
    const isNewVisitor = !visitorId || !UUID_RE.test(visitorId);
    if (isNewVisitor) visitorId = randomUUID();

    // 이어지는 방문인지 확인
    let sessionId: string | null = null;
    const cookieSid = readCookie(request, SESSION_COOKIE);
    const extHost = externalHostOf(referrer);
    // from 태그는 utmSource 칸에 함께 저장 (from 이 있으면 우선)
    const tagSource = fromTag || utmSource;
    if (!isNewVisitor && cookieSid && UUID_RE.test(cookieSid)) {
      const rows = await prisma.$queryRaw<{ id: string; lastSeenAt: Date; referrerHost: string | null; utmSource: string | null }[]>`
        SELECT id, lastSeenAt, referrerHost, utmSource FROM analytics_sessions
        WHERE id = ${cookieSid} AND visitorId = ${visitorId} LIMIT 1`;
      const s = rows[0];
      const fresh = s && now.getTime() - new Date(s.lastSeenAt).getTime() < SESSION_IDLE_MS;
      // 다른 외부 사이트 / 다른 캠페인 링크로 새로 들어왔으면 새 방문
      const newEntry =
        (extHost && extHost !== s?.referrerHost) ||
        (tagSource && tagSource !== s?.utmSource);
      if (s && fresh && !newEntry) sessionId = s.id;
    }

    if (sessionId) {
      await prisma.$executeRaw`
        UPDATE analytics_sessions SET lastSeenAt = ${now}, pageViews = pageViews + 1 WHERE id = ${sessionId}`;
    } else {
      sessionId = randomUUID();
      const { device, inApp } = parseDevice(ua);
      const { source, referrerHost } = classifySource({ referrer, utmSource, from: fromTag, inApp });
      const referrerUrl = referrerHost ? cleanReferrerUrl(referrer) : null;
      await prisma.$executeRaw`
        INSERT INTO analytics_sessions
          (id, visitorId, userId, isNew, startedAt, lastSeenAt, pageViews, source, referrerHost, referrerUrl,
           utmSource, utmMedium, utmCampaign, landingPath, landingType, shopSlug, device, inApp)
        VALUES
          (${sessionId}, ${visitorId}, ${userId}, ${isNewVisitor}, ${now}, ${now}, 1, ${source}, ${referrerHost}, ${referrerUrl},
           ${tagSource}, ${utmMedium}, ${utmCampaign}, ${path}, ${pageType}, ${shopSlug}, ${device}, ${inApp})`;
    }

    await prisma.$executeRaw`
      INSERT INTO analytics_page_views (sessionId, visitorId, path, pageType, shopSlug, createdAt)
      VALUES (${sessionId}, ${visitorId}, ${path}, ${pageType}, ${shopSlug}, ${now})`;

    const res = noContent();
    const secure = process.env.NODE_ENV === "production";
    res.cookies.set({ name: VISITOR_COOKIE, value: visitorId!, maxAge: VISITOR_MAX_AGE, path: "/", sameSite: "lax", httpOnly: true, secure });
    res.cookies.set({ name: SESSION_COOKIE, value: sessionId, maxAge: SESSION_IDLE_MS / 1000, path: "/", sameSite: "lax", httpOnly: true, secure });
    return res;
  } catch (e) {
    // 테이블 미생성(SQL 파일 실행 전) 등 — 사이트 동작에는 영향 없음
    if (process.env.NODE_ENV === "development") console.warn("[track] skipped:", (e as Error)?.message);
    return noContent();
  }
}
