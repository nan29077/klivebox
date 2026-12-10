// K 라이브 박스 파트너(MCN·창고지기) ↔ 셀러 소속 연결 (2026-11-26)
//  - 파트너 코드: 파트너 계정의 소속 코드(mall_account_profiles.partnerCode)를 그대로 쓴다(새 DB 칸 없음).
//  - 셀러 소속: seller_profiles.middleAdminId(파트너 프로필 id) + users.managedByMiddleAdminId.
//  - 셀러는 파트너 소속과 에이전시 꼬리표를 함께 가질 수 있다.
import { prisma } from "@/lib/prisma";
import { PARTNER_ENABLED } from "@/lib/accountLabels";
import { accountTablesReady } from "@/lib/mall/accounts";

type Db = any;
export const normalizePartnerCode = (v: unknown) => (typeof v === "string" ? v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16) : "");

/** 파트너 코드 → 파트너(활성·승인된 파트너 계정만). 없으면 null */
export async function partnerByCode(db: Db, code: unknown): Promise<{ userId: string; middleAdminId: string; name: string } | null> {
  if (!PARTNER_ENABLED) return null;
  const c = normalizePartnerCode(code);
  if (!c || !(await accountTablesReady())) return null;
  const prof = await db.mallAccountProfile.findFirst({ where: { partnerCode: c, type: "PARTNER" }, select: { userId: true } });
  if (!prof) return null;
  const u = await db.user.findUnique({ where: { id: prof.userId }, select: { role: true, isActive: true, name: true } });
  if (!u || u.role !== "MIDDLE_ADMIN" || !u.isActive) return null;
  const ma = await db.middleAdminProfile.findUnique({ where: { userId: prof.userId }, select: { id: true, name: true, isActive: true, isApproved: true } });
  // 승인 전(직접 가입 신청 중)·쉬는 파트너의 코드는 쓸 수 없다 (2026-11-28)
  if (!ma || ma.isActive === false || ma.isApproved === false) return null;
  return { userId: prof.userId, middleAdminId: ma.id, name: ma.name || u.name || "" };
}

/** 파트너 본인의 파트너 코드(없으면 만들어 준다) */
export async function partnerCodeOf(db: Db, partnerUserId: string): Promise<string | null> {
  if (!PARTNER_ENABLED || !(await accountTablesReady())) return null;
  const { ensureProfile } = await import("@/lib/mall/network");
  const p = await ensureProfile(db, partnerUserId).catch(() => null);
  return p?.partnerCode ?? null;
}

/** 셀러의 소속 파트너 바꾸기/해제(최고관리자) — middleAdminId=null 이면 해제 */
export async function setSellerPartner(db: Db, sellerUserId: string, middleAdminId: string | null) {
  const sp = await db.sellerProfile.findUnique({ where: { userId: sellerUserId }, select: { id: true } });
  if (!sp) throw new Error("셀러를 찾을 수 없어요.");
  if (middleAdminId) {
    const ma = await db.middleAdminProfile.findUnique({ where: { id: middleAdminId }, select: { id: true } });
    if (!ma) throw new Error("파트너를 찾을 수 없어요.");
  }
  await db.sellerProfile.update({ where: { id: sp.id }, data: { middleAdminId } });
  await db.user.update({ where: { id: sellerUserId }, data: { managedByMiddleAdminId: middleAdminId } });
  return { ok: true };
}

/** 셀러의 소속 파트너 id(SellerProfile 기준). 파트너 기능이 꺼져 있으면 null */
export async function sellerPartnerId(db: Db = prisma, sellerProfileId: string): Promise<string | null> {
  if (!PARTNER_ENABLED) return null;
  const sp = await db.sellerProfile.findUnique({ where: { id: sellerProfileId }, select: { middleAdminId: true } });
  return sp?.middleAdminId ?? null;
}
