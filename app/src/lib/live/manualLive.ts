// YouTube만 방송(우리 쪽 방송 기록 없이 셀러샵에서만 파는 방송, 2026-12-24 구영 님 결정)
//  - 셀러샵의 "라이브 중 표시"(seller_profiles.isManualLive · manualLiveProductIds)를 그대로 쓴다.
//  - 시작 시각과 "종료 후 24시간" 마감 시각은 settings 표(live.manual.{sellerId})에 적어 둔다.
//  - 방송 전용 상품(products.isLiveOnly)은 켜져 있는 동안, 그리고 끈 뒤 24시간 동안만 살 수 있다.
//    미리 등록한 일반 상품은 예전처럼 목록에 남아 "지난 방송 상품"에 계속 보인다.
//  - 끄는 길(AI 비서 [방송 종료] · 샵 관리 스위치 · 새 방송 시작 · 12시간 자동 종료)은 모두 endManualLiveTx 하나로 모은다.
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { transactionWithRetry } from "@/lib/txRetry";

/** 방송 전용 상품은 방송이 끝난 뒤 24시간까지 판다 */
export const LIVE_ONLY_SALE_AFTER_END_MS = 24 * 60 * 60_000;
/** 종료를 잊은 YouTube만 방송은 12시간 뒤에 끈다(외부 방송 자동 종료와 같은 시간) */
export const MANUAL_LIVE_MAX_MS = 12 * 60 * 60_000;

type Db = Prisma.TransactionClient | typeof prisma;
export type ManualLiveState = {
  /** AI 비서로 시작한 시각(ms). 샵 관리 스위치로 켠 경우는 null */
  startedAt: number | null;
  /** 끝난 방송의 방송 전용 상품 → 판매 마감 시각(ms) */
  past: Record<string, number>;
};

const KEY_PREFIX = "live.manual.";
export const manualLiveKey = (sellerId: string) => KEY_PREFIX + sellerId;

export function parseManualState(raw: string | null | undefined, now = Date.now()): ManualLiveState {
  const empty: ManualLiveState = { startedAt: null, past: {} };
  if (!raw) return empty;
  try {
    const v = JSON.parse(raw);
    const past: Record<string, number> = {};
    for (const [id, until] of Object.entries(v?.past ?? {})) {
      const t = Number(until);
      if (Number.isFinite(t) && t > now) past[id] = t; // 마감이 지난 상품은 읽을 때 버린다
    }
    const startedAt = Number(v?.startedAt);
    return { startedAt: v?.startedAt && Number.isFinite(startedAt) ? startedAt : null, past };
  } catch {
    return empty;
  }
}

export function parseManualIds(raw: string | null | undefined): string[] {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? Array.from(new Set(v.filter((x): x is string => typeof x === "string" && !!x))) : [];
  } catch {
    return [];
  }
}

export async function readManualState(sellerId: string, db: Db = prisma, now = Date.now()): Promise<ManualLiveState> {
  const row = await db.setting.findUnique({ where: { key: manualLiveKey(sellerId) }, select: { value: true } });
  return parseManualState(row?.value, now);
}

export async function writeManualState(tx: Prisma.TransactionClient, sellerId: string, state: ManualLiveState) {
  const key = manualLiveKey(sellerId);
  if (!state.startedAt && Object.keys(state.past).length === 0) {
    await tx.setting.deleteMany({ where: { key } });
    return;
  }
  const value = JSON.stringify(state);
  await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

/** 셀러 행을 잠그고 지금 값을 읽는다. 켜기·끄기·상품 추가가 겹쳐도 목록이 서로 덮어쓰지 않게 한다. */
export async function lockManualLive(tx: Prisma.TransactionClient, sellerId: string) {
  const [row] = await tx.$queryRaw<{ isManualLive: number | boolean; manualLiveProductIds: string | null }[]>`
    SELECT isManualLive, manualLiveProductIds FROM seller_profiles WHERE id = ${sellerId} FOR UPDATE
  `;
  return row ? { on: Boolean(row.isManualLive), ids: parseManualIds(row.manualLiveProductIds) } : null;
}

/** 이 셀러가 YouTube만 방송으로 파는 방송 전용 상품 가운데 지금 살 수 있는 것 */
export async function manualOpenIds(sellerId: string, productIds: string[], now = Date.now()): Promise<Set<string>> {
  if (!sellerId || !productIds.length) return new Set();
  const [seller, state] = await Promise.all([
    prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { isManualLive: true, manualLiveProductIds: true } }),
    readManualState(sellerId, prisma, now),
  ]);
  const current = new Set(seller?.isManualLive ? parseManualIds(seller.manualLiveProductIds) : []);
  return new Set(productIds.filter((id) => current.has(id) || (state.past[id] ?? 0) > now));
}

/**
 * 끄기 — 방송 전용 상품은 목록에서 빼 24시간 판매로 옮기고, 일반 상품은 목록에 남긴다.
 * 이미 꺼져 있으면 null. 트랜잭션 안에서 부른다.
 */
export async function endManualLiveTx(tx: Prisma.TransactionClient, sellerId: string, now = Date.now()) {
  const cur = await lockManualLive(tx, sellerId);
  if (!cur?.on) return null;
  const only = cur.ids.length
    ? (await tx.product.findMany({ where: { id: { in: cur.ids }, isLiveOnly: true }, select: { id: true } })).map((p) => p.id)
    : [];
  const until = now + LIVE_ONLY_SALE_AFTER_END_MS;
  const state = await readManualState(sellerId, tx, now);
  for (const id of only) state.past[id] = until;
  await writeManualState(tx, sellerId, { startedAt: null, past: state.past });
  await tx.sellerProfile.update({
    where: { id: sellerId },
    data: {
      isManualLive: false,
      ...(only.length ? { manualLiveProductIds: JSON.stringify(cur.ids.filter((id) => !only.includes(id))) } : {}),
    },
  });
  return { until: only.length ? until : null, productIds: only };
}

/** 종료를 잊은 YouTube만 방송 끄기 — AI 비서로 시작해 시작 시각이 있는 것만. 크론이 부른다. */
export async function autoEndManualLives(now = Date.now()): Promise<string[]> {
  const rows = await prisma.setting.findMany({ where: { key: { startsWith: KEY_PREFIX } }, select: { key: true, value: true } });
  const ended: string[] = [];
  for (const row of rows) {
    const startedAt = parseManualState(row.value, now).startedAt;
    if (!startedAt || now - startedAt < MANUAL_LIVE_MAX_MS) continue;
    const sellerId = row.key.slice(KEY_PREFIX.length);
    const done = await transactionWithRetry(prisma, async (tx) => {
      const cur = await lockManualLive(tx, sellerId);
      const state = await readManualState(sellerId, tx, now);
      // 잠그는 사이 끝내고 새로 시작했으면 건드리지 않는다
      if (!state.startedAt || now - state.startedAt < MANUAL_LIVE_MAX_MS) return false;
      if (!cur?.on) { await writeManualState(tx, sellerId, { startedAt: null, past: state.past }); return false; }
      await endManualLiveTx(tx, sellerId, now);
      return true;
    });
    if (done) ended.push(sellerId);
  }
  return ended;
}
