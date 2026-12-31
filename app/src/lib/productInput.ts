/**
 * 상품 등록·수정 입력 확인과 옵션 저장 (2026-12-03)
 *
 * 왜 따로 두나
 *  - 등록(api/products/register)·수정(api/products/[id]) 이 같은 규칙을 써야 한다.
 *  - 예전에는 음수 옵션가·음수 재고·0원 상품이 그대로 저장됐고, 글자 재고·긴 이름은 내부 오류(500)로 끝났다.
 *  - 수정 때 옵션을 모두 지우고 다시 만들어, 지난 주문의 옵션 연결이 끊기고 재고가 어긋났다.
 *    → 있는 옵션은 고쳐 쓰고, 빠진 옵션만 정리하고, 새 옵션만 만든다(syncVariantsInTx).
 *  - 화면은 옵션 그룹을 글자(JSON)로 보내는데 서버는 배열만 받아 저장이 안 됐다 → 둘 다 받는다(parseOptionGroups).
 */
import type { Prisma } from "@/generated/prisma";

export class ProductInputError extends Error {}

/** products.name / product_variants.name 칸 길이(varchar 191) 안쪽 */
export const PRODUCT_NAME_MAX = 190;
export const VARIANT_NAME_MAX = 190;
const STOCK_MAX = 10_000_000;
const PRICE_MAX = 1_000_000_000;
/** 일반상품(direct_products) 가격 칸은 8자리까지 */
export const DIRECT_PRICE_MAX = 99_999_999;

/** 재고 글자 → 정수. 빈 값은 fallback. 음수·글자·소수는 오류 */
export function parseStock(v: unknown, label = "재고", fallback = 0): number {
  if (v === undefined || v === null || String(v).trim() === "") return fallback;
  const s = String(v).trim().replace(/,/g, "");
  if (!/^\d+$/.test(s)) throw new ProductInputError(`${label}는 0 이상의 숫자로 넣어 주세요.`);
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n > STOCK_MAX) throw new ProductInputError(`${label}가 너무 커요.`);
  return n;
}

/** 가격 글자 → 숫자. 1원 이상만 */
export function parsePositivePrice(v: unknown, label: string, max = PRICE_MAX): number {
  const n = Number(String(v ?? "").trim().replace(/,/g, ""));
  if (!Number.isFinite(n) || n < 1) throw new ProductInputError(`${label}는 1원 이상으로 넣어 주세요.`);
  if (n > max) throw new ProductInputError(`${label}가 너무 커요.`);
  return n;
}

/** 셀러 수수료율(%) — 수수료 제공 상품은 꼭 있어야 하고 100%를 넘을 수 없다 */
export function parseCommissionRate(v: unknown): number {
  const s = String(v ?? "").trim().replace(/%$/, "");
  const n = Number(s);
  if (!s || !Number.isFinite(n) || n < 0 || n > 100) throw new ProductInputError("셀러 수수료율은 0~100% 사이로 넣어 주세요.");
  return n;
}

export function checkProductName(name: unknown): string {
  const s = typeof name === "string" ? name.trim() : "";
  if (!s) throw new ProductInputError("상품명을 입력해 주세요.");
  if (s.length > PRODUCT_NAME_MAX) throw new ProductInputError(`상품명은 ${PRODUCT_NAME_MAX}자까지 넣을 수 있어요.`);
  return s;
}

export type VariantInput = {
  /** 수정 화면에서 불러온 옵션이면 그 ID */
  id: string | null;
  name: string;
  price: number;
  stock: number;
  /** 수정 화면을 열 때 읽은 재고 — 있으면 '바뀐 만큼만' 반영한다(그 사이 팔린 수량 보존) */
  stockBase: number | null;
};

/** 화면에서 온 옵션 목록 확인. 이름이 빈 줄은 버린다(예전과 같음) */
export function parseVariants(raw: unknown, basePrice: number): VariantInput[] {
  if (!Array.isArray(raw)) return [];
  const out: VariantInput[] = [];
  const seen = new Set<string>();
  for (const v of raw as any[]) {
    const name = typeof v?.name === "string" ? v.name.trim() : "";
    if (!name) continue;
    if (name.length > VARIANT_NAME_MAX) throw new ProductInputError(`옵션 이름은 ${VARIANT_NAME_MAX}자까지 넣을 수 있어요.`);
    if (seen.has(name)) throw new ProductInputError(`같은 이름의 옵션이 두 번 있어요: ${name}`);
    seen.add(name);
    const priceRaw = v?.price;
    const price = priceRaw === undefined || priceRaw === null || String(priceRaw).trim() === ""
      ? basePrice
      : parsePositivePrice(priceRaw, `옵션 「${name}」 가격`);
    const stock = parseStock(v?.stock, `옵션 「${name}」 재고`);
    let stockBase: number | null = null;
    if (v?.stockBase !== undefined && v?.stockBase !== null && String(v.stockBase).trim() !== "") {
      try { stockBase = parseStock(v.stockBase); } catch { stockBase = null; }
    }
    const id = typeof v?.id === "string" && v.id.length <= 64 ? v.id : null;
    out.push({ id, name, price, stock, stockBase });
  }
  return out;
}

/**
 * 옵션 그룹(색상 → 사이즈 같은 단계별 옵션). 화면은 글자(JSON)로, 다른 곳은 배열로 보낸다 — 둘 다 받는다.
 * undefined = 이번 요청에서 바꾸지 않음, null = 지움, 글자 = 저장할 값
 */
export function parseOptionGroups(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  let v: unknown = raw;
  if (typeof raw === "string") {
    try { v = JSON.parse(raw); } catch { throw new ProductInputError("옵션 그룹 형식이 맞지 않아요."); }
  }
  if (!Array.isArray(v) || v.length === 0) return null;
  const groups = (v as any[]).map((g) => ({
    groupName: String(g?.groupName ?? "").trim().slice(0, 50),
    options: Array.isArray(g?.options) ? g.options.map((o: unknown) => String(o ?? "").trim().slice(0, 100)).filter(Boolean) : [],
  })).filter((g) => g.groupName && g.options.length > 0);
  if (!groups.length) return null;
  if (groups.length > 5) throw new ProductInputError("옵션 그룹은 5개까지 넣을 수 있어요.");
  return JSON.stringify(groups);
}

type Tx = Prisma.TransactionClient;

/** 바뀐 만큼만 반영한 새 재고 */
function nextStock(current: number, submitted: number, base: number | null): number {
  if (base === null) return submitted;
  return Math.max(0, current + (submitted - base));
}

/**
 * 옵션 저장 — 있는 옵션은 고쳐 쓰고(ID 유지), 빠진 옵션은 주문·장바구니 기록이 있으면 판매 중지, 없으면 지우고, 새 옵션만 만든다.
 * 돌려주는 값: 판매 중인 옵션 재고 합계(products.totalStock 에 넣을 값). 옵션이 하나도 없으면 null.
 */
export async function syncVariantsInTx(tx: Tx, productId: string, list: VariantInput[]): Promise<number | null> {
  const existing = await tx.productVariant.findMany({ where: { productId } });
  const byId = new Map(existing.map((v) => [v.id, v]));
  const used = new Set<string>();
  let sortOrder = 0;
  for (const v of list) {
    let match = v.id ? byId.get(v.id) : undefined;
    if (match && used.has(match.id)) match = undefined;
    if (!match) match = existing.find((e) => !used.has(e.id) && e.name === v.name);
    if (match) {
      used.add(match.id);
      await tx.productVariant.update({
        where: { id: match.id },
        data: { name: v.name, price: v.price, stock: nextStock(match.stock, v.stock, v.stockBase), sortOrder, isActive: true },
      });
    } else {
      await tx.productVariant.create({ data: { productId, name: v.name, price: v.price, stock: v.stock, sortOrder, isActive: true } });
    }
    sortOrder++;
  }
  for (const e of existing) {
    if (used.has(e.id)) continue;
    const [ordered, carted] = await Promise.all([
      tx.orderItem.count({ where: { variantId: e.id } }),
      tx.cartItem.count({ where: { variantId: e.id } }),
    ]);
    if (ordered > 0 || carted > 0) {
      // 주문·장바구니가 가리키는 옵션은 지우지 않는다 — 판매만 멈추고(구매 화면에서 사라짐) 기록 연결은 남긴다
      await tx.productVariant.update({ where: { id: e.id }, data: { isActive: false } });
    } else {
      await tx.productVariant.delete({ where: { id: e.id } });
    }
  }
  if (!list.length) return null;
  const active = await tx.productVariant.findMany({ where: { productId, isActive: true }, select: { stock: true } });
  return active.reduce((s, v) => s + v.stock, 0);
}

/** 옵션 없는 상품의 재고 — 바뀐 만큼만 반영 */
export function nextProductStock(current: number, submitted: number, base: number | null): number {
  return nextStock(current, submitted, base);
}
