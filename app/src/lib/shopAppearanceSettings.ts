import { prisma } from "@/lib/prisma";
import { readPreviewSellerDesign } from "@/lib/izbeau/seller-preview-design";
import { normalizeShopImage, sellerShopMarginKey } from "@/lib/shopAppearance";

export async function getSellerShopMargin(sellerId: string) {
  const preview = await readPreviewSellerDesign("shop-margin", sellerId);
  if (preview !== null) return normalizeShopImage(preview) ?? null;
  const setting = await prisma.setting.findUnique({
    where: { key: sellerShopMarginKey(sellerId) },
    select: { value: true },
  });
  return normalizeShopImage(setting?.value) ?? null;
}
