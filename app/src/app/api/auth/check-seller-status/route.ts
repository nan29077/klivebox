import { reopenProfile } from "@/lib/sellerReviews";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import {
  LOGIN_LOCKED_MSG,
  loginLockKeys,
  loginLockRemaining,
  recordLoginFail,
} from "@/lib/loginLock";

export async function POST(request: Request) {
  try {
    const { email, password, reapplyId } = await request.json();

    if (
      !email ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      !password ||
      password.length > 256
    ) {
      return NextResponse.json({ sellerNotApproved: false });
    }
    // 로그인 잠금 안내 (2026-11-26) — 로그인 실패 후 화면이 이유를 보여 주도록
    // 로그인 실패 직후 호출되므로 같은 시도에 로그인 실패 횟수를 두 번 올리지 않는다.
    const keys = loginLockKeys(email, request);
    const reviewKeys = {
      account: "review:" + keys.account,
      ip: keys.ip ? "review:" + keys.ip : null,
    };
    const lockMs = Math.max(
      loginLockRemaining(keys),
      loginLockRemaining(reviewKeys),
    );
    if (lockMs > 0) {
      return NextResponse.json({
        sellerNotApproved: false,
        locked: true,
        lockMinutes: Math.ceil(lockMs / 60_000),
        message: LOGIN_LOCKED_MSG,
      });
    }

    const user = await prisma.user.findUnique({
      where: { email },
      include: { sellerProfile: true },
    });

    if (
      user?.isActive &&
      user.password &&
      user.role === "SELLER" &&
      user.sellerProfile &&
      !user.sellerProfile.isApproved
    ) {
      if (!(await bcrypt.compare(password, user.password))) {
        recordLoginFail(reviewKeys);
        return NextResponse.json({ sellerNotApproved: false });
      }
      const sellerId = user.sellerProfile.id;
      const hold = await prisma.sellerReview.findUnique({
        where: { heldSellerId: sellerId },
        select: { id: true, reason: true },
      });
      if (reapplyId) {
        if (!hold || hold.id !== reapplyId)
          return NextResponse.json(
            { error: "신청 상태가 변경되었습니다." },
            { status: 409 },
          );
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM users WHERE id=${user.id} FOR UPDATE`;
          const current = await tx.user.findFirst({
            where: {
              id: user.id,
              role: "SELLER",
              isActive: true,
              sellerProfile: { id: sellerId, isApproved: false },
            },
            select: { password: true },
          });
          if (!current || current.password !== user.password)
            throw new Error("상태 변경");
          await reopenProfile(tx, user.id, sellerId, hold.id);
        });
        return NextResponse.json({ reapplied: true });
      }
      return NextResponse.json(
        { sellerNotApproved: true, rejection: hold },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json({ sellerNotApproved: false });
  } catch {
    return NextResponse.json({ sellerNotApproved: false });
  }
}
