import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

// GET: 계좌 정보 조회
// - ?sellerId=xxx (SellerProfile.id) 가 있으면 해당 셀러의 계좌 정보를 조회 (소셜주문서 표시용, 로그인 필요)
// - 파라미터가 없으면 로그인한 셀러 본인의 계좌 정보 조회 (설정 페이지용)
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const sellerId = searchParams.get("sellerId");

  if (sellerId) {
    // 셀러 계좌는 무통장입금에 쓰이는 개인정보다. 비로그인 상태에서
    // sellerId 를 바꿔가며 계좌를 긁어모으지 못하도록 로그인 세션을 요구한다.
    // (셀러샵/주문서에는 이미 닫을 수 없는 로그인 게이트가 걸려 있어 정상 흐름에는 영향이 없다.)
    const viewer = await auth();
    if (!viewer?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }

    const seller = await prisma.sellerProfile.findUnique({
      where: { id: sellerId },
      select: {
        user: { select: { bankName: true, bankAccount: true, bankHolder: true } },
      },
    });
    return NextResponse.json({
      bankName: seller?.user?.bankName ?? null,
      bankAccount: seller?.user?.bankAccount ?? null,
      bankHolder: seller?.user?.bankHolder ?? null,
    });
  }

  const session = await auth();
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session?.user?.id || session.user.role !== "SELLER") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { bankName: true, bankAccount: true, bankHolder: true },
  });

  return NextResponse.json({
    bankName: user?.bankName ?? null,
    bankAccount: user?.bankAccount ?? null,
    bankHolder: user?.bankHolder ?? null,
  });
}

// PATCH: 로그인한 셀러 본인의 계좌 정보 수정
export async function PATCH(request: Request) {
  const session = await auth();
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session?.user?.id || session.user.role !== "SELLER") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { bankName, bankAccount, bankHolder } = body || {};

    await prisma.user.update({
      where: { id: session.user.id },
      data: {
        bankName: bankName?.trim() || null,
        bankAccount: bankAccount?.trim() || null,
        bankHolder: bankHolder?.trim() || null,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Bank account update error:", error);
    return NextResponse.json({ error: "계좌 정보 수정에 실패했습니다." }, { status: 500 });
  }
}
