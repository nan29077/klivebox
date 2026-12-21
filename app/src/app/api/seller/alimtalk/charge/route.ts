import { NextResponse } from "next/server";
import { studioAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { getAlimtalkPricePerMsg } from "@/lib/settings";
import { logPayment } from "@/lib/paymentLog";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { isAligoConfigured } from "@/lib/aligo";
import { integrationNotReady } from "@/lib/integrations";

export const dynamic = "force-dynamic";

const MIN_AMOUNT = 50000;
const MAX_AMOUNT = 10_000_000;

// 알림톡 크레딧 충전 준비(prepare).
// PENDING 상태의 충전 건을 만들고 SeedPay 결제창 launch URL을 돌려준다.
// 실제 크레딧 반영은 결제 승인 콜백(charge/result)에서만 이뤄진다.
// 크레딧 환산 단가는 최고관리자 설정값(alimtalk.pricePerMsg)을 준비 시점에 스냅샷한다.
export async function POST(request: Request) {
  const session = await auth();
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const user = await prisma.user.findUnique({
    where: { email: session.user.email! },
    include: { sellerProfile: true },
  });
  if (!user?.sellerProfile) return NextResponse.json({ error: "Seller not found" }, { status: 404 });

  // 2026-12-07: 알림톡 발송 연결(알리고)이 안 된 서버에서는 충전을 받지 않는다(충전해도 보낼 수 없음).
  if (!isAligoConfigured()) return integrationNotReady("alimtalk", session.user.role);

  const body = await request.json().catch(() => null);
  const amount = Number(body?.amount);
  if (!Number.isInteger(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) {
    return NextResponse.json(
      { error: "충전 금액은 50,000원 이상 10,000,000원 이하여야 합니다." },
      { status: 400 },
    );
  }

  const pricePerMsg = await getAlimtalkPricePerMsg();
  const vat = Math.round(amount * 0.1);
  const totalAmount = amount + vat;
  const credits = Math.floor(amount / pricePerMsg);
  if (credits <= 0) {
    return NextResponse.json({ error: "충전 건수가 0건이 되는 금액입니다." }, { status: 400 });
  }

  let account = await prisma.alimtalkAccount.findUnique({
    where: { sellerId: user.sellerProfile.id },
  });
  if (!account) {
    account = await prisma.alimtalkAccount.create({
      data: { sellerId: user.sellerProfile.id },
    });
  }

  const charge = await prisma.alimtalkCharge.create({
    data: {
      accountId: account.id,
      amount,
      vat,
      totalAmount,
      credits,
      payMethod: "card",
      payStatus: "PENDING",
    },
  });

  await logPayment({
    provider: "seedpay",
    stage: "prepare",
    status: "info",
    message: `알림톡 충전 준비 chargeId=${charge.id} sellerId=${user.sellerProfile.id} amount=${amount} credits=${credits} (단가 ${pricePerMsg}원)`,
  });

  return NextResponse.json({
    chargeId: charge.id,
    credits,
    totalAmount,
    pricePerMsg,
    launchUrl: `/api/seller/alimtalk/charge/launch?chargeId=${charge.id}${session.user.channelBack ? "&room=" + user.sellerProfile.id : ""}`,
  });
}
