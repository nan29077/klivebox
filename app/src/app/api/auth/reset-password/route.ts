import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";

// 강제 재설정 — 로그인된(임시 비밀번호) 사용자가 새 비밀번호를 설정한다.
// 현재 비밀번호 확인 없이(이미 세션 인증됨) 새 비밀번호로 교체하고 강제 재설정 플래그를 해제한다.
export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }

    const { newPassword } = (await req.json()) as { newPassword?: string };
    if (typeof newPassword !== "string" || newPassword.length < 8) {
      return NextResponse.json(
        { error: "새 비밀번호는 8자 이상이어야 합니다." },
        { status: 400 },
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { password: true, mustResetPassword: true },
    });
    if (!user?.password) {
      return NextResponse.json(
        { error: "소셜 로그인 계정은 비밀번호를 설정할 수 없습니다." },
        { status: 400 },
      );
    }

    // 임시 비밀번호로 로그인한 계정만 — 그 외에는 현재 비밀번호를 확인하는 변경 화면을 쓴다
    if (!user.mustResetPassword) {
      return NextResponse.json(
        { error: "비밀번호 변경은 내 정보 화면에서 현재 비밀번호를 확인한 뒤 할 수 있어요." },
        { status: 403 },
      );
    }

    // 임시 비밀번호와 동일한 값으로는 재설정 불가
    const isSame = await bcrypt.compare(newPassword, user.password);
    if (isSame) {
      return NextResponse.json(
        { error: "임시 비밀번호와 다른 새 비밀번호를 입력해주세요." },
        { status: 400 },
      );
    }

    const hashed = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: session.user.id },
      data: { password: hashed, mustResetPassword: false },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[reset-password] error", error);
    return NextResponse.json(
      { error: "비밀번호 재설정에 실패했습니다." },
      { status: 500 },
    );
  }
}
