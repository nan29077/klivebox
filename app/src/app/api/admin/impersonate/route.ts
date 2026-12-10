import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { signImpersonationToken } from "@/lib/impersonation";
import { roleHome } from "@/lib/roleHome";
import { isInfluencerOnly } from "@/lib/kliveboxGuard";

export const dynamic = "force-dynamic";

// 최고관리자 전용: 대상 회원 계정으로 임시 로그인하기 위한 단기 토큰 발급.
export async function POST(req: NextRequest) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN" || !session.user.id) {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  const { userId } = (await req.json().catch(() => null)) ?? {};
  if (!userId || typeof userId !== "string") {
    return NextResponse.json({ error: "대상 회원이 올바르지 않습니다." }, { status: 400 });
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, isActive: true, role: true },
  });
  if (!target || !target.isActive) {
    return NextResponse.json({ error: "대상 회원을 찾을 수 없거나 비활성 상태입니다." }, { status: 404 });
  }

  // 2026-12-07: 다른 최고관리자 계정으로는 임시 로그인하지 않는다(관리자끼리 권한·OTP 우회 방지)
  if (target.role === "SUPER_ADMIN") {
    return NextResponse.json({ error: "최고관리자 계정으로는 임시 로그인할 수 없어요." }, { status: 403 });
  }

  let destination = roleHome(target.role).href;
  if (target.role === "BUYER") {
    const [agency, mallMember] = await Promise.all([
      prisma.kliveboxAgencyAccount.findUnique({ where: { userId }, select: { userId: true } }).catch(() => null),
      prisma.mallMember.findUnique({ where: { userId }, select: { userId: true } }).catch(() => null),
    ]);
    destination = agency ? "/agency" : mallMember ? "/mall/my" : destination;
  } else if (target.role === "SELLER" && await isInfluencerOnly(userId)) {
    destination = "/seller/mall";
  }

  const token = signImpersonationToken(target.id, session.user.id);
  return NextResponse.json({ token, role: target.role, destination }, { headers: { "Cache-Control": "no-store" } });
}
