// 내 폐쇄몰 정보: 회원·포인트 내역·초대한 크루 수·적립 예정 포인트
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMember, getSessionUser, getViewer, mallDemo, mallErrorResponse } from "@/lib/mall/server";
import { demoMe } from "@/lib/mall/demo-my";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    if (await mallDemo()) return NextResponse.json(demoMe()); // 미리보기 예시
    // 셀러 계정은 가입 없이 셀러 본인 구매 회원으로 보여준다
    const member = (await getMember(user.id)) ?? (user.role === "SELLER" ? (await getViewer()).member : null);
    if (!member) return NextResponse.json({ member: null });
    const [ledger, invited, pendingPoints, cs] = await Promise.all([
      prisma.mallPointLedger.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.mallMember.count({ where: { inviterUserId: user.id } }),
      prisma.mallReward.aggregate({ where: { beneficiaryUserId: user.id, type: "CREW_POINT", status: "PENDING" }, _sum: { amount: true } }),
      prisma.mallCsRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 30, include: { order: { select: { orderNumber: true } } } }),
    ]);
    return NextResponse.json({
      member,
      invited,
      pendingPoints: Number(pendingPoints._sum.amount ?? 0),
      cs: cs.map((c) => ({ id: c.id, type: c.type, title: c.title, content: c.content, status: c.status, adminMemo: c.status === "DONE" || c.status === "REJECTED" ? c.adminMemo : null, orderNumber: c.order?.orderNumber ?? null, createdAt: c.createdAt })),
      ledger: ledger.map((l) => ({ id: l.id, delta: Number(l.delta), balanceAfter: Number(l.balanceAfter), reason: l.reason, memo: l.memo, createdAt: l.createdAt })),
    });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
