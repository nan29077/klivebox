import "server-only";
/**
 * 폐쇄몰에도 올리기 (2026-12-03)
 *
 * 상품 관리에서 등록한 상품을 폐쇄몰(K 라이브 박스: K 브랜드몰 / K 라이브 박스: K 브랜드몰) 상품으로도 올린다.
 *  - 폐쇄몰 상품 1개가 상품 관리 상품 1개에 연결된다(mall_products.linkedProductId).
 *  - 가격(정상가·공급가·배송비·옵션 추가금)·카테고리·진열은 폐쇄몰 쪽 값을 따로 쓴다 — 라이브 가격과 폐쇄몰 가격은 다르다.
 *  - 이름·사진·상세 설명·옵션 구성은 상품 관리 상품을 따라간다(수정하면 같이 바뀐다).
 *  - 재고는 같이 쓴다: 연결된 폐쇄몰 상품은 자기 재고 칸(stock)을 쓰지 않고(null) 상품 관리 상품(옵션) 재고를 줄이고 되돌린다.
 *
 * 쓸 수 있는 계정: 최고관리자, (K 라이브 박스만) 브랜드. 파트너·셀러 상품은 올리지 않는다.
 * 브랜드 상품은 최고관리자가 상품을 승인할 때 진열된다(그 전에는 진열 꺼짐).
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { BRAND_ACCOUNTS_ENABLED } from "@/lib/accountLabels";
import { parseOptions } from "@/lib/mall/core";
import { getMallRates } from "@/lib/mall/server";
import { livePriceProblem } from "@/lib/mall/pricing";
import { parseLivePrice, rateExtremes, saveLivePrice } from "@/lib/mall/livePrice";
import { livePriceMap } from "@/lib/mall/accounts";

type Tx = Prisma.TransactionClient;
type Db = typeof prisma | Tx;

export class MallLinkError extends Error {}

/** 이 계정이 폐쇄몰에도 올리기를 쓸 수 있는가 */
export function canLinkMall(role: string | null | undefined): boolean {
  if (role === "SUPER_ADMIN") return true;
  if (role === "BRAND_ADMIN") return BRAND_ACCOUNTS_ENABLED;
  return false;
}

export type MallLinkInput = {
  enabled: boolean;
  listPrice: number;
  supplyPrice: number;
  shippingFee: number;
  categoryId: string | null;
  /** undefined = 바꾸지 않음, null = 지움 */
  livePrice: number | null | undefined;
};

const won = (v: unknown, label: string, allowZero = true): number => {
  const s = String(v ?? "").trim().replace(/,/g, "");
  const x = s === "" ? NaN : Number(s);
  if (!Number.isFinite(x) || x < 0 || x > 100_000_000 || (!allowZero && x <= 0)) throw new MallLinkError(`폐쇄몰 ${label}을(를) 확인해 주세요.`);
  return Math.floor(x);
};

/** 화면에서 온 폐쇄몰 칸 확인. 값이 없으면(undefined) 이번 요청에서 폐쇄몰은 건드리지 않는다 */
export function parseMallLinkInput(raw: unknown): MallLinkInput | undefined {
  if (raw === undefined || raw === null || typeof raw !== "object") return undefined;
  const b = raw as Record<string, unknown>;
  if (!b.enabled) return { enabled: false, listPrice: 0, supplyPrice: 0, shippingFee: 0, categoryId: null, livePrice: undefined };
  const listPrice = won(b.listPrice, "정상가", false);
  const supplyPrice = won(b.supplyPrice ?? 0, "공급가");
  const shippingFee = won(b.shippingFee ?? 0, "배송비");
  const live = parseLivePrice(b.livePrice);
  if (live.error) throw new MallLinkError(live.error);
  const categoryId = typeof b.categoryId === "string" && b.categoryId.trim() ? b.categoryId.trim().slice(0, 40) : null;
  return { enabled: true, listPrice, supplyPrice, shippingFee, categoryId, livePrice: b.livePrice === undefined ? undefined : live.value };
}

type SourceProduct = {
  id: string;
  name: string;
  thumbnail: string | null;
  description: string | null;
  detailContent: string | null;
  basePrice: unknown;
  supplyPrice: unknown;
  shippingFee: unknown;
  isActive: boolean;
  sellerId: string | null;
  middleAdminId: string | null;
  isApproved: boolean;
  brand: { brandName: string; userId: string } | null;
  images: { url: string }[];
  variants: { name: string; price: unknown }[];
};

async function loadSource(db: Db, productId: string): Promise<SourceProduct | null> {
  return (db as any).product.findUnique({
    where: { id: productId },
    select: {
      id: true,
      name: true,
      thumbnail: true,
      description: true,
      detailContent: true,
      basePrice: true, supplyPrice: true, shippingFee: true, isActive: true, sellerId: true, middleAdminId: true,
      isApproved: true,
      brand: { select: { brandName: true, userId: true } },
      images: { orderBy: { sortOrder: "asc" }, select: { url: true } },
      variants: { where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { name: true, price: true } },
    },
  });
}

/** 상품 옵션 → 폐쇄몰 옵션. 같은 이름 옵션의 추가금(폐쇄몰에서 정한 값)은 그대로 두고, 새 옵션은 판매가 차이를 기본 추가금으로 */
function linkedOptions(src: SourceProduct, prevOptions: string | null): string | null {
  if (!src.variants.length) return null;
  const prev = new Map(parseOptions(prevOptions).map((o) => [o.label, o]));
  const base = Number(src.basePrice);
  return JSON.stringify(
    src.variants.map((v) => {
      const old = prev.get(v.name);
      return { label: v.name, extraPrice: old ? old.extraPrice : Math.max(0, Math.round(Number(v.price) - base)) };
    }),
  );
}

function contentFrom(src: SourceProduct, prevOptions: string | null) {
  const images = src.images.map((i) => i.url).filter(Boolean).slice(0, 20);
  return {
    name: src.name.slice(0, 200),
    brandName: src.brand?.brandName ? src.brand.brandName.slice(0, 100) : null,
    thumbnail: src.thumbnail || images[0] || null,
    images: JSON.stringify(images),
    description: src.detailContent || src.description || null,
    options: linkedOptions(src, prevOptions),
  };
}

/**
 * 본사 상품의 "폐쇄몰에도 올리기"를 끈 기록 (2026-12-17 구영 님 결정: 본사 상품도 끄면 K 브랜드몰에서 내린다).
 * 본사 상품은 저장할 때마다 몰 상품을 다시 맞추므로, 끈 상태를 따로 남겨 두어야 다음 저장·승인 때 다시 켜지지 않는다.
 */
const offKey = (productId: string) => `mall.linkOff.${productId}`;
async function isLinkOff(db: Db, productId: string): Promise<boolean> {
  return !!(await (db as any).setting.findUnique({ where: { key: offKey(productId) }, select: { key: true } }));
}
async function setLinkOff(db: Db, productId: string, off: boolean): Promise<void> {
  if (off) await (db as any).setting.upsert({ where: { key: offKey(productId) }, create: { key: offKey(productId), value: "1" }, update: { value: "1" } });
  else await (db as any).setting.deleteMany({ where: { key: offKey(productId) } });
}

/**
 * K 브랜드몰 관리 화면에서 본사 연결 상품의 진열을 직접 켜고 끌 때도 같은 기록을 맞춘다(2026-12-17 재점검).
 * 기록을 안 맞추면 몰 관리에서 내린 본사 상품이 상품 관리에서 다른 내용을 저장하는 순간 다시 진열되고,
 * 반대로 몰 관리에서 다시 올린 상품은 다음 저장 때 다시 내려간다.
 */
export async function rememberHeadOfficeMallVisibility(mallProductId: string, isActive: boolean): Promise<void> {
  const mp = await prisma.mallProduct.findUnique({ where: { id: mallProductId }, select: { linkedProductId: true } as any }) as { linkedProductId?: string | null } | null;
  if (!mp?.linkedProductId) return;
  const src = await prisma.product.findUnique({ where: { id: mp.linkedProductId }, select: { sellerId: true, middleAdminId: true } });
  if (!src || src.sellerId || src.middleAdminId) return;
  await setLinkOff(prisma, mp.linkedProductId, !isActive);
}

/**
 * 상품 관리에서 상품을 숨기거나(판매 중지·주문 있는 상품 삭제) 지우면 연결된 K 브랜드몰 상품도 내린다(2026-12-17 재점검).
 * 예전에는 몰 상품이 진열된 채 "품절"로만 보였다. 다시 공개하면 본사 상품은 진열 규칙(승인·스위치)대로 다시 올린다.
 */
export async function followProductVisibility(productId: string, visible: boolean): Promise<void> {
  try {
    if (!visible) {
      await prisma.mallProduct.updateMany({ where: { linkedProductId: productId } as any, data: { isActive: false } });
      return;
    }
    const src = await prisma.product.findUnique({ where: { id: productId }, select: { sellerId: true, middleAdminId: true, isApproved: true, isActive: true } });
    if (!src || src.sellerId || src.middleAdminId || !src.isActive || !src.isApproved) return;
    if (await isLinkOff(prisma, productId)) return;
    await prisma.mallProduct.updateMany({ where: { linkedProductId: productId } as any, data: { isActive: true } });
  } catch (e) {
    console.error("[mall-link] 진열 맞추기 실패", (e as Error)?.message || e);
  }
}

/** 본사 등록 상품은 같은 트랜잭션에서 K 브랜드몰 카탈로그에 한 번만 연결한다. 스위치를 꺼 둔 상품은 진열하지 않는다. */
export async function syncHeadOfficeProduct(tx: Tx, productId: string) {
  const src = await loadSource(tx, productId);
  if (!src || src.sellerId || src.middleAdminId) return;
  const existing = await tx.mallProduct.findUnique({ where: { linkedProductId: productId }, select: { options: true } });
  const off = await isLinkOff(tx, productId);
  const content = { ...contentFrom(src, existing?.options ?? null), isActive: src.isActive && src.isApproved && !off };
  await tx.mallProduct.upsert({ where: { linkedProductId: productId }, update: content,
    create: { ...content, linkedProductId: productId, listPrice: Number(src.basePrice), supplyPrice: Number(src.supplyPrice ?? 0), shippingFee: Number(src.shippingFee), stock: null } });
}

/** 폐쇄몰 가격 규칙(라이브 특가 기준 < 폐쇄몰 회원가) 검사 — 폐쇄몰 관리 상품 저장과 같은 규칙 */
async function checkMallPrice(name: string, input: MallLinkInput, mallProductId: string | null) {
  const live = input.livePrice === undefined
    ? (mallProductId ? (await livePriceMap(prisma, [mallProductId])).get(mallProductId) ?? null : null)
    : input.livePrice;
  if (live != null) {
    const problem = livePriceProblem(name, input.listPrice, live, await getMallRates(), await rateExtremes(prisma));
    if (problem) throw new MallLinkError(problem);
  }
  if (input.supplyPrice > input.listPrice) throw new MallLinkError("폐쇄몰 공급가가 정상가보다 클 수 없어요.");
}

/** 상품을 저장하기 전에 폐쇄몰 칸만 먼저 확인(문제가 있으면 상품도 저장하지 않게) */
export async function precheckMallLink(productName: string, input: MallLinkInput | undefined, productId: string | null): Promise<void> {
  if (!input || !input.enabled) return;
  const existing = productId ? await prisma.mallProduct.findUnique({ where: { linkedProductId: productId } as any, select: { id: true } }) : null;
  await checkMallPrice(productName, input, existing?.id ?? null);
  if (input.categoryId) {
    const cat = await prisma.mallCategory.findUnique({ where: { id: input.categoryId }, select: { id: true } });
    if (!cat) throw new MallLinkError("폐쇄몰 카테고리를 다시 골라 주세요.");
  }
}

/**
 * 상품 저장 뒤 연결된 폐쇄몰 상품 맞추기.
 *  - input 이 있으면: 켜짐 → 만들거나 가격·카테고리 저장 / 꺼짐 → 진열만 내림
 *  - input 이 없으면(undefined): 연결돼 있을 때 이름·사진·설명·옵션만 맞춘다
 * 진열: 승인된 상품만. 브랜드 상품은 최고관리자 승인 때 켜진다(approveLinkedMall).
 */
export async function syncLinkedMall(productId: string, input: MallLinkInput | undefined, actorUserId: string | null): Promise<void> {
  const existing = await prisma.mallProduct.findUnique({ where: { linkedProductId: productId } as any });
  if (input === undefined && !existing) return;
  const src = await loadSource(prisma, productId);
  if (!src) return;
  if (input && !input.enabled) {
    // 본사 상품도 끄면 K 브랜드몰에서 내린다(2026-12-17). 끈 기록을 남겨 다음 저장 때 다시 켜지지 않게 한다.
    if (!src.sellerId && !src.middleAdminId) await setLinkOff(prisma, productId, true);
    if (existing) await prisma.mallProduct.update({ where: { id: existing.id }, data: { isActive: false } });
    return;
  }
  if (input?.enabled) await setLinkOff(prisma, productId, false);
  const content = contentFrom(src, existing?.options ?? null);
  if (!input) {
    await prisma.mallProduct.update({ where: { id: existing!.id }, data: content });
    return;
  }
  await checkMallPrice(src.name, input, existing?.id ?? null);
  if (input.categoryId) {
    const cat = await prisma.mallCategory.findUnique({ where: { id: input.categoryId }, select: { id: true } });
    if (!cat) throw new MallLinkError("폐쇄몰 카테고리를 다시 골라 주세요.");
  }
  const priced = {
    listPrice: input.listPrice,
    supplyPrice: input.supplyPrice,
    shippingFee: input.shippingFee,
    categoryId: input.categoryId,
  };
  let mallId: string;
  if (existing) {
    // 꺼 뒀다가 다시 켜면 진열도 다시 켠다(승인된 상품만)
    await prisma.mallProduct.update({
      where: { id: existing.id },
      data: { ...content, ...priced, stock: null, ...(src.isApproved ? { isActive: true } : {}) },
    });
    mallId = existing.id;
  } else {
    const created = await prisma.mallProduct.create({
      data: { ...content, ...priced, source: "MANUAL", stock: null, isActive: src.isApproved, linkedProductId: productId } as any,
    });
    mallId = created.id;
  }
  if (input.livePrice !== undefined) await saveLivePrice(prisma, mallId, input.livePrice, actorUserId);
  // 브랜드 상품이면 폐쇄몰 상품도 그 브랜드에 연결 — K 브랜드몰 주문·송장·정산을 브랜드가 그대로 본다
  if (BRAND_ACCOUNTS_ENABLED && src.brand?.userId) {
    try {
      await (prisma as any).mallProductBrand.upsert({
        where: { productId: mallId },
        create: { productId: mallId, brandUserId: src.brand.userId },
        update: { brandUserId: src.brand.userId },
      });
    } catch (e) {
      console.error("[mall-link] 브랜드 연결 실패", (e as Error)?.message || e);
    }
  }
}

/** 최고관리자 상품 승인 때 — 승인 전에 만들어 둔(진열 꺼짐) 폐쇄몰 상품을 진열한다 */
export async function approveLinkedMall(productIds: string[]): Promise<void> {
  if (!productIds.length) return;
  try {
    // "폐쇄몰에도 올리기"를 꺼 둔 상품은 승인해도 진열하지 않는다
    const off = new Set((await prisma.setting.findMany({ where: { key: { in: productIds.map(offKey) } }, select: { key: true } })).map((r) => r.key));
    const ids = productIds.filter((id) => !off.has(offKey(id)));
    if (!ids.length) return;
    await prisma.mallProduct.updateMany({ where: { linkedProductId: { in: ids }, isActive: false } as any, data: { isActive: true } });
  } catch (e) {
    console.error("[mall-link] 승인 진열 실패", (e as Error)?.message || e);
  }
}

/** 상품 수정 화면용 — 연결된 폐쇄몰 상품의 칸 값 */
export async function linkedMallView(productId: string) {
  const m = await prisma.mallProduct.findUnique({ where: { linkedProductId: productId } as any });
  if (!m) return null;
  const live = (await livePriceMap(prisma, [m.id])).get(m.id) ?? null;
  return {
    id: m.id,
    enabled: m.isActive,
    listPrice: Number(m.listPrice),
    supplyPrice: Number(m.supplyPrice),
    shippingFee: Number(m.shippingFee),
    categoryId: m.categoryId,
    livePrice: live,
  };
}

