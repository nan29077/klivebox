// 셀러가 데려온 몰 회원 — 목록·회원가 해제/복구(⑤). 이름·번호는 일부만 보여 준다.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { MallError, setMemberBenefit } from "@/lib/mall/core";
import { mallDemo, mallErrorResponse, requireSeller } from "@/lib/mall/server";

export const dynamic = "force-dynamic";

const maskName = (s: string | null | undefined) => {
  const v = (s ?? "").trim();
  if (!v) return "회원";
  return v.length <= 1 ? v + "*" : v[0] + "*".repeat(Math.max(1, v.length - 2)) + (v.length > 2 ? v[v.length - 1] : "");
};
const maskPhone = (p: string | null) => (p ? p.replace(/^(\d{3})(\d+)(\d{4})$/, "$1-****-$3") : null);

export async function GET(req: NextRequest) {
  try {
    const { user, seller } = await requireSeller();
    if (await mallDemo()) return NextResponse.json({ demo: true, total: 0, members: [] });
    const page = Math.max(1, Number(req.nextUrl.searchParams.get("page")) || 1);
    const take = 30;
    const where = { captainSellerId: seller.id, entryType: "SELLER" as const };
    const [total, rows] = await Promise.all([
      prisma.mallMember.count({ where }),
      prisma.mallMember.findMany({ where, orderBy: { joinedAt: "desc" }, skip: (page - 1) * take, take }),
    ]);
    const [users, codes] = await Promise.all([
      prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, name: true } }),
      prisma.mallSellerCode.findMany({ where: { id: { in: rows.map((r) => r.sellerCodeId).filter(Boolean) as string[] } }, select: { id: true, code: true, name: true } }),
    ]);
    const um = new Map(users.map((u) => [u.id, u.name]));
    const cm = new Map(codes.map((c) => [c.id, c]));
    return NextResponse.json({
      total, page, take,
      members: rows.map((m) => ({
        userId: m.userId,
        name: maskName(um.get(m.userId)),
        phone: maskPhone(m.phone),
        code: m.sellerCodeId ? cm.get(m.sellerCodeId) ?? null : null,
        joinedAt: m.joinedAt,
        benefitRevokedAt: m.benefitRevokedAt,
        benefitRevokeReason: m.benefitRevokeReason,
        // 관리자(다른 사람)가 해제한 경우 셀러는 복구할 수 없다
        revokedByOther: !!m.benefitRevokedAt && !!m.benefitRevokedBy && m.benefitRevokedBy !== user.id,
      })),
    });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

// POST { userId, action: "revoke" | "restore", reason? }
export async function POST(req: NextRequest) {
  try {
    const { user, seller } = await requireSeller();
    if (await mallDemo()) throw new MallError("미리보기에서는 바꿀 수 없어요.", 409);
    const b = await req.json().catch(() => ({}));
    if (b?.action !== "revoke" && b?.action !== "restore") throw new MallError("요청이 올바르지 않아요.");
    await setMemberBenefit(prisma, { memberUserId: String(b.userId ?? ""), actorUserId: user.id, revoke: b.action === "revoke", reason: typeof b.reason === "string" ? b.reason : null, sellerId: seller.id });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
