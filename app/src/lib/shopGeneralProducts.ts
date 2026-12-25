import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { parseJsonArray } from "@/lib/utils";
import { parseQuickProductOptions } from "@/lib/quickProduct";
import { availableProductStock } from "@/lib/productAccess";

type Shop = {
  id: string;
  shopDirectExpose: boolean;
  shopExposure: { isEnabled: boolean; productIds: string | null } | null;
};

// 통합 전 두 설정 중 하나라도 켰던 샵은 그대로 진열한다.
export function generalTabEnabled(shop: Shop) {
  return shop.shopDirectExpose || !!shop.shopExposure?.isEnabled;
}

// 두 관리 경로에서 같은 설정을 저장한다. 상품 선택만 바꿀 때는 노출 여부를 건드리지 않는다.
export async function saveGeneralTab(sellerId: string, patch: {
  isEnabled?: boolean; productIds?: string; shopNumbering?: boolean;
}) {
  const { isEnabled, productIds, shopNumbering } = patch;
  const exposure = { isEnabled, productIds };
  return prisma.sellerProfile.update({
    where: { id: sellerId },
    data: {
      shopDirectExpose: isEnabled,
      shopNumbering,
      shopExposure: isEnabled !== undefined || productIds !== undefined
        ? { upsert: { create: exposure, update: exposure } }
        : undefined,
    },
    select: { id: true, shopDirectExpose: true, shopExposure: { select: { isEnabled: true, productIds: true } } },
  });
}

export const shopBrandFilter = {
  OR: [
    { brandId: null },
    { brand: { assignedNodeId: null } },
    { brand: { assignedNode: { isActive: true } } },
  ],
} satisfies Prisma.ProductWhereInput;

// 상품 목록과 판매자 화면의 진열 수를 같은 기준으로 계산한다.
export function generalProductFilters(shop: Shop) {
  const selected = parseJsonArray(shop.shopExposure?.productIds);
  const catalog = {
    sellerId: shop.id, isActive: true, isApproved: true,
    product: {
      isActive: true, isLiveOnly: false, saleChannel: "LIVE",
      AND: [shopBrandFilter, { OR: [{ isApproved: true }, { sellerId: shop.id }] }],
    },
  } satisfies Prisma.SellerShopProductWhereInput;
  const direct = {
    sellerId: shop.id, isActive: true,
    ...(selected.length ? { id: { in: selected } } : {}),
  };
  return { catalog, direct, selected };
}

export async function loadGeneralProducts(shop: Shop & { shopNumbering: boolean }) {
  if (!generalTabEnabled(shop)) return null;
  const { catalog, direct, selected } = generalProductFilters(shop);
  const [regular, simple] = await Promise.all([
    prisma.sellerShopProduct.findMany({
      where: catalog,
      orderBy: [{ displayOrder: "asc" }, { createdAt: "desc" }],
      select: {
        shopNumber: true,
        product: { select: {
          id: true, name: true, thumbnail: true, basePrice: true, comparePrice: true, totalStock: true, optionGroups:true,
          variants: { where: { isActive: true }, select: { stock: true } },
        } },
      },
    }),
    prisma.directProduct.findMany({ where: direct, orderBy: { createdAt: "desc" } }),
  ]);
  if (selected.length) {
    const order = new Map(selected.map((id, i) => [id, i]));
    simple.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  }
  return {
    regular: regular.map(({ product: p, shopNumber }) => ({
      id: p.id, name: p.name, thumbnail: p.thumbnail, basePrice: Number(p.basePrice),
      comparePrice: p.comparePrice == null ? null : Number(p.comparePrice),
      number: shop.shopNumbering ? shopNumber : null, soldOut: availableProductStock(p) <= 0,
    })),
    simple: simple.map((p) => ({
      id: p.id, name: p.name, description: p.description, price: Number(p.price),
      stock: p.stock, shippingFee: Number(p.shippingFee), images: parseJsonArray(p.images),
      options: parseQuickProductOptions(p.options),
    })),
  };
}

export type GeneralProducts = Awaited<ReturnType<typeof loadGeneralProducts>>;
