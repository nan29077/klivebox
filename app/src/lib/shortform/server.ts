import "server-only";
// 숏폼 서버 공용 — 준비 여부, 권한, 화면용 데이터(상품·할인 포함), 성과 집계, 미리보기 예시.
import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { roomAuth, studioAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { isMissingDbColumnError } from "@/lib/prismaErrors";
import { sellerProfileImage } from "@/lib/sellerLive";
import { getPlatformFees } from "@/lib/settlement";
import { parseQuickProductOptions, type QuickProductOption } from "@/lib/quickProduct";
import { shortformPreviewEnv } from "./config";
import { discountedPrice, maxShortformDiscount, type ShortformPriceBasis } from "./pricing";
import { isInfluencerOnly } from "@/lib/kliveboxGuard";

export class ShortformError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export async function shortformReady(): Promise<boolean> {
  try {
    await prisma.shortForm.findFirst({ select: { id: true } });
    return true;
  } catch (e) {
    if (!isMissingDbColumnError(e)) console.error("[shortform] DB 확인 실패", (e as Error).message);
    return false;
  }
}

/** 미리보기 예시 데이터를 쓸지(개발 모드 + 로컬 미리보기 + 숏폼 테이블 없음). 운영에서는 절대 켜지지 않는다. */
export async function shortformDemo() {
  return shortformPreviewEnv() && !(await shortformReady());
}

export async function shortformErrorResponse(e: unknown) {
  if (e instanceof ShortformError) return NextResponse.json({ error: e.message }, { status: e.status });
  if (!(await shortformReady())) return NextResponse.json({ error: "숏폼 기능을 위한 DB 준비가 아직 끝나지 않았어요." }, { status: 503 });
  console.error("[shortform]", e);
  return NextResponse.json({ error: "처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
}

// ── 권한 ────────────────────────────────────────────────────────
export async function sessionUser(anyRoom = false) {
  const s = await (anyRoom ? roomAuth() : auth());
  const u = s?.user as { id?: string; role?: string; name?: string } | undefined;
  return u?.id ? { id: u.id, role: u.role ?? "BUYER", name: u.name ?? "" } : null;
}
/** anyRoom: 채널 방송실 1뿐 아니라 2~5에서도 쓰는 설정(방송실별 YouTube 연동 등) */
export async function requireSellerProfile(anyRoom = false) {
  const u = await sessionUser(anyRoom);
  if (!u) throw new ShortformError("로그인이 필요해요.", 401);
  if (u.role !== "SELLER") throw new ShortformError("셀러만 사용할 수 있어요.", 403);
  // 인플루언서(셀러 승인 전)는 숏폼 스튜디오를 쓰지 않는다 (2026-11-22)
  if (await isInfluencerOnly(u.id)) throw new ShortformError("셀러 승인 후 이용할 수 있어요.", 403);
  const sp = await prisma.sellerProfile.findUnique({
    where: { userId: u.id },
    select: { id: true, shopName: true, slug: true, commissionRate: true },
  });
  if (!sp) throw new ShortformError("셀러 정보를 찾을 수 없어요.", 404);
  return { user: u, seller: sp };
}
export async function requireAdmin() {
  const u = await sessionUser();
  if (!u) throw new ShortformError("로그인이 필요해요.", 401);
  if (u.role !== "SUPER_ADMIN") throw new ShortformError("최고관리자만 사용할 수 있어요.", 403);
  return u;
}
/** 내 숏폼(셀러) 또는 몰 숏폼(관리자)만 다룰 수 있게 확인 */
export async function loadOwnedShortForm(id: string, owner: { sellerId: string | null }) {
  const sf = await prisma.shortForm.findUnique({ where: { id }, include: { products: { orderBy: { sortOrder: "asc" } } } });
  if (!sf || sf.sellerId !== owner.sellerId) throw new ShortformError("숏폼을 찾을 수 없어요.", 404);
  return sf;
}

export async function uniqueShareCode() {
  for (let i = 0; i < 8; i++) {
    const code = randomBytes(6).toString("base64url").replace(/[-_]/g, "").slice(0, 8).toLowerCase();
    if (code.length < 6) continue;
    const exists = await prisma.shortForm.findUnique({ where: { shareCode: code }, select: { id: true } });
    if (!exists) return code;
  }
  throw new ShortformError("공유 코드를 만들지 못했어요. 다시 시도해 주세요.", 500);
}

// ── 셀러 설정(셀러샵 숏폼 탭 · 동시 송출) ─────────────────────────
export async function getSellerShortformSetting(sellerId: string) {
  try {
    const s = await prisma.sellerShortformSetting.findUnique({ where: { sellerId } });
    return { tabEnabled: !!s?.tabEnabled, ytSimulcastEnabled: !!s?.ytSimulcastEnabled };
  } catch {
    return { tabEnabled: false, ytSimulcastEnabled: false };
  }
}

// ── 상품 연결 → 화면용(가격·할인 상한 포함) ───────────────────────
export type ShortFormProductView = {
  itemId: string;
  kind: "PRODUCT" | "DIRECT" | "MALL";
  productId: string;
  name: string;
  thumbnail: string | null;
  price: number; // 평소 판매가
  salePrice: number; // 숏폼 할인 후(할인 없으면 price)
  discountRate: number;
  maxDiscount: number;
  discountBlockedReason: string | null;
  costPrice: number | null;
  showAtSec: number | null;
  soldOut: boolean;
  available: boolean; // 판매 중(삭제·판매중지·소유권 불일치면 false)
  hasOptions: boolean;
  /** 정산 기준: SUPPLY(공급가) · SELLER_OWN(셀러 직접, 원가 입력) · COMMISSION(수수료, 할인 불가) · MALL */
  priceModel: ShortformPriceBasis["model"];
  /** 셀러 일반상품(DIRECT)의 옵션 — 옵션 선택 시트용 */
  options?: QuickProductOption[];
};

type LinkRow = { id: string; kind: string; productId: string; discountRate: unknown; costPrice: unknown; showAtSec: number | null; sortOrder: number };

const parseImages = (s: string | null) => {
  try {
    const v = s ? JSON.parse(s) : [];
    return Array.isArray(v) ? (v.filter((x) => typeof x === "string") as string[]) : [];
  } catch {
    return [];
  }
};

/**
 * 연결 상품을 현재 DB 값으로 다시 읽어 가격·할인을 계산한다.
 * 할인율은 저장값이 있어도 지금 마진 기준 상한을 넘지 않게 다시 맞춘다(공급가가 바뀐 경우 대비).
 */
export async function resolveLinkedProducts(sellerId: string | null, links: LinkRow[]): Promise<ShortFormProductView[]> {
  return (await resolveLinkedProductsWithBasis(sellerId, links)).map(({ basis: _b, ...v }) => v);
}

/** 가격 기준(정산 모델)까지 함께 — 주문 시 실제 단가로 할인 상한을 다시 확인할 때 쓴다. */
export async function resolveLinkedProductsWithBasis(sellerId: string | null, links: LinkRow[]): Promise<(ShortFormProductView & { basis: ShortformPriceBasis })[]> {
  if (!links.length) return [];
  const ids = (k: string) => links.filter((l) => l.kind === k).map((l) => l.productId);
  const [products, directs, mall, fees, sellerFee] = await Promise.all([
    prisma.product.findMany({
      where: { id: { in: ids("PRODUCT") } },
      select: { id: true, name: true, thumbnail: true, basePrice: true, supplyPrice: true, priceModel: true, sellerId: true, isActive: true, totalStock: true, variants: { select: { id: true }, take: 1 } },
    }),
    prisma.directProduct.findMany({
      where: { id: { in: ids("DIRECT") } },
      select: { id: true, name: true, price: true, images: true, stock: true, isActive: true, sellerId: true, options: true },
    }),
    ids("MALL").length
      ? prisma.mallProduct
          .findMany({ where: { id: { in: ids("MALL") } }, select: { id: true, name: true, thumbnail: true, listPrice: true, isActive: true, isSoldOut: true, stock: true, options: true } })
          .catch(() => [] as { id: string; name: string; thumbnail: string | null; listPrice: unknown; isActive: boolean; isSoldOut: boolean; stock: number | null; options: string | null }[])
      : Promise.resolve([] as { id: string; name: string; thumbnail: string | null; listPrice: unknown; isActive: boolean; isSoldOut: boolean; stock: number | null; options: string | null }[]),
    getPlatformFees(),
    sellerId ? prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { commissionRate: true } }) : Promise.resolve(null),
  ]);
  const feeRate = sellerFee?.commissionRate != null ? Number(sellerFee.commissionRate) : fees.sellerFeeRate;
  const pmap = new Map(products.map((p) => [p.id, p]));
  const dmap = new Map(directs.map((p) => [p.id, p]));
  const mmap = new Map(mall.map((p) => [p.id, p]));

  return links.map((l) => {
    const costPrice = l.costPrice != null ? Number(l.costPrice) : null;
    let view: Omit<ShortFormProductView, "salePrice" | "discountRate" | "maxDiscount" | "discountBlockedReason" | "priceModel"> & { basis: ShortformPriceBasis };
    if (l.kind === "DIRECT") {
      const d = dmap.get(l.productId);
      const price = d ? Number(d.price) : 0;
      const options = d ? parseQuickProductOptions(d.options) : [];
      const hasOptions = options.length > 0;
      view = {
        itemId: l.id, kind: "DIRECT", productId: l.productId, name: d?.name ?? "판매가 끝난 상품", thumbnail: d ? parseImages(d.images)[0] ?? null : null,
        price, costPrice, showAtSec: l.showAtSec, soldOut: !!d && d.stock <= 0, available: !!d && d.isActive && d.sellerId === sellerId, hasOptions, options,
        basis: { model: "SELLER_OWN", price, costPrice, feeRate },
      };
    } else if (l.kind === "MALL") {
      const m = mmap.get(l.productId);
      const price = m ? Number(m.listPrice) : 0;
      view = {
        itemId: l.id, kind: "MALL", productId: l.productId, name: m?.name ?? "판매가 끝난 상품", thumbnail: m?.thumbnail ?? null,
        price, costPrice: null, showAtSec: l.showAtSec, soldOut: !!m && (m.isSoldOut || (m.stock != null && m.stock <= 0)), available: !!m && m.isActive,
        hasOptions: !!m?.options && m.options !== "[]", basis: { model: "MALL", price },
      };
    } else {
      const p = pmap.get(l.productId);
      const price = p ? Number(p.basePrice) : 0;
      const own = !!p && !!sellerId && p.sellerId === sellerId;
      const basis: ShortformPriceBasis = !p
        ? { model: "COMMISSION", price }
        : own
          ? { model: "SELLER_OWN", price, costPrice, feeRate }
          : String(p.priceModel) === "COMMISSION"
            ? { model: "COMMISSION", price }
            : { model: "SUPPLY", price, supplyPrice: p.supplyPrice != null ? Number(p.supplyPrice) : price };
      view = {
        itemId: l.id, kind: "PRODUCT", productId: l.productId, name: p?.name ?? "판매가 끝난 상품", thumbnail: p?.thumbnail ?? null,
        price, costPrice, showAtSec: l.showAtSec, soldOut: !!p && p.totalStock <= 0 && p.variants.length === 0, available: !!p && p.isActive, hasOptions: !!p && p.variants.length > 0, basis,
      };
    }
    const cap = maxShortformDiscount(view.basis);
    const wanted = l.discountRate != null ? Number(l.discountRate) : 0;
    const rate = Math.min(Math.max(0, wanted), cap.max);
    return { ...view, priceModel: view.basis.model, discountRate: rate, maxDiscount: cap.max, discountBlockedReason: cap.reason, salePrice: rate > 0 ? discountedPrice(view.price, rate) : view.price };
  });
}

// ── 화면용 숏폼 ─────────────────────────────────────────────────
export type ShortFormCard = {
  id: string;
  shareCode: string;
  title: string;
  description: string | null;
  videoUrl: string;
  coverUrl: string | null;
  durationSec: number | null;
  viewCount: number;
  likeCount: number;
  seller: { id: string; name: string; slug: string; logo: string | null } | null;
  products: ShortFormProductView[];
  demo?: boolean;
};

const publicSelect = {
  id: true, shareCode: true, title: true, description: true, videoUrl: true, coverUrl: true, durationSec: true,
  viewCount: true, likeCount: true, sellerId: true, products: { orderBy: { sortOrder: "asc" as const } },
};

async function toCards(rows: any[]): Promise<ShortFormCard[]> {
  const sellerIds = [...new Set(rows.map((r) => r.sellerId).filter(Boolean))] as string[];
  const sellers = sellerIds.length
    ? await prisma.sellerProfile.findMany({ where: { id: { in: sellerIds } }, select: { id: true, shopName: true, slug: true, shopLogo: true, user: { select: { avatar: true, image: true } } } })
    : [];
  const smap = new Map(sellers.map((s) => [s.id, s]));
  return Promise.all(
    rows.map(async (r) => {
      const s = r.sellerId ? smap.get(r.sellerId) : null;
      const products = (await resolveLinkedProducts(r.sellerId, r.products)).filter((p) => p.available);
      return {
        id: r.id, shareCode: r.shareCode, title: r.title, description: r.description, videoUrl: r.videoUrl, coverUrl: r.coverUrl,
        durationSec: r.durationSec, viewCount: r.viewCount, likeCount: r.likeCount,
        seller: s ? { id: s.id, name: s.shopName, slug: s.slug, logo: sellerProfileImage(s as any) } : null,
        products,
      };
    }),
  );
}

/** 셀러샵 숏폼 탭(공개·완성된 것만) */
export async function listShopShortForms(sellerId: string): Promise<ShortFormCard[]> {
  const rows = await prisma.shortForm.findMany({
    where: { sellerId, isPublished: true, status: "READY", videoUrl: { not: null } },
    orderBy: [{ isPinned: "desc" }, { sortOrder: "asc" }, { publishedAt: "desc" }],
    take: 60,
    select: publicSelect,
  });
  // 셀러샵에서는 셀러샵 상품만 판다(몰 상품은 몰 회원가 구매라서 몰 숏폼에서만)
  return (await toCards(rows)).map((c) => ({ ...c, products: c.products.filter((p) => p.kind !== "MALL") }));
}

/** 몰 숏폼(관리자 승인 + 공개 + 완성) — 몰 상품이 연결된 것만 몰에서 구매 가능 */
export async function listMallShortForms(limit = 60): Promise<ShortFormCard[]> {
  const rows = await prisma.shortForm.findMany({
    where: { mallStatus: "APPROVED", isPublished: true, status: "READY", videoUrl: { not: null } },
    orderBy: [{ mallSortOrder: "asc" }, { publishedAt: "desc" }],
    take: limit,
    select: publicSelect,
  });
  const cards = await toCards(rows);
  // 몰에서는 몰 상품만 보여 준다(셀러샵 상품은 몰 밖 구매라서)
  return cards.map((c) => ({ ...c, products: c.products.filter((p) => p.kind === "MALL") }));
}

export async function getShortFormByCode(code: string) {
  const r = await prisma.shortForm.findUnique({ where: { shareCode: code }, select: { ...publicSelect, isPublished: true, status: true, mallStatus: true } });
  if (!r || !r.isPublished || r.status !== "READY" || !r.videoUrl) return null;
  const [card] = await toCards([r]);
  return { card, inMall: r.mallStatus === "APPROVED" };
}

// ── 성과 집계 ───────────────────────────────────────────────────
export const kstDate = (d = new Date()) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

export async function recordShortFormEvent(
  shortFormId: string,
  ev: { type: "view" | "complete" | "click" | "like" | "unlike" | "order" | "watch"; watchSeconds?: number; itemId?: string },
) {
  const date = kstDate();
  const inc: Record<string, number> = {};
  const daily: Record<string, number> = {};
  if (ev.type === "view") (inc.viewCount = 1), (daily.views = 1);
  if (ev.type === "complete") (inc.completeCount = 1), (daily.completes = 1);
  if (ev.type === "click") (inc.clickCount = 1), (daily.clicks = 1);
  if (ev.type === "like") (inc.likeCount = 1), (daily.likes = 1);
  if (ev.type === "unlike") inc.likeCount = -1;
  if (ev.type === "order") (inc.orderCount = 1), (daily.orders = 1);
  const ws = Math.max(0, Math.min(600, Math.round(ev.watchSeconds ?? 0)));
  if (ws) (inc.watchSeconds = ws), (daily.watchSeconds = ws);
  if (!Object.keys(inc).length) return;
  await prisma.shortForm.update({
    where: { id: shortFormId },
    data: Object.fromEntries(Object.entries(inc).map(([k, v]) => [k, { increment: v }])),
  });
  if (ev.type === "unlike") {
    await prisma.$executeRaw`UPDATE short_forms SET likeCount = 0 WHERE id = ${shortFormId} AND likeCount < 0`;
    return;
  }
  if (Object.keys(daily).length)
    await prisma.shortFormStatDaily.upsert({
      where: { shortFormId_date: { shortFormId, date } },
      create: { shortFormId, date, ...daily },
      update: Object.fromEntries(Object.entries(daily).map(([k, v]) => [k, { increment: v }])),
    });
  if (ev.type === "click" && ev.itemId)
    await prisma.shortFormProduct.updateMany({ where: { id: ev.itemId, shortFormId }, data: { clickCount: { increment: 1 } } });
}
