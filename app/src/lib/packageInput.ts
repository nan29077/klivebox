import { prisma } from "@/lib/prisma";

/** 금액 칸(DECIMAL 10,2)에 들어가는 가장 큰 원 단위 값 */
export const PACKAGE_MAX_AMOUNT = 99_999_999;

export type PackageItemInput = { productId: string; unitPrice: number; quantity: number };

export function packagePriceOf(raw: unknown): number | null {
  const v = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
  return Number.isFinite(v) && v > 0 && v <= PACKAGE_MAX_AMOUNT ? v : null;
}

export function packageStockOf(raw: unknown): number | null {
  if (raw === "" || raw === null || raw === undefined) return 0;
  const v = Number(raw);
  return Number.isInteger(v) && v >= 0 && v <= 1_000_000 ? v : null;
}

/** 패키지명·설명·이미지 주소. 문제가 있으면 안내 문구를 돌려준다. */
export function packageTextProblem(b: { name?: unknown; description?: unknown; imageUrl?: unknown }): string | null {
  if (b.name !== undefined && (typeof b.name !== "string" || !b.name.trim() || b.name.length > 191)) return "패키지명은 1~191자로 입력해 주세요.";
  if (b.description !== undefined && b.description !== null && (typeof b.description !== "string" || b.description.length > 20_000)) return "설명이 너무 길어요.";
  if (b.imageUrl !== undefined && b.imageUrl !== null && (typeof b.imageUrl !== "string" || b.imageUrl.length > 191)) return "이미지 주소가 올바르지 않아요. 이미지를 다시 올려 주세요.";
  return null;
}

/** 구성 상품 확인 — 등록과 수정이 같은 규칙을 쓴다. */
export async function readPackageItems(raw: unknown): Promise<{ items: PackageItemInput[] } | { error: string }> {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 50) return { error: "구성 상품은 2개 이상 50개 이하로 선택해 주세요." };
  const items: PackageItemInput[] = [];
  for (const it of raw) {
    const productId = it?.productId;
    const unitPrice = Number(it?.unitPrice ?? 0);
    const quantity = it?.quantity === undefined || it?.quantity === null ? 1 : Number(it.quantity);
    if (typeof productId !== "string" || !productId) return { error: "구성 상품 정보가 올바르지 않습니다." };
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > PACKAGE_MAX_AMOUNT) return { error: "구성 상품 단가를 확인해 주세요." };
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) return { error: "구성 상품 수량은 1~999개로 입력해 주세요." };
    items.push({ productId, unitPrice, quantity });
  }
  const ids = Array.from(new Set(items.map((i) => i.productId)));
  if (await prisma.product.count({ where: { id: { in: ids } } }) !== ids.length)
    return { error: "존재하지 않는 상품이 포함되어 있습니다. 구성 상품을 다시 선택해주세요." };
  return { items };
}
