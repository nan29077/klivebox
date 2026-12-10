// 파트너 상품 노출 범위 (2026-11-26, K 라이브 박스)
//  - 파트너(MCN·창고지기)가 등록한 상품(product.middleAdminId)은 그 파트너 소속 셀러에게만 보이고 신청·판매할 수 있다.
//  - 일반 셀러·손님 공개 목록(브랜드 상품·검색)에는 나오지 않는다. 상품 상세 주소는 셀러샵 판매를 위해 그대로 열린다.
//  - K 라이브 박스 폴더에는 이 파일이 없다(기존 동작 유지).
import { PARTNER_ENABLED, PARTNER_PRODUCTS_PRIVATE } from "@/lib/accountLabels";

export const PARTNER_PRIVATE = PARTNER_ENABLED && PARTNER_PRODUCTS_PRIVATE;

/** where 에 조건을 AND 로 덧붙인다(기존 OR·AND 와 겹치지 않게) */
function andWhere<T extends Record<string, any>>(where: T, cond: Record<string, any>): T {
  const prev = where.AND ? (Array.isArray(where.AND) ? where.AND : [where.AND]) : [];
  return { ...where, AND: [...prev, cond] };
}

/** 공개 목록(손님·일반 셀러용): 파트너 상품 제외 */
export function publicProductScope<T extends Record<string, any>>(where: T): T {
  return PARTNER_PRIVATE ? andWhere(where, { middleAdminId: null }) : where;
}

/** 셀러용 목록: 일반(K 라이브 박스) 상품 + 내 소속 파트너 상품만 */
export function sellerProductScope<T extends Record<string, any>>(where: T, sellerMiddleAdminId: string | null | undefined): T {
  if (!PARTNER_PRIVATE) return where;
  return andWhere(where, sellerMiddleAdminId ? { OR: [{ middleAdminId: null }, { middleAdminId: sellerMiddleAdminId }] } : { middleAdminId: null });
}

/** 셀러가 이 상품을 신청·판매할 수 있는지(파트너 상품이면 소속 셀러만) */
export function sellerCanUseProduct(product: { middleAdminId?: string | null }, sellerMiddleAdminId: string | null | undefined): boolean {
  if (!PARTNER_PRIVATE || !product.middleAdminId) return true;
  return !!sellerMiddleAdminId && product.middleAdminId === sellerMiddleAdminId;
}
