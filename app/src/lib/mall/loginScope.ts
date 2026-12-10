// 폐쇄몰 로그인 범위 (2026-11-23)
// K 라이브 박스·K 브랜드몰: K 브랜드몰에는 캡틴(인플루언서)과 크루(구매자)만 로그인한다.
//   최고관리자·총판·파트너는 K 라이브 박스에서 K 라이브 박스·K 브랜드몰을 함께 관리하고, 브랜드사(바이어) 계정은 쓰지 않는다.
// K 라이브 박스·K 브랜드몰도 같은 규칙(2026-11-24): K 브랜드몰에는 캡틴·크루만 로그인하고,
//   최고관리자·총판·중간관리자·브랜드사는 K 라이브 박스에서 로그인해 K 브랜드몰까지 관리한다.
import type { PrismaClient } from "@/generated/prisma";
import { BRAND_ACCOUNTS_ENABLED, SELLER_UNIFIED } from "@/lib/accountLabels";
import { getMallAccount } from "./accounts";

export const MALL_LOGIN_LIMITED = true;
/** 브랜드사 계정이 있는 서비스인지(안내 문구용) */
export const MALL_HAS_BRAND_ACCOUNTS = BRAND_ACCOUNTS_ENABLED;

/** 이 계정이 폐쇄몰 화면에서 로그인할 수 있는지 */
export async function mallLoginAllowed(db: PrismaClient, user: { id: string; role: string }): Promise<boolean> {
  if (!MALL_LOGIN_LIMITED) return true;
  if (user.role === "BUYER") return true; // 크루(구매자)·셀러 가입 신청자
  if (user.role === "SELLER") {
    // 2026-11-24 셀러 통합: K 라이브 박스(K 라이브 박스) 셀러도 같은 아이디로 몰에서 셀러로 로그인한다
    if (SELLER_UNIFIED) return true;
    const acc = await getMallAccount(db, user.id);
    return acc?.type === "INFLUENCER"; // 셀러(인플루언서로 가입한 계정)
  }
  return false;
}
