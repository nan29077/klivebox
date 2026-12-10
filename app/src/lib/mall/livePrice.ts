// 라이브 특가 < 폐쇄몰가 검사 (2026-11-22 회의 결정)
// 폐쇄몰 회원가(가장 큰 할인율 적용)가 라이브 특가보다 낮아지면 저장을 막는다 — 상품 저장·할인율 변경·엑셀 등록 모두.
import { accountTablesReady } from "./accounts";
import { livePriceProblem } from "./pricing";
import type { MallRates } from "./rates";

type Db = any;
export type RateExtremes = { maxDiscount: number; maxSelfDiscount: number };

/** 셀러별 지정 할인율 중 가장 큰 값(공통값과 비교는 lowestMemberUnitPrice 가 한다) */
export async function rateExtremes(
  db: Db,
  override?: { sellerId: string; discountRate: number | null; selfDiscountRate: number | null } | null,
): Promise<RateExtremes> {
  const rows: Array<{ sellerId: string; discountRate: unknown; selfDiscountRate: unknown }> = await db.mallSellerRate
    .findMany({ select: { sellerId: true, discountRate: true, selfDiscountRate: true } })
    .catch(() => []);
  let maxDiscount = 0;
  let maxSelfDiscount = 0;
  for (const r of rows) {
    // 바꾸려는 셀러의 값은 새 값으로 계산한다
    const d = override && r.sellerId === override.sellerId ? override.discountRate : r.discountRate == null ? null : Number(r.discountRate);
    const sd = override && r.sellerId === override.sellerId ? override.selfDiscountRate : r.selfDiscountRate == null ? null : Number(r.selfDiscountRate);
    if (d != null) maxDiscount = Math.max(maxDiscount, d);
    if (sd != null) maxSelfDiscount = Math.max(maxSelfDiscount, sd);
  }
  if (override && !rows.some((r) => r.sellerId === override.sellerId)) {
    if (override.discountRate != null) maxDiscount = Math.max(maxDiscount, override.discountRate);
    if (override.selfDiscountRate != null) maxSelfDiscount = Math.max(maxSelfDiscount, override.selfDiscountRate);
  }
  return { maxDiscount, maxSelfDiscount };
}

/** 라이브 특가가 있는 모든 상품을 새 비율로 검사 → 문제 문장 목록(최대 limit 개) */
export async function livePriceViolations(db: Db, rates: MallRates, extremes: RateExtremes, limit = 5): Promise<string[]> {
  if (!(await accountTablesReady())) return [];
  const lives: Array<{ productId: string; livePrice: unknown }> = await db.mallLivePrice.findMany().catch(() => []);
  if (!lives.length) return [];
  const products: Array<{ id: string; name: string; listPrice: unknown; isActive: boolean }> = await db.mallProduct.findMany({
    where: { id: { in: lives.map((l) => l.productId) } },
    select: { id: true, name: true, listPrice: true, isActive: true },
  });
  const map = new Map(products.map((p) => [p.id, p]));
  const out: string[] = [];
  for (const l of lives) {
    const p = map.get(l.productId);
    if (!p) continue;
    const problem = livePriceProblem(p.name, Number(p.listPrice), Number(l.livePrice), rates, extremes);
    if (problem) out.push(problem);
    if (out.length >= limit) break;
  }
  return out;
}

/** 라이브 특가 저장(값이 없거나 0이면 삭제) */
export async function saveLivePrice(db: Db, productId: string, livePrice: number | null, byUserId?: string | null) {
  if (!(await accountTablesReady())) return;
  if (livePrice == null || !(livePrice > 0)) {
    await db.mallLivePrice.deleteMany({ where: { productId } });
    return;
  }
  await db.mallLivePrice.upsert({
    where: { productId },
    create: { productId, livePrice: Math.floor(livePrice), updatedBy: byUserId ?? null },
    update: { livePrice: Math.floor(livePrice), updatedBy: byUserId ?? null },
  });
}

/** 입력값 → 라이브 특가(없음 = null). 잘못된 값이면 오류 문장 */
export function parseLivePrice(v: unknown): { value: number | null; error?: string } {
  if (v === undefined || v === null || v === "") return { value: null };
  const x = Number(String(v).replace(/[,원\s]/g, ""));
  if (!Number.isFinite(x) || x < 0 || x > 100_000_000) return { value: null, error: "라이브 특가를 확인해 주세요." };
  return { value: x > 0 ? Math.floor(x) : null };
}
