import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { joinMall, lookupCode, MallError } from "@/lib/mall/core";
import { clearPhoneVerification, hasSocialAccount, maskMobile, resolveJoinPhone } from "@/lib/mall/phone";
import { getMallRates, getMember, getSessionUser, mallErrorResponse, mallReady } from "@/lib/mall/server";
import { kstMonthDay, subscriptionMismatchForCode } from "@/lib/mall/subscriptionMatch";

export const dynamic = "force-dynamic";

// GET /api/mall/join?code= — 코드 미리 확인(가입 전 어떤 혜택인지 보여주기)
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code") ?? "";
  try {
    if (!(await mallReady())) {
      const rates = await getMallRates();
      return NextResponse.json({ kind: "DEMO", discountRate: rates.captainDiscountRate, message: "미리보기 모드입니다. 개발 DB 연결 후 실제 코드를 확인합니다." });
    }
    const found = await lookupCode(prisma, code);
    if (found.kind === "INVALID") return NextResponse.json({ kind: "INVALID", error: found.reason }, { status: 404 });
    // 2차 추천(회원 초대 코드) — '2차 추천 적립' 스위치가 켜져 있을 때만 여기로 온다
    if (found.kind === "CREW") return NextResponse.json({ kind: "SELLER", shopName: "회원 추천", discountRate: found.discountRate });
    return NextResponse.json({
      kind: "SELLER",
      shopName: found.shopName,
      discountRate: found.discountRate,
      // 1인 전용 초대: 받은 번호 일부만 보여 준다(어느 번호로 확인해야 하는지 안내)
      ...(found.personalPhone ? { personal: true, phoneHint: maskMobile(found.personalPhone) } : {}),
    });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

// POST /api/mall/join { code } — 로그인 회원을 폐쇄몰 회원으로 등록(소속 확정)
// 확인된 전화번호가 없으면 428 { needPhone: true } → 화면이 문자 인증을 받은 뒤 다시 부른다.
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const code = typeof body.code === "string" ? body.code : "";
    // 2026-11-28 구독한 셀러(A)와 다른 셀러(B)의 쿠폰이면 바로 쓰지 않는다 — 회원이 B로 구독을 바꾼 뒤에만(30일 규칙 그대로)
    const mismatch = code ? await subscriptionMismatchForCode(prisma, user.id, code) : null;
    if (mismatch)
      return NextResponse.json(
        {
          mismatch,
          error: mismatch.canChangeNow
            ? `지금 구독 중인 셀러는 ${mismatch.current.shopName}예요. 이 쿠폰은 ${mismatch.target.shopName} 셀러의 쿠폰이라, ${mismatch.target.shopName} 셀러로 구독을 바꾼 뒤 쓸 수 있어요.`
            : `지금 구독 중인 셀러는 ${mismatch.current.shopName}예요. 구독은 ${kstMonthDay(mismatch.canChangeAt)}부터 바꿀 수 있어요.`,
        },
        { status: 409 },
      );
    const phone = await resolveJoinPhone(user.id);
    try {
      await joinMall(prisma, user.id, code || null, phone);
    } catch (e) {
      if (e instanceof MallError && e.message === "PHONE_REQUIRED")
        return NextResponse.json(
          { needPhone: true, socialLinked: await hasSocialAccount(user.id), error: "몰 회원 등록을 위해 휴대폰 번호를 한 번 확인해 주세요." },
          { status: 428 },
        );
      throw e;
    }
    if (phone?.source === "SMS") await clearPhoneVerification(user.id);
    return NextResponse.json({ member: await getMember(user.id) });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
