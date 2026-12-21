import { prisma } from "@/lib/prisma";
import { normalizeShopSalesMode, SELLER_SHOP_ORDER_FORM_VISIBILITY_PREFIX, shopDisplayMode, showsOrderForm } from "@/lib/shopSalesMode";
import { setSettings } from "@/lib/settings";

type SellerLookup = { id: string } | { slug: string };

/**
 * 셀러샵 판매 방식을 DB 에서 읽는다 (서버 전용).
 *
 * 읽기에 실패하면(칸이 아직 없는 DB, prisma generate 전 등) 예전 화면 그대로인 BOTH 를 돌려준다.
 * 판매 방식 하나 때문에 셀러샵·주문서 전체가 멈추면 안 되므로 오류를 밖으로 던지지 않는다.
 */
let warned = false;

async function findShopSalesProfile(where: SellerLookup) {
  try {
    return await prisma.sellerProfile.findUnique({
      where,
      select: { id: true, shopSalesMode: true },
    });
  } catch (e: any) {
    if (!warned) {
      warned = true;
      console.warn("[shopSalesMode] 판매 방식을 읽지 못해 '둘 다'로 처리합니다:", e?.message || e);
    }
    return null;
  }
}

export async function getShopSalesMode(where: SellerLookup) {
  return normalizeShopSalesMode((await findShopSalesProfile(where))?.shopSalesMode);
}

export async function getShopOrderFormExposure(sellerId: string) {
  const setting = await prisma.setting.findUnique({
    where: { key: SELLER_SHOP_ORDER_FORM_VISIBILITY_PREFIX + sellerId },
    select: { value: true },
  });
  return setting?.value !== "false";
}

export async function setShopOrderFormExposure(sellerId: string, enabled: boolean) {
  await setSettings({ [SELLER_SHOP_ORDER_FORM_VISIBILITY_PREFIX + sellerId]: String(enabled) });
}

export async function getShopSalesPresentation(where: SellerLookup) {
  const seller = await findShopSalesProfile(where);
  const salesMode = normalizeShopSalesMode(seller?.shopSalesMode);
  const orderFormVisible = showsOrderForm(salesMode) && (!seller || await getShopOrderFormExposure(seller.id));
  // displayMode: 구매자 화면에 그릴 방식(주문서로 받기+노출 끔 → 상품 진열 화면)
  return { salesMode, orderFormVisible, displayMode: shopDisplayMode(salesMode, orderFormVisible) };
}
