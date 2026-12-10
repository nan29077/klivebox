// K 라이브 박스 메인 "배너 아래 통계" 자동 집계 — 서버 전용 (2026-12-04)
// - 최고관리자가 "자동"으로 고른 항목만 센다. 자동 항목이 하나도 없으면 DB 를 전혀 조회하지 않는다.
// - 한 번 센 숫자는 1시간 동안 서버 메모리에 저장해 두고 다시 쓴다.
// - 테스트 계정(test_accounts)은 모든 숫자에서 뺀다.
// - 계산이 실패하면 null → 화면은 관리자가 적어 둔 예비 숫자를 보여 준다(메인이 깨지지 않음).
// - 운영 DB 와 끊긴 로컬 미리보기(KLIVEBOX_LOCAL_PREVIEW)에서는 DB 를 읽지 않는다.
import "server-only";
import { prisma } from "@/lib/prisma";
import { influencerOnlyUserIds } from "@/lib/mall/accounts";
import { publicProductScope } from "@/lib/partnerProducts";
import { isLocalPreview } from "./settings";
import { isReadonlyPreview } from "./readonly";
import type { SiteConfig } from "./config";
import {
  LANDING_AUTO_KEYS,
  metricAutoKeys,
  resolveMetricValue,
  type LandingAutoKey,
  type LandingAutoValues,
} from "./metricAuto";

const TTL_MS = 60 * 60 * 1000; // 1시간
const db = prisma as any;

type Entry = { value: number | null; at: number };
const g = globalThis as any;
const cache: Map<LandingAutoKey, Entry> = (g.__sdLandingAutoCache ??= new Map());
const inflight: Map<LandingAutoKey, Promise<number | null>> = (g.__sdLandingAutoInflight ??= new Map());

const dbReachable = () => !isLocalPreview() || isReadonlyPreview();

async function testUserIds(): Promise<string[]> {
  try {
    const rows = await db.testAccount.findMany({ select: { userId: true } });
    return rows.map((r: { userId: string }) => r.userId);
  } catch {
    return [];
  }
}

/** 브랜드 상품 목록(/products)과 같은 기준: 판매 중 + 노출 승인 + 셀러 자체 상품 아님 + 파트너 전용 아님 */
const publicProducts = () => publicProductScope({ isActive: true, isApproved: true, sellerId: null } as Record<string, any>);

async function countBrandsLinked(): Promise<number> {
  const tests = await testUserIds();
  const rows = await prisma.product.findMany({
    where: { ...publicProducts(), brandId: { not: null } },
    select: { brandId: true, brand: { select: { userId: true } } },
    distinct: ["brandId"],
  });
  return rows.filter((r: any) => !(r.brand?.userId && tests.includes(r.brand.userId))).length;
}

async function countBrandsRegistered(): Promise<number> {
  const tests = await testUserIds();
  return prisma.brandProfile.count({ where: { isApproved: true, ...(tests.length ? { userId: { notIn: tests } } : {}) } });
}

async function countProducts(): Promise<number> {
  return prisma.product.count({ where: publicProducts() });
}

async function countSellers(): Promise<number> {
  // 공개 셀러 목록(/sellers)과 같은 기준: 승인된 셀러 − 숨김(셀러 승인 전 인플루언서) − 테스트 계정 − 비활성 계정
  const [tests, hidden] = await Promise.all([testUserIds(), influencerOnlyUserIds()]);
  const exclude = Array.from(new Set([...tests, ...hidden]));
  return prisma.sellerProfile.count({
    where: { isApproved: true, user: { isActive: true }, ...(exclude.length ? { userId: { notIn: exclude } } : {}) },
  });
}

const COMPUTE: Record<LandingAutoKey, () => Promise<number>> = {
  BRANDS: countBrandsLinked,
  BRANDS_REGISTERED: countBrandsRegistered,
  PRODUCTS: countProducts,
  SELLERS: countSellers,
};

async function computeOne(key: LandingAutoKey): Promise<number | null> {
  if (!dbReachable()) return null;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const running = inflight.get(key);
  if (running) return running;
  const p = (async () => {
    try {
      const v = await COMPUTE[key]();
      cache.set(key, { value: v, at: Date.now() });
      return v;
    } catch (e) {
      console.error(`[landingAuto] ${key} 집계 오류:`, (e as Error)?.message ?? String(e));
      cache.set(key, { value: null, at: Date.now() - TTL_MS + 5 * 60 * 1000 }); // 실패는 5분만 기억
      return null;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

export async function getLandingAutoValues(keys: LandingAutoKey[]): Promise<LandingAutoValues> {
  const out: LandingAutoValues = {};
  if (!keys.length) return out;
  const vals = await Promise.all(keys.map((k) => computeOne(k)));
  keys.forEach((k, i) => (out[k] = vals[i]));
  return out;
}

/** 관리자 화면 미리보기: 모든 자동 항목의 현재 값과 기준 시각 */
export async function getLandingAutoPreview(): Promise<{ values: LandingAutoValues; computedAt: Record<string, string | null> }> {
  const keys = [...LANDING_AUTO_KEYS];
  const values = await getLandingAutoValues(keys);
  const computedAt: Record<string, string | null> = {};
  for (const k of keys) {
    const e = cache.get(k);
    computedAt[k] = e && typeof e.value === "number" ? new Date(e.at).toISOString() : null;
  }
  return { values, computedAt };
}

/** 메인 화면용: landing.metrics 중 자동 항목만 실제 숫자로 바꾼 설정 (자동이 없으면 그대로 반환, DB 조회 없음) */
export async function withResolvedLandingMetrics(config: SiteConfig): Promise<SiteConfig> {
  const metrics = config.landing.metrics;
  const keys = metricAutoKeys(metrics);
  if (!keys.length) return config;
  const values = await getLandingAutoValues(keys).catch(() => ({}));
  return {
    ...config,
    landing: { ...config.landing, metrics: metrics.map((m) => ({ ...m, value: resolveMetricValue(m, values) })) },
  };
}
