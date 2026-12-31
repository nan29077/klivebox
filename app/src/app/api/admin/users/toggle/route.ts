import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { forgetAccountState } from "@/lib/sessionGuard";

// Toggle user active status
export async function POST(request: Request) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  const { userId, isActive } = await request.json();
  if (!userId || isActive === undefined) {
    return NextResponse.json({ error: "필수 정보가 누락되었습니다." }, { status: 400 });
  }
  // 2026-12-03: 정지하면 로그인돼 있던 화면도 바로 막히므로, 본인 계정을 실수로 정지하지 못하게 한다
  if (isActive === false && userId === session.user.id) {
    return NextResponse.json({ error: "본인 계정은 정지할 수 없습니다." }, { status: 400 });
  }

  // 2026-11-26 응답에 비밀번호(암호화 값) 등 계정 전체를 싣지 않는다
  const user = await prisma.user.update({
    where: { id: userId },
    data: { isActive },
    select: { id: true, isActive: true },
  }).catch((e) => { if (e?.code === "P2025") return null; throw e; });
  if (!user) return NextResponse.json({ error: "회원을 찾을 수 없습니다." }, { status: 404 });

  // 2026-12-03: 정지·해제를 로그인 상태 확인에 바로 반영(lib/sessionGuard.ts)
  forgetAccountState(userId);

  return NextResponse.json({ success: true, user });
}
