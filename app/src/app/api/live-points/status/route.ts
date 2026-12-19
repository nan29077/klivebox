import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { liveChannelReady, requireHost } from "@/lib/liveChannel";
import { pointStatus, requestCharge, walletLive } from "@/lib/live/pointDebt";

export const dynamic = "force-dynamic";

// 자체 송출 포인트 미납·남은 시간(2026-12-19) — 대시보드 빨간 안내용.
//  · 라이브 셀러(방송실 포함): 자기 지갑
//  · 파트너·에이전시 대표: 채널 지갑(방송실 1). 채널이 없으면 null
// POST { action: "charge_request", kind: "charge" | "debt" } — 본사에 충전·결제 요청 알림
async function target(): Promise<{ sellerId: string; host: boolean } | null> {
  const session = await auth();
  const user = session?.user;
  if (!user?.id) return null;
  if (user.role === "SELLER") {
    const s = await prisma.sellerProfile.findUnique({ where: { userId: user.id }, select: { id: true, isApproved: true, groupStore: { select: { sellerId: true } } } });
    return s?.isApproved && !s.groupStore ? { sellerId: s.id, host: false } : null;
  }
  if (user.role !== "MIDDLE_ADMIN" && user.role !== "BUYER") return null;
  if (!(await liveChannelReady())) return null;
  const host = await requireHost(session).catch(() => null);
  if (!host) return null;
  const root = await prisma.kliveboxLiveChannelSlot.findFirst({ where: { hostType: host.hostType, hostId: host.hostId, slotNo: 1 }, select: { sellerId: true } }).catch(() => null);
  return root ? { sellerId: root.sellerId, host: true } : null;
}

export async function GET() {
  const t = await target();
  if (!t) return NextResponse.json({ status: null }, { headers: { "Cache-Control": "private, no-store" } });
  const status = await pointStatus(t.sellerId);
  // 채널 대표 화면은 방송실 중 하나라도 방송 중인지로 본다
  if (t.host) status.live = await walletLive(t.sellerId);
  return NextResponse.json({ status, host: t.host }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  if (req.headers.get("sec-fetch-site") === "cross-site") return NextResponse.json({ error: "요청을 확인해 주세요." }, { status: 403 });
  const t = await target();
  if (!t) return NextResponse.json({ error: "자체 송출을 쓰는 계정만 요청할 수 있어요." }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  if (body?.action !== "charge_request") return NextResponse.json({ error: "지원하지 않는 요청입니다." }, { status: 400 });
  const r = await requestCharge(t.sellerId, body.kind === "debt" ? "debt" : "charge");
  return NextResponse.json({ ...r, message: r.again ? "이미 충전 요청을 보냈어요. 본사에서 확인하고 있어요." : "본사에 충전 요청을 보냈어요. 입금 안내를 받으면 결제해 주세요." });
}
