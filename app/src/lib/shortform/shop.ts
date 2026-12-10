import "server-only";
// 셀러샵 숏폼 탭 데이터 — 스위치가 꺼져 있거나 숏폼 테이블이 없으면 빈 목록(셀러샵은 그대로 동작).
import { getSellerShortformSetting, listShopShortForms, type ShortFormCard } from "./server";

export async function loadShopShortForms(sellerId: string): Promise<ShortFormCard[]> {
  try {
    const setting = await getSellerShortformSetting(sellerId);
    if (!setting.tabEnabled) return [];
    return await listShopShortForms(sellerId);
  } catch {
    return [];
  }
}
