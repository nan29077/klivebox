// 폐쇄몰 상품별 쿠팡·네이버 최저가 (2026-11-23)
// - 네이버: 공식 쇼핑 검색 API(openapi.naver.com/v1/search/shop.json) — 최고관리자가 키를 등록(없으면 환경변수)
// - 쿠팡: 공식 API(파트너스 승인 필요)가 없어 OpenAI 웹 검색으로 찾고, 최고관리자가 확인·수정한다
// - 상품가만 비교(배송비 제외). 고객 화면에는 항상 보여 준다(조회 날짜 함께).
// - 회원가는 '라이브 특가 < 회원가 < 최저가' 사이로 정한다 → 관리자 화면에서 벗어나면 알려 준다(저장은 막지 않음)
// 서버 전용(prisma·설정 사용).
import { prisma } from "@/lib/prisma";
import { getSettingsMap, setSettings } from "@/lib/settings";
import { decryptSecret, encryptSecret } from "@/lib/totp";
import { getOpenAiConfig } from "@/lib/openaiSettings";

import type { MallMarketSide, MallMarketView } from "./types";
import { withLinkedStock } from "./linkedStock";
export type MarketSide = MallMarketSide;
export type MarketView = MallMarketView;
export type MarketCandidate = { price: number; url: string; title: string; mallName?: string | null };
/** 걸러낸 후보(이유 포함) — 관리자 화면에 같이 보여 준다(그래도 고를 수 있음) */
export type ExcludedCandidate = MarketCandidate & { reason: string };

export class MarketError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const db = prisma as any;
const tableMissing = (e: unknown) => {
  const code = (e as { code?: string })?.code;
  return code === "P2021" || code === "P2010" || /mall_product_market_prices/.test(String((e as { message?: string })?.message ?? ""));
};

// ── 보기 ─────────────────────────────────────
type Row = {
  productId: string;
  searchKeyword: string | null;
  coupangPrice: number | null;
  coupangUrl: string | null;
  coupangTitle: string | null;
  coupangSource: string | null;
  coupangCheckedAt: Date | null;
  naverPrice: number | null;
  naverUrl: string | null;
  naverTitle: string | null;
  naverMallName: string | null;
  naverSource: string | null;
  naverCheckedAt: Date | null;
};
/** 일괄 조회로 저장돼 관리자 확인을 기다리는 값(PENDING_API·PENDING_AI) — 고객 화면에는 보이지 않는다 (2026-11-24) */
export const PENDING_PREFIX = "PENDING_";
export const isPendingSource = (s: string | null | undefined) => typeof s === "string" && s.startsWith(PENDING_PREFIX);
/** 확인 대기 값을 확인된 값으로(PENDING_API → API) */
export const confirmedSource = (s: string | null | undefined) => (isPendingSource(s) ? String(s).slice(PENDING_PREFIX.length) : s ?? null);

/** opts.withPending: 관리자 화면 — 확인 대기 값도 보여 준다(pending 표시). 기본(고객 화면)은 확인된 값만 */
export function toMarketView(r: Row | null | undefined, opts: { withPending?: boolean } = {}): MarketView | null {
  if (!r) return null;
  const side = (price: number | null, url: string | null, title: string | null, source: string | null, at: Date | null, mallName?: string | null): MarketSide | null => {
    if (!(price && price > 0)) return null;
    const pending = isPendingSource(source);
    if (pending && !opts.withPending) return null;
    return { price, url, title, source, checkedAt: at ? at.toISOString() : null, ...(mallName !== undefined ? { mallName } : {}), ...(pending ? { pending: true } : {}) };
  };
  const coupang = side(r.coupangPrice, r.coupangUrl, r.coupangTitle, r.coupangSource, r.coupangCheckedAt);
  const naver = side(r.naverPrice, r.naverUrl, r.naverTitle, r.naverSource, r.naverCheckedAt, r.naverMallName);
  if (!coupang && !naver) return null;
  const prices = [coupang?.price, naver?.price].filter((x): x is number => typeof x === "number");
  return { coupang, naver, lowest: prices.length ? Math.min(...prices) : null };
}

/** 상품 id → 최저가(표가 아직 없으면 빈 맵) */
export async function marketMap(productIds: string[], opts: { withPending?: boolean } = {}): Promise<Map<string, MarketView>> {
  const out = new Map<string, MarketView>();
  const ids = [...new Set(productIds)].filter(Boolean);
  if (!ids.length) return out;
  try {
    const rows: Row[] = await db.mallProductMarketPrice.findMany({ where: { productId: { in: ids } } });
    for (const r of rows) {
      const v = toMarketView(r, opts);
      if (v) out.set(r.productId, v);
    }
  } catch (e) {
    if (!tableMissing(e)) console.error("[market] 최저가 조회 실패", (e as Error).message);
  }
  return out;
}

/**
 * 로컬 미리보기에서만 쓰는 '예시 최저가' (2026-11-24) — 저장된 값이 없을 때 화면 확인용.
 * 운영(NODE_ENV=production)에서는 절대 켜지지 않는다. 화면에 '예시'로 표시된다.
 */
export function sampleMarketEnabled() {
  return process.env.NODE_ENV !== "production" && process.env.KLIVEBOX_LOCAL_PREVIEW === "1" && process.env.MARKET_SAMPLE !== "0";
}
export function sampleMarket(price: number): MarketView | null {
  if (!(price > 0)) return null;
  const at = new Date().toISOString();
  const r = (x: number) => Math.round(x / 100) * 100;
  const coupang = { price: r(price * 1.18), url: null, title: null, source: "SAMPLE", checkedAt: at };
  const naver = { price: r(price * 1.12), url: null, title: null, mallName: null, source: "SAMPLE", checkedAt: at };
  return { coupang, naver, lowest: Math.min(coupang.price, naver.price), sample: true };
}

/** 고객 화면용 상품 목록에 최저가를 붙인다(실패해도 상품은 그대로) */
export async function withMarket<T extends { id: string; listPrice?: number; market?: MarketView | null }>(input: T[]): Promise<T[]> {
  if (!input.length) return input;
  // 상품 관리와 연결된 폐쇄몰 상품은 그 재고로 품절을 표시한다(2026-12-03 폐쇄몰에도 올리기)
  const items = (await withLinkedStock(input as any)) as T[];
  const m = await marketMap(items.map((i) => i.id));
  const sample = sampleMarketEnabled();
  if (!m.size && !sample) return items;
  return items.map((i) => {
    if (m.has(i.id)) return { ...i, market: m.get(i.id)! };
    const ex = sample ? sampleMarket(Number(i.listPrice ?? 0)) : null;
    return ex ? { ...i, market: ex } : i;
  });
}

/**
 * K 라이브 박스(라이브 커머스) 상품용 — 최저가 표 + 상품에 원래 있던 쿠팡·네이버 최저가 칸(coupangLowestPrice·naverLowestPrice)을 합친다.
 * 표에 값이 있으면 표 우선(링크·조회 날짜 포함), 없으면 상품 칸 값(링크·날짜 없음), 둘 다 없으면 미리보기에서만 예시.
 */
export async function productMarketMap(
  products: Array<{ id: string; price: number; coupangLowestPrice?: unknown; naverLowestPrice?: unknown }>,
  opts: { sample?: boolean; withPending?: boolean } = {},
): Promise<Map<string, MarketView>> {
  const out = new Map<string, MarketView>();
  if (!products.length) return out;
  const m = await marketMap(products.map((p) => p.id), { withPending: opts.withPending });
  const sample = opts.sample !== false && sampleMarketEnabled();
  for (const p of products) {
    const v = m.get(p.id);
    if (v) {
      out.set(p.id, v);
      continue;
    }
    const cp = Math.floor(Number(p.coupangLowestPrice ?? 0)) || 0;
    const nv = Math.floor(Number(p.naverLowestPrice ?? 0)) || 0;
    if (cp > 0 || nv > 0) {
      const coupang = cp > 0 ? { price: cp, url: null, title: null, source: "MANUAL", checkedAt: null } : null;
      const naver = nv > 0 ? { price: nv, url: null, title: null, mallName: null, source: "MANUAL", checkedAt: null } : null;
      out.set(p.id, { coupang, naver, lowest: Math.min(...[cp, nv].filter((x) => x > 0)) });
      continue;
    }
    const ex = sample ? sampleMarket(p.price) : null;
    if (ex) out.set(p.id, ex);
  }
  return out;
}

/** 최저가 대상 상품 찾기 — 폐쇄몰 상품(MallProduct) 또는 K 라이브 박스 라이브 커머스 상품(Product). price = 우리 정상가(이상 저가 판단용) */
async function findMarketProduct(productId: string): Promise<{ id: string; name: string; brandName: string | null; kind: "mall" | "main"; price: number } | null> {
  if (!productId) return null;
  const mp = await prisma.mallProduct.findUnique({ where: { id: productId }, select: { id: true, name: true, brandName: true, listPrice: true } }).catch(() => null);
  if (mp) return { id: mp.id, name: mp.name, brandName: mp.brandName, kind: "mall", price: Number(mp.listPrice ?? 0) || 0 };
  const p = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, name: true, basePrice: true, brand: { select: { brandName: true } } } });
  return p ? { id: p.id, name: p.name, brandName: p.brand?.brandName ?? null, kind: "main", price: Number(p.basePrice ?? 0) || 0 } : null;
}

export async function rawMarketRows(productIds: string[]): Promise<Map<string, Row>> {
  const out = new Map<string, Row>();
  if (!productIds.length) return out;
  try {
    const rows: Row[] = await db.mallProductMarketPrice.findMany({ where: { productId: { in: productIds } } });
    for (const r of rows) out.set(r.productId, r);
  } catch (e) {
    if (!tableMissing(e)) throw e;
  }
  return out;
}

// ── 저장 ─────────────────────────────────────
const cleanPrice = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.floor(Number(String(v).replace(/[^0-9.]/g, "")));
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n > 100_000_000) throw new MarketError("가격이 너무 커요. 원 단위 숫자로 입력해 주세요.");
  return n;
};
const cleanUrl = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (!/^https?:\/\/\S+$/i.test(s)) throw new MarketError("링크는 https:// 로 시작하는 주소로 입력해 주세요.");
  return s.slice(0, 2000);
};
const cleanText = (v: unknown, max = 300) => {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, max) : null;
};

export type MarketPatch = {
  searchKeyword?: string | null;
  coupang?: { price: unknown; url?: unknown; title?: unknown; source?: string } | null;
  naver?: { price: unknown; url?: unknown; title?: unknown; mallName?: unknown; source?: string } | null;
};

/** 최저가 저장. coupang/naver 를 null 로 주면 그 쪽 값을 지운다, 안 주면 그대로 둔다 */
export async function saveMarket(productId: string, patch: MarketPatch, actorUserId?: string | null) {
  const product = await findMarketProduct(productId);
  if (!product) throw new MarketError("상품을 찾을 수 없어요.", 404);
  const data: Record<string, unknown> = { updatedBy: actorUserId ?? null };
  if (patch.searchKeyword !== undefined) data.searchKeyword = cleanText(patch.searchKeyword, 190);
  const now = new Date();
  if (patch.coupang !== undefined) {
    const price = patch.coupang ? cleanPrice(patch.coupang.price) : null;
    Object.assign(data, price
      ? { coupangPrice: price, coupangUrl: cleanUrl(patch.coupang!.url), coupangTitle: cleanText(patch.coupang!.title), coupangSource: patch.coupang!.source ?? "MANUAL", coupangCheckedAt: now }
      : { coupangPrice: null, coupangUrl: null, coupangTitle: null, coupangSource: null, coupangCheckedAt: null });
  }
  if (patch.naver !== undefined) {
    const price = patch.naver ? cleanPrice(patch.naver.price) : null;
    Object.assign(data, price
      ? { naverPrice: price, naverUrl: cleanUrl(patch.naver!.url), naverTitle: cleanText(patch.naver!.title), naverMallName: cleanText(patch.naver!.mallName, 100), naverSource: patch.naver!.source ?? "MANUAL", naverCheckedAt: now }
      : { naverPrice: null, naverUrl: null, naverTitle: null, naverMallName: null, naverSource: null, naverCheckedAt: null });
  }
  // K 라이브 박스 라이브 커머스 상품은 원래 있던 상품 칸(쿠팡·네이버 최저가)에도 같은 가격을 적어 둔다(상품 수정 화면과 같게)
  if (product.kind === "main") {
    const pd: Record<string, unknown> = {};
    // 확인 대기 값(일괄 조회)은 고객 화면에 쓰는 상품 칸에 옮기지 않는다 — 관리자가 확인·저장할 때 옮긴다
    if ("coupangPrice" in data && !isPendingSource(data.coupangSource as string | null)) pd.coupangLowestPrice = data.coupangPrice ?? null;
    if ("naverPrice" in data && !isPendingSource(data.naverSource as string | null)) pd.naverLowestPrice = data.naverPrice ?? null;
    if (Object.keys(pd).length) await prisma.product.update({ where: { id: productId }, data: pd });
  }
  try {
    const row = await db.mallProductMarketPrice.upsert({ where: { productId }, create: { productId, ...data }, update: data });
    return toMarketView(row, { withPending: true });
  } catch (e) {
    if (tableMissing(e)) {
      // 표가 아직 없으면(SQL 실행 전) 라이브 커머스 상품은 상품 칸에만 저장된다 — 링크·조회 날짜는 표가 생긴 뒤부터
      if (product.kind === "main") {
        const p = await prisma.product.findUnique({ where: { id: productId }, select: { basePrice: true, coupangLowestPrice: true, naverLowestPrice: true } });
        return (await productMarketMap([{ id: productId, price: Number(p?.basePrice ?? 0), coupangLowestPrice: p?.coupangLowestPrice, naverLowestPrice: p?.naverLowestPrice }])).get(productId) ?? null;
      }
      throw new MarketError("최저가 기능을 준비 중이에요(DB 표 추가 필요).", 503);
    }
    throw e;
  }
}

// ── 네이버 쇼핑 검색 API 키 ───────────────────
const NAVER_ID_KEY = "market.naverShopClientId";
const NAVER_SECRET_KEY = "market.naverShopClientSecret"; // 암호화 저장

export async function naverShopConfig(): Promise<{ clientId: string | null; clientSecret: string | null; fromDb: boolean }> {
  const map = await getSettingsMap().catch(() => ({} as Record<string, string>));
  const id = (map[NAVER_ID_KEY] || "").trim();
  const enc = map[NAVER_SECRET_KEY];
  const secret = enc ? decryptSecret(enc) : null;
  if (id && secret) return { clientId: id, clientSecret: secret, fromDb: true };
  const eid = (process.env.NAVER_SHOP_CLIENT_ID || "").trim();
  const esec = (process.env.NAVER_SHOP_CLIENT_SECRET || "").trim();
  return { clientId: eid || null, clientSecret: esec || null, fromDb: false };
}
export async function saveNaverShopKeys(clientId: string, clientSecret: string) {
  const id = clientId.trim(), sec = clientSecret.trim();
  if (!/^[A-Za-z0-9_\-]{8,64}$/.test(id) || !/^[A-Za-z0-9_\-]{6,64}$/.test(sec)) throw new MarketError("네이버 Client ID·Secret 을 확인해 주세요.");
  await setSettings({ [NAVER_ID_KEY]: id, [NAVER_SECRET_KEY]: encryptSecret(sec) });
}
export async function marketStatus() {
  const [nv, ai, cp, ratio] = await Promise.all([naverShopConfig(), getOpenAiConfig().catch(() => ({ apiKey: null, model: "" })), coupangConfig(), outlierRatio()]);
  return {
    naverConfigured: Boolean(nv.clientId && nv.clientSecret),
    naverFromDb: nv.fromDb,
    aiConfigured: Boolean(ai.apiKey),
    aiModel: ai.model,
    coupangConfigured: Boolean(cp.accessKey && cp.secretKey),
    outlierRatio: ratio,
  };
}

// ── 쿠팡 파트너스 API 키 (2026-11-24) — 승인받으면 최고관리자가 넣는다. 없으면 쿠팡은 AI 웹 검색 ──
const COUPANG_ACCESS_KEY = "market.coupangAccessKey";
const COUPANG_SECRET_KEY = "market.coupangSecretKey"; // 암호화 저장
export async function coupangConfig(): Promise<{ accessKey: string | null; secretKey: string | null }> {
  try {
    const m = await getSettingsMap();
    const access = m[COUPANG_ACCESS_KEY] || process.env.COUPANG_ACCESS_KEY || null;
    const encSecret = m[COUPANG_SECRET_KEY];
    let secret: string | null = process.env.COUPANG_SECRET_KEY || null;
    if (encSecret) {
      try {
        secret = decryptSecret(encSecret);
      } catch {
        secret = null;
      }
    }
    return { accessKey: access, secretKey: secret };
  } catch {
    return { accessKey: null, secretKey: null };
  }
}
export async function saveCoupangKeys(accessKey: string, secretKey: string) {
  const a = accessKey.trim(), s = secretKey.trim();
  if (!a && !s) {
    await setSettings({ [COUPANG_ACCESS_KEY]: "", [COUPANG_SECRET_KEY]: "" }); // 지우기 → AI 조회로 돌아감
    return;
  }
  if (!/^[A-Za-z0-9_\-]{10,80}$/.test(a) || !/^[A-Za-z0-9_\-]{10,120}$/.test(s)) throw new MarketError("쿠팡 파트너스 Access Key·Secret Key 를 확인해 주세요.");
  await setSettings({ [COUPANG_ACCESS_KEY]: a, [COUPANG_SECRET_KEY]: encryptSecret(s) });
}

// ── 이상 저가 기준(2026-11-24) — 후보 중간값보다 몇 % 이상 싸면 리셀러 의심으로 뺀다(기본 40%) ──
const OUTLIER_KEY = "market.outlierRatio";
export async function outlierRatio(): Promise<number> {
  try {
    const v = Number((await getSettingsMap())[OUTLIER_KEY]);
    return Number.isFinite(v) && v >= 10 && v <= 90 ? v : 40;
  } catch {
    return 40;
  }
}
export async function saveOutlierRatio(v: unknown) {
  const x = Number(v);
  if (!Number.isFinite(x) || x < 10 || x > 90) throw new MarketError("이상 저가 기준은 10~90% 사이로 입력해 주세요.");
  await setSettings({ [OUTLIER_KEY]: String(Math.round(x)) });
}

/**
 * 비정상 저가·다른 상품 걸러내기(2026-11-24). 최종 확인은 사람이 한다 — 걸러낸 후보도 이유와 함께 돌려준다.
 *  1) 묶음·세트(1+1, N개입, 기획세트 등) — 검색어에 없으면 뺀다
 *  2) 용량 다름(ml·g 등) — 검색어에 용량이 있으면 같은 용량만
 *  3) 샘플·소분·공병·리필·테스터
 *  4) 해외직구·병행수입·구매대행
 *  5) 후보 중간값보다 기준(기본 40%) 이상 싼 값 — 리셀러 의심
 *  6) 우리 정상가의 30%도 안 되는 값
 *  7) 혼자만 크게 낮은 값(바로 다음 후보보다 30% 이상 낮음)
 */
export function screenCandidates(keyword: string, list: MarketCandidate[], opts: { refPrice?: number; ratio?: number } = {}) {
  const kw = keyword.toLowerCase();
  const bundleRe = /(1\s*\+\s*1|2\s*\+\s*1|\d+\s*(개입|팩|세트|set|ea)\b|\d+\s*개\s*(묶음|세트|구성)|[x×]\s*\d+\b|\d+\s*[x×]\b|기획\s*세트|더블\s*기획|묶음)/i;
  const sampleRe = /(샘플|소분|공병|미니어처|테스터|tester|sample|리필|refill|증정품)/i;
  const overseasRe = /(해외\s*직구|직구|병행\s*수입|구매\s*대행|해외배송)/i;
  const vol = (s: string) => {
    const out = new Set<string>();
    for (const m of s.toLowerCase().matchAll(/(\d+(?:\.\d+)?)\s*(ml|g|kg|l|매|oz)(?![a-z])/g)) out.add(`${Number(m[1])}${m[2]}`);
    return out;
  };
  const kwVols = vol(kw);
  const kwBundle = bundleRe.test(kw);
  const kwSample = sampleRe.test(kw);
  const kept: MarketCandidate[] = [];
  const excluded: ExcludedCandidate[] = [];
  for (const c of list) {
    const t = `${c.title} ${c.mallName ?? ""}`;
    if (!kwBundle && bundleRe.test(c.title)) excluded.push({ ...c, reason: "묶음·세트 상품" });
    else if (!kwSample && sampleRe.test(c.title)) excluded.push({ ...c, reason: "샘플·소분·리필" });
    else if (overseasRe.test(t)) excluded.push({ ...c, reason: "해외직구·병행수입" });
    else if (kwVols.size && vol(c.title).size && ![...vol(c.title)].some((v) => kwVols.has(v))) excluded.push({ ...c, reason: "용량이 달라요" });
    else kept.push(c);
  }
  kept.sort((a, b) => a.price - b.price);
  const ratio = opts.ratio ?? 40;
  let rest = kept;
  if (kept.length >= 3) {
    const ps = kept.map((c) => c.price);
    const mid = ps.length % 2 ? ps[(ps.length - 1) / 2] : (ps[ps.length / 2 - 1] + ps[ps.length / 2]) / 2;
    const floor = mid * (1 - ratio / 100);
    rest = [];
    for (const c of kept) (c.price < floor ? excluded.push({ ...c, reason: `중간값(${Math.round(mid).toLocaleString("ko-KR")}원)보다 ${ratio}% 넘게 싸요 — 리셀러 의심` }) : rest.push(c));
  }
  if (opts.refPrice && opts.refPrice > 0) {
    const min = opts.refPrice * 0.3;
    const next: MarketCandidate[] = [];
    for (const c of rest) (c.price < min ? excluded.push({ ...c, reason: "우리 정상가의 30%도 안 돼요" }) : next.push(c));
    rest = next;
  }
  if (rest.length >= 3 && rest[0].price < rest[1].price * 0.7) {
    excluded.push({ ...rest[0], reason: "혼자만 크게 낮아요(다음 후보보다 30% 넘게 쌈)" });
    rest = rest.slice(1);
  }
  return { kept: rest, excluded };
}

/** 쿠팡 파트너스 상품 검색 API — 키가 있을 때만. 실패하면 오류(화면에서 AI 조회로 바꿔 쓸 수 있음) */
export async function searchCoupangApi(keyword: string): Promise<MarketCandidate[]> {
  const cfg = await coupangConfig();
  if (!cfg.accessKey || !cfg.secretKey) throw new MarketError("쿠팡 파트너스 API 키가 없어요. '최저가 설정'에서 등록해 주세요.", 503);
  const { createHmac } = await import("crypto");
  const path = "/v2/providers/affiliate_open_api/apis/openapi/products/search";
  const query = `keyword=${encodeURIComponent(keyword)}&limit=20`;
  const d = new Date();
  const p2 = (x: number) => String(x).padStart(2, "0");
  const signedDate = `${String(d.getUTCFullYear()).slice(2)}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}T${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}Z`;
  const signature = createHmac("sha256", cfg.secretKey).update(signedDate + "GET" + path + query).digest("hex");
  const r = await fetch(`https://api-gateway.coupang.com${path}?${query}`, {
    headers: { Authorization: `CEA algorithm=HmacSHA256, access-key=${cfg.accessKey}, signed-date=${signedDate}, signature=${signature}`, "Content-Type": "application/json" },
    cache: "no-store",
  });
  if (r.status === 401 || r.status === 403) throw new MarketError("쿠팡 파트너스 API 키가 맞지 않거나 사용 승인이 아직이에요.", 502);
  if (r.status === 429) throw new MarketError("쿠팡 파트너스 API 호출 한도를 넘었어요. 잠시 뒤 다시 해 주세요.", 502);
  if (!r.ok) throw new MarketError(`쿠팡 파트너스 검색 실패(${r.status})`, 502);
  const j = (await r.json().catch(() => ({}))) as { data?: { productData?: Array<{ productName?: string; productPrice?: number | string; productUrl?: string; isRocket?: boolean }> } };
  return (j.data?.productData ?? [])
    .map((i) => ({ price: Math.floor(Number(i.productPrice ?? 0)), url: String(i.productUrl ?? ""), title: String(i.productName ?? "").slice(0, 300), mallName: i.isRocket ? "로켓배송" : null }))
    .filter((i) => i.price > 0 && /^https?:\/\//.test(i.url))
    .sort((a, b) => a.price - b.price);
}

// ── 조회 ─────────────────────────────────────
const stripTags = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

/** 검색어: 직접 정한 값 > 브랜드 + 상품명(괄호·특수문자 정리) */
export function keywordOf(p: { name: string; brandName?: string | null }, custom?: string | null) {
  if (custom && custom.trim()) return custom.trim().slice(0, 100);
  const name = p.name.replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/[^0-9A-Za-z가-힣\s.+\-x×]/g, " ").replace(/\s+/g, " ").trim();
  const brand = (p.brandName ?? "").trim();
  return (brand && !name.includes(brand) ? `${brand} ${name}` : name).slice(0, 100);
}

/** 네이버 쇼핑 검색 — 새 상품(가격비교·일반)만, 낮은 가격순 후보 */
export async function searchNaver(keyword: string): Promise<MarketCandidate[]> {
  const cfg = await naverShopConfig();
  if (!cfg.clientId || !cfg.clientSecret) throw new MarketError("네이버 쇼핑 검색 API 키가 없어요. '최저가 설정'에서 등록해 주세요.", 503);
  const url = `https://openapi.naver.com/v1/search/shop.json?query=${encodeURIComponent(keyword)}&display=30&sort=sim&exclude=used:rental:cbshop`;
  const r = await fetch(url, { headers: { "X-Naver-Client-Id": cfg.clientId, "X-Naver-Client-Secret": cfg.clientSecret }, cache: "no-store" });
  if (r.status === 401 || r.status === 403) throw new MarketError("네이버 API 키가 맞지 않거나 쇼핑 검색 사용 신청이 안 돼 있어요.", 502);
  if (!r.ok) throw new MarketError(`네이버 쇼핑 검색 실패(${r.status})`, 502);
  const d = (await r.json()) as { items?: Array<{ title: string; link: string; lprice: string; mallName?: string; productType?: string }> };
  const items = (d.items ?? [])
    .filter((i) => ["1", "2", "3"].includes(String(i.productType ?? "1"))) // 중고·단종·판매예정 제외
    .map((i) => ({ price: Math.floor(Number(i.lprice)), url: i.link, title: stripTags(i.title), mallName: i.mallName ?? null }))
    .filter((i) => i.price > 0 && /^https?:\/\//.test(i.url));
  // 검색어 핵심 단어가 제목에 들어간 것만(엉뚱한 상품 최저가 방지) → 가격 낮은 순
  const words = keyword.toLowerCase().split(/\s+/).filter((w) => w.length >= 2).slice(0, 6);
  const need = Math.max(1, Math.ceil(words.length * 0.6));
  const relevant = items.filter((i) => words.filter((w) => i.title.toLowerCase().includes(w)).length >= need);
  return (relevant.length ? relevant : items).sort((a, b) => a.price - b.price).slice(0, 8);
}

/** OpenAI 웹 검색으로 쇼핑몰 최저가 찾기(쿠팡, 네이버 API 가 없을 때 네이버도) */
export async function searchByAi(keyword: string, target: "coupang" | "naver"): Promise<MarketCandidate[]> {
  const cfg = await getOpenAiConfig();
  if (!cfg.apiKey) throw new MarketError("OpenAI API 키가 없어요. 최고관리자 › 권한 설정 › AI 설정에서 등록해 주세요.", 503);
  const site = target === "coupang" ? "쿠팡(coupang.com)" : "네이버 쇼핑(search.shopping.naver.com, smartstore.naver.com)";
  const prompt =
    `${site}에서 "${keyword}" 와 같은 상품(같은 용량·구성, 새 상품)의 현재 판매가를 찾아 주세요. 배송비는 빼고 상품가만. ` +
    `다른 용량·묶음·중고·해외직구는 제외. 가장 낮은 가격 순으로 최대 5개를 JSON 으로만 답하세요: ` +
    `{"items":[{"price":숫자(원),"url":"상품 페이지 주소","title":"상품명"}]} — 찾지 못하면 {"items":[]}`;
  const call = async (tool: string) =>
    fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: cfg.model, tools: [{ type: tool }], input: prompt }),
      cache: "no-store",
    });
  let r = await call("web_search");
  if (r.status === 400) r = await call("web_search_preview"); // 예전 이름만 되는 모델
  if (r.status === 401) throw new MarketError("OpenAI API 키가 맞지 않아요.", 502);
  if (!r.ok) throw new MarketError(`AI 조회 실패(${r.status}). 웹 검색을 지원하는 모델(gpt-4o-mini·gpt-4.1 등)인지 확인해 주세요.`, 502);
  const d = (await r.json()) as { output_text?: string; output?: Array<{ type: string; content?: Array<{ type: string; text?: string }> }> };
  const text = d.output_text ?? (d.output ?? []).flatMap((o) => (o.type === "message" ? (o.content ?? []).map((c) => c.text ?? "") : [])).join("\n");
  return parseAiItems(text, target);
}

/** AI 답에서 후보 꺼내기(쇼핑몰 주소가 맞는 것만) */
export function parseAiItems(text: string, target: "coupang" | "naver"): MarketCandidate[] {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return [];
  try {
    const v = JSON.parse(m[0]) as { items?: Array<{ price?: unknown; url?: unknown; title?: unknown }> };
    const host = target === "coupang" ? /(^|\.)coupang\.com$/i : /(^|\.)naver\.com$/i;
    return (v.items ?? [])
      .map((i) => ({ price: Math.floor(Number(String(i.price ?? "").replace(/[^0-9.]/g, ""))), url: String(i.url ?? ""), title: String(i.title ?? "").slice(0, 300) }))
      .filter((i) => {
        if (!(i.price > 0 && i.price < 100_000_000)) return false;
        try {
          return host.test(new URL(i.url).hostname);
        } catch {
          return false;
        }
      })
      .sort((a, b) => a.price - b.price)
      .slice(0, 5);
  } catch {
    return [];
  }
}

/** 한 상품 조회(저장 안 함) — 관리자가 후보를 보고 고른다. 이상 저가·다른 상품은 걸러서 excluded 로 따로 준다 */
export async function lookupProduct(productId: string, target: "coupang" | "naver", via: "api" | "ai" = "api") {
  const p = await findMarketProduct(productId);
  if (!p) throw new MarketError("상품을 찾을 수 없어요.", 404);
  const row = (await rawMarketRows([productId])).get(productId);
  const keyword = keywordOf(p, row?.searchKeyword);
  const useApi = via === "api";
  const raw = target === "naver" ? (useApi ? await searchNaver(keyword) : await searchByAi(keyword, "naver")) : useApi ? await searchCoupangApi(keyword) : await searchByAi(keyword, "coupang");
  const { kept, excluded } = screenCandidates(keyword, raw, { refPrice: p.price, ratio: await outlierRatio() });
  return { keyword, candidates: kept.slice(0, 8), excluded: excluded.slice(0, 10), source: useApi ? "API" : "AI" };
}

/** 한 번에 조회할 최대 상품 수 — AI 웹 검색이 느려 요청이 끊기지 않게 작게 나눈다(화면이 여러 번 나눠 부른다) */
export const MARKET_REFRESH_BATCH = 5;

/**
 * 여러 상품 한꺼번에 조회해서 가장 낮은 후보를 '확인 대기'로 저장(최대 5개씩). 네이버는 API(없으면 AI), 쿠팡은 AI.
 * 2026-11-24: 확인 없이 고객 화면에 나가지 않도록, 관리자가 상품을 열어 확인·저장해야 노출된다.
 */
export async function refreshMany(productIds: string[], actorUserId?: string | null) {
  const status = await marketStatus();
  if (!status.naverConfigured && !status.aiConfigured && !status.coupangConfigured)
    throw new MarketError("네이버 쇼핑 API 키나 OpenAI 키가 없어요. '최저가 설정'과 AI 설정을 먼저 해 주세요.", 503);
  const ids = [...new Set(productIds)].slice(0, MARKET_REFRESH_BATCH);
  const result: Array<{ productId: string; naver: number | null; coupang: number | null; error?: string }> = [];
  for (const id of ids) {
    const one: { productId: string; naver: number | null; coupang: number | null; error?: string } = { productId: id, naver: null, coupang: null };
    const errs: string[] = [];
    const patch: MarketPatch = {};
    const before = (await rawMarketRows([id]).catch(() => new Map<string, Row>())).get(id);
    try {
      const nv = await lookupProduct(id, "naver", status.naverConfigured ? "api" : "ai");
      const best = nv.candidates[0];
      if (best) {
        patch.naver = { price: best.price, url: best.url, title: best.title, mallName: best.mallName ?? null, source: PENDING_PREFIX + nv.source };
        one.naver = best.price;
        if (before?.naverPrice && best.price < before.naverPrice * 0.7) errs.push(`네이버: 지난 값(${before.naverPrice.toLocaleString("ko-KR")}원)보다 30% 넘게 떨어졌어요 — 꼭 확인해 주세요`);
      }
    } catch (e) {
      errs.push(`네이버: ${(e as Error).message}`);
    }
    if (status.coupangConfigured || status.aiConfigured) {
      try {
        // 쿠팡: 파트너스 API 키가 있으면 API, 없으면 AI 웹 검색
        const cp = await lookupProduct(id, "coupang", status.coupangConfigured ? "api" : "ai");
        const best = cp.candidates[0];
        if (best) {
          patch.coupang = { price: best.price, url: best.url, title: best.title, source: PENDING_PREFIX + cp.source };
          one.coupang = best.price;
          if (before?.coupangPrice && best.price < before.coupangPrice * 0.7) errs.push(`쿠팡: 지난 값(${before.coupangPrice.toLocaleString("ko-KR")}원)보다 30% 넘게 떨어졌어요 — 꼭 확인해 주세요`);
        }
      } catch (e) {
        errs.push(`쿠팡: ${(e as Error).message}`);
      }
    }
    if (patch.naver || patch.coupang) {
      // 한 상품 저장이 실패해도 나머지는 계속한다
      try {
        await saveMarket(id, patch, actorUserId);
      } catch (e) {
        errs.push(`저장: ${(e as Error).message}`);
      }
    }
    if (errs.length) one.error = errs.join(" / ");
    result.push(one);
  }
  return result;
}

/** 회원가 위치 점검: 라이브 특가 < 회원가 < 최저가 (벗어나면 안내 문구) */
export function marketPriceIssue(memberPrice: number, market: MarketView | null | undefined): string | null {
  if (!market?.lowest || !(memberPrice > 0)) return null;
  if (memberPrice < market.lowest) return null;
  return `회원가 ${memberPrice.toLocaleString("ko-KR")}원이 쿠팡·네이버 최저가 ${market.lowest.toLocaleString("ko-KR")}원보다 같거나 비싸요. 라이브 특가 < 회원가 < 최저가가 되도록 정상가·할인율을 고쳐 주세요.`;
}
