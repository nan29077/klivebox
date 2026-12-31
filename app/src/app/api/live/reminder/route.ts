import { transactionWithRetry } from "@/lib/txRetry";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function PUT(req: NextRequest) {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 });
  const { liveId, enabled } = await req.json().catch(() => null) ?? {};
  if (typeof liveId !== "string" || !liveId || typeof enabled !== "boolean") {
    return NextResponse.json({ error: "방송과 신청 상태를 확인해 주세요." }, { status: 400 });
  }
  const buyer = await prisma.buyerProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!buyer) return NextResponse.json({ error: "구매자 계정에서 예약할 수 있어요." }, { status: 403 });
  return transactionWithRetry(prisma, async tx => {
    // 시작 처리와 같은 행을 잠가 발송 대상 확정 뒤에 신청 성공으로 표시하지 않는다.
    const [live] = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM live_streams WHERE id = ${liveId} FOR UPDATE`;
    if (live?.status !== "SCHEDULED") {
      return NextResponse.json({ error: "예약 중인 방송만 알림을 변경할 수 있어요." }, { status: 409 });
    }
    const key = { liveStreamId: liveId, buyerId: buyer.id };
    await tx.liveReminder.upsert({
      where: { liveStreamId_buyerId: key }, create: { ...key, enabled }, update: { enabled },
    });
    return NextResponse.json({ enabled });
  });
}
