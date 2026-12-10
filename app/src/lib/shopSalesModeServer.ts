import { prisma } from "@/lib/prisma";
import { normalizeShopSalesMode, SHOP_SALES_MODE, type ShopSalesMode } from "@/lib/shopSalesMode";

/**
 * 셀러샵 판매 방식을 DB 에서 읽는다 (서버 전용).
 *
 * 읽기에 실패하면(칸이 아직 없는 DB, prisma generate 전 등) 예전 화면 그대로인 BOTH 를 돌려준다.
 * 판매 방식 하나 때문에 셀러샵·주문서 전체가 멈추면 안 되므로 오류를 밖으로 던지지 않는다.
 */
let warned = false;

export async function getShopSalesMode(
  where: { id: string } | { slug: string },
): Promise<ShopSalesMode> {
  try {
    const row = await prisma.sellerProfile.findUnique({
      where,
      // prisma generate 전에도 타입 검사가 통과하도록 as any — 실제 칸 이름은 schema.prisma 의 shopSalesMode
      select: { shopSalesMode: true } as any,
    });
    return normalizeShopSalesMode((row as any)?.shopSalesMode);
  } catch (e: any) {
    if (!warned) {
      warned = true;
      console.warn("[shopSalesMode] 판매 방식을 읽지 못해 '둘 다'로 처리합니다:", e?.message || e);
    }
    return SHOP_SALES_MODE.BOTH;
  }
}
