import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ensureSellerIvsChannel, isIvsConfigured, revokeSellerIvsStreamKey } from "@/lib/ivs";
import { canIssueSellerStreamKey } from "@/lib/livePoints";

// POST { sellerId, enabled } : 셀러 자체 송출(IVS) 플랜 ON/OFF (최고관리자)
//  - ON : IVS 채널·스트림 키 준비 (실패해도 플랜은 켜지고 channelError 로 알려 준다 → 셀러 화면에서 재시도)
//  - OFF: 송출 중이면 끊고 스트림 키 삭제 (채널은 비용 이력 때문에 남긴다)
export async function POST(request: Request) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }
  const body = await request.json().catch(() => ({}));
  const sellerId = String(body?.sellerId || "");
  if (!sellerId) return NextResponse.json({ error: "라이브 셀러 ID가 필요합니다." }, { status: 400 });

  const seller = await prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { id: true, selfStreamEnabled: true, livePointBalance: true } });
  if (!seller) return NextResponse.json({ error: "라이브 셀러를 찾을 수 없습니다." }, { status: 404 });

  const enabled = typeof body?.enabled === "boolean" ? body.enabled : !seller.selfStreamEnabled;
  await prisma.sellerProfile.update({
    where: { id: sellerId },
    data: { selfStreamEnabled: enabled, selfStreamEnabledAt: enabled ? new Date() : null },
  });
  // 포인트 계량은 플랜을 처음 켠 시각부터 이어 붙인다(이미 계량 중이면 그대로)
  if (enabled) {
    const t = new Date();
    t.setSeconds(0, 0);
    await prisma.sellerProfile.updateMany({ where: { id: sellerId, ivsMeteredUntil: null }, data: { ivsMeteredUntil: t } });
  }
  const hasPoints = enabled ? (await canIssueSellerStreamKey(sellerId)).ok : false;

  let channelError: string | null = null;
  if (isIvsConfigured()) {
    try {
      // 스트림 키는 포인트가 있을 때만 발급한다(잔액 0 이면 지급 시 자동 발급)
      if (enabled) {
        if (hasPoints) await ensureSellerIvsChannel(sellerId);
        else channelError = "포인트 잔액이 시작 최소 잔액보다 적어 스트림 키는 아직 발급하지 않았습니다. 자체 송출 비용 화면에서 포인트를 지급하면 자동으로 발급됩니다.";
      } else await revokeSellerIvsStreamKey(sellerId);
    } catch (e: any) {
      channelError = String(e?.message || e);
    }
  } else {
    channelError = "서버에 AWS 자격증명이 없어 IVS 채널은 만들지 못했습니다. 설정 후 셀러 라이브 화면에서 자동으로 준비됩니다.";
  }
  return NextResponse.json({ success: true, selfStreamEnabled: enabled, channelError });
}
