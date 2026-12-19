import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logPayment } from "@/lib/paymentLog";
import { integrationNotReady } from "@/lib/integrations";
import { pointStatus } from "@/lib/live/pointDebt";
import { CHARGE_KIND, LIVE_POINT_CARD, cardQuote, isCardChargeReady, pointPayer, prepareCardCharge, safeReturnPath, validCardAmount } from "@/lib/live/pointCharge";

export const dynamic = "force-dynamic";

// 자체 송출 포인트 카드 충전(2026-12-20) — 1P = 1원, 부가세 10% 별도.
// GET  : 충전 창에 보여 줄 잔액·미납·카드 결제 가능 여부·최근 충전 기록
// POST { amount, returnPath } : 카드 결제 건(PENDING)을 만들고 결제창 주소를 돌려준다. 포인트는 결제 승인 뒤(result)에만 들어간다.
export async function GET() {
  const payer = await pointPayer(await auth());
  if (!payer) return NextResponse.json({ error: "자체 송출을 쓰는 계정만 충전할 수 있어요." }, { status: 403 });
  const [st, recent] = await Promise.all([
    pointStatus(payer.sellerId),
    prisma.livePointCharge.findMany({
      where: { sellerId: payer.walletId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, kind: true, reason: true, status: true, points: true, totalAmount: true, createdAt: true },
    }),
  ]);
  return NextResponse.json(
    {
      balance: st.balance, debt: st.debt, minStartPoints: st.minStartPoints, live: st.live,
      cardReady: isCardChargeReady(), min: LIVE_POINT_CARD.MIN, max: LIVE_POINT_CARD.MAX, presets: LIVE_POINT_CARD.PRESETS,
      openRequest: recent.some((r) => r.kind === CHARGE_KIND.REQUEST && r.status === "REQUESTED"),
      recent,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(req: NextRequest) {
  if (req.headers.get("sec-fetch-site") === "cross-site") return NextResponse.json({ error: "요청을 확인해 주세요." }, { status: 403 });
  const session = await auth();
  const payer = await pointPayer(session);
  if (!payer) return NextResponse.json({ error: "자체 송출을 쓰는 계정만 충전할 수 있어요." }, { status: 403 });
  if (!isCardChargeReady()) return integrationNotReady("seedpay", session?.user?.role);
  const body = await req.json().catch(() => null);
  const amount = Number(body?.amount);
  if (!validCardAmount(amount)) {
    return NextResponse.json({ error: `충전 금액은 ${LIVE_POINT_CARD.MIN.toLocaleString()}원 이상 ${LIVE_POINT_CARD.MAX.toLocaleString()}원 이하, 1,000원 단위로 입력해 주세요.` }, { status: 400 });
  }
  const charge = await prepareCardCharge(payer, amount, safeReturnPath(body?.returnPath));
  const q = cardQuote(amount);
  await logPayment({
    provider: "seedpay",
    stage: "prepare",
    status: "info",
    message: `자체 송출 포인트 충전 준비 chargeId=${charge.id} walletId=${payer.walletId} amount=${amount} total=${q.totalAmount} points=${q.points}`,
  });
  return NextResponse.json({ chargeId: charge.id, ...q, launchUrl: `/api/live-points/charge/launch?chargeId=${charge.id}` });
}
