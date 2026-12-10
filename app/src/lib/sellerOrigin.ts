// 셀러 가입처 구분 (2026-11-26, K 라이브 박스 관리자 화면 전용)
//  - 라이브 셀러 = K 라이브 박스(본 사이트)에서 가입한 셀러
//  - 인플루언서 셀러 = K 브랜드몰(몰)에서 가입한 셀러 (몰 가입 승인 시 mall_account_profiles.type = INFLUENCER)
//  가입처 기준이라 K 브랜드몰 셀러가 K 라이브 박스 이용 승인을 받아도 인플루언서 셀러로 남는다.
//  외부(손님·셀러 화면)에서는 둘 다 '셀러'로만 보인다 — 이 구분은 최고관리자 화면에서만 쓴다.
import { prisma } from "@/lib/prisma";
import { accountTablesReady } from "@/lib/mall/accounts";
import { listAgencies, sellerTagMap } from "@/lib/agency";

type Db = any;
export type SellerOrigin = "KLIVEBOX" | "BRANDMALL";
export type SellerOriginInfo = { origin: SellerOrigin; kliveboxEnabled: boolean; agencyId: string | null; agencyName: string | null };

export async function sellerOriginMap(db: Db = prisma, userIds: string[]): Promise<Map<string, SellerOriginInfo>> {
  const out = new Map<string, SellerOriginInfo>();
  if (!userIds.length) return out;
  const profs = (await accountTablesReady())
    ? await db.mallAccountProfile.findMany({ where: { userId: { in: userIds }, type: "INFLUENCER" }, select: { userId: true, kliveboxEnabled: true } }).catch(() => [])
    : [];
  const pm = new Map<string, any>(profs.map((p: any) => [p.userId, p]));
  const [tags, agencies] = await Promise.all([sellerTagMap(db, userIds).catch(() => new Map()), listAgencies(db).catch(() => [])]);
  const an = new Map<string, string>(agencies.map((a: any) => [a.id, a.name]));
  for (const id of userIds) {
    const p = pm.get(id);
    const t: any = tags.get(id);
    out.set(id, {
      origin: p ? "BRANDMALL" : "KLIVEBOX",
      kliveboxEnabled: p ? !!p.kliveboxEnabled : true,
      agencyId: t?.agencyId ?? null,
      agencyName: t?.agencyId ? an.get(t.agencyId) ?? null : null,
    });
  }
  return out;
}
