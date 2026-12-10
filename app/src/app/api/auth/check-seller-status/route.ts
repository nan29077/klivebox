import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { LOGIN_LOCKED_MSG, loginLockKeys, loginLockRemaining } from "@/lib/loginLock";

export async function POST(request: Request) {
  try {
    const { email } = await request.json();

    if (!email) {
      return NextResponse.json({ sellerNotApproved: false });
    }
    // 로그인 잠금 안내 (2026-11-26) — 로그인 실패 후 화면이 이유를 보여 주도록
    const lockMs = loginLockRemaining(loginLockKeys(String(email), request));
    if (lockMs > 0) {
      return NextResponse.json({ sellerNotApproved: false, locked: true, lockMinutes: Math.ceil(lockMs / 60_000), message: LOGIN_LOCKED_MSG });
    }

    const user = await prisma.user.findUnique({
      where: { email },
      include: { sellerProfile: true },
    });

    if (user && user.role === "SELLER" && user.sellerProfile && !user.sellerProfile.isApproved) {
      return NextResponse.json({ sellerNotApproved: true });
    }

    return NextResponse.json({ sellerNotApproved: false });
  } catch {
    return NextResponse.json({ sellerNotApproved: false });
  }
}
