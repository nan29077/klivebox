import { NextRequest, NextResponse } from "next/server";
import { integrationMessage, integrationNotReady } from "@/lib/integrations";
import { hotCached } from "@/lib/hotCache";
import { AppStreamBusy, hasActiveLease } from "@/lib/klive/active";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { ensureSellerIvsChannel, getIvsStreamState, isIvsConfigured, ivsIngestUrl, rotateSellerIvsStreamKey } from "@/lib/ivs";
import { getIvsRates } from "@/lib/ivsUsage";
import { effectiveMarginPct, pointsPerHourGuide } from "@/lib/ivsRatesShared";
import { canIssueSellerStreamKey, walletBalance } from "@/lib/livePoints";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { dismissNewKeyNotice, readPointAlert } from "@/lib/live/pointAlerts";
import { debtBlockMessage, debtOf, pointStatus, requestCharge } from "@/lib/live/pointDebt";

function keyBlockedMessage(r: { balance: number; pending: number; minStartPoints: number }) {
  if (debtOf(r.balance)) return debtBlockMessage(debtOf(r.balance), r.minStartPoints);
  const pendingNote = r.pending > 0 ? `, 정산 대기 중인 사용분 약 ${Math.ceil(r.pending).toLocaleString()}P` : "";
  return `포인트가 부족해 스트림 키를 발급하지 않았습니다. (잔액 ${Math.floor(r.balance).toLocaleString()}P${pendingNote} / 최소 ${r.minStartPoints.toLocaleString()}P 필요) 포인트를 충전하면 자동으로 발급됩니다.`;
}

export const dynamic = "force-dynamic";

// 셀러 자체 송출(IVS) 정보.
// GET  : 송출 서버/스트림 키/재생 URL + 포인트 잔액·예상 차감·최근 내역 + 지금 송출 신호가 들어오는지(?state=1)
// POST : { action: "rotate_key" } 스트림 키 재발급
// 스트림 키는 포인트 잔액이 있을 때만 발급한다(잔액이 바닥나면 계량 크론이 회수, 충전하면 다시 발급).
// 마진·원가는 셀러에게 보여 주지 않는다 — 안내는 마진이 포함된 최종 포인트만.
async function requireSeller() {
  const session = await auth();
  if (await influencerApiBlock(session)) return { error: NextResponse.json({ error: "셀러 승인 후 이용할 수 있어요." }, { status: 403 }), seller: null };
  if (!session) return { error: NextResponse.json({ error: "인증 필요" }, { status: 401 }), seller: null };
  if (session.user?.role !== "SELLER") return { error: NextResponse.json({ error: "라이브 셀러만 접근 가능" }, { status: 403 }), seller: null };
  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session.user!.id },
    select: {
      id: true, userId: true, selfStreamEnabled: true, ivsChannelArn: true, ivsIngestEndpoint: true, ivsPlaybackUrl: true, ivsStreamKey: true,
      livePointBalance: true, livePointMarginPct: true,
    },
  });
  if (!seller) return { error: NextResponse.json({ error: "라이브 셀러 프로필 없음" }, { status: 404 }), seller: null };
  return { error: null, seller };
}

export async function GET(req: NextRequest) {
  const { error, seller } = await requireSeller();
  if (error) return error;
  const configured = isIvsConfigured();
  const base = {
    // 2026-12-15 자체 송출은 모든 라이브 셀러에게 열려 있다(본사 스위치 없음). 쓸 수 있는지는 포인트 잔액으로만 판단한다.
    configured, enabled: true,
    channel: null as null | { ingestUrl: string; streamKey: string; playbackUrl: string },
    channelError: null as string | null, stream: null as any, points: null as any,
  };

  const [rates, recent] = await Promise.all([
    getIvsRates(),
    prisma.livePointLedger.findMany({
      where: { sellerId: seller!.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, type: true, amount: true, balanceAfter: true, periodStart: true, periodEnd: true, liveStreamId: true, inputSeconds: true, deliveredSeconds: true, createdAt: true },
    }),
  ]);
  // 2026-12-08 채널 방송실은 채널 지갑(방송실 1) 잔액을 보여 준다
  const balance = await walletBalance(seller!.id);
  const marginPct = effectiveMarginPct(seller!.livePointMarginPct == null ? null : Number(seller!.livePointMarginPct), rates);
  const points = {
    balance,
    // 포인트 알림 상태(2026-12-16): 새 키 발급 안내·남은 송출 시간 경고
    alert: await readPointAlert(seller!.id).catch(() => null),
    minStartPoints: rates.minStartPoints,
    guide: pointsPerHourGuide(rates, marginPct),
    recent: recent.map((r) => ({ ...r, amount: Number(r.amount), balanceAfter: Number(r.balanceAfter) })),
    // 2026-12-19 미납·남은 방송 가능 시간(방송실 관리 화면 전용, 시청 화면에는 내보내지 않는다)
    status: await pointStatus(seller!.id).catch(() => null),
  };
  const appActive = await hasActiveLease(prisma, seller!.id);
  const withPoints = { ...base, points, appActive };
  if (!configured) return NextResponse.json({ ...withPoints, channelError: integrationMessage("ivs", "seller"), integration: "NOT_READY" });

  let channel = seller!.ivsChannelArn && seller!.ivsIngestEndpoint && seller!.ivsPlaybackUrl && seller!.ivsStreamKey
    ? { ingestUrl: ivsIngestUrl(seller!.ivsIngestEndpoint), streamKey: seller!.ivsStreamKey, playbackUrl: seller!.ivsPlaybackUrl, channelArn: seller!.ivsChannelArn }
    : null;
  if (!channel) {
    const issuable = await canIssueSellerStreamKey(seller!.id, { rates });
    if (!issuable.ok) {
      return NextResponse.json({ ...withPoints, channelError: keyBlockedMessage(issuable) });
    }
    // 채널·키가 없으면(처음 쓰는 셀러, 충전 직후 등) 여기서 준비한다
    try {
      const c = await ensureSellerIvsChannel(seller!.id);
      channel = { ingestUrl: c.ingestUrl, streamKey: c.streamKey, playbackUrl: c.playbackUrl, channelArn: c.channelArn };
    } catch (e: any) {
      return NextResponse.json({ ...withPoints, channelError: `IVS 채널 준비 실패: ${e?.message || e}` });
    }
  }

  const wantState = new URL(req.url).searchParams.get("state") === "1";
  let stream = null;
  if (wantState) {
    // 방송실 화면이 10초마다 묻는다. 여러 화면이 열려 있어도 AWS 조회 한도를 넘지 않게 잠깐 함께 쓴다(2026-12-22)
    const arn = channel.channelArn;
    stream = await hotCached("ivs-state:" + arn, 4000, () => getIvsStreamState(arn)).catch((e: any) => ({ live: false, error: String(e?.message || e) }));
  }
  const { channelArn: _arn, ...channelPublic } = channel;
  if (appActive) channelPublic.streamKey = "";
  return NextResponse.json({ ...withPoints, channel: channelPublic, stream });
}

export async function POST(req: NextRequest) {
  const { error, seller } = await requireSeller();
  if (error) return error;
  const body = await req.json().catch(() => ({}));
  // 2026-12-19 [충전 요청] — 계좌 입금 충전을 본사에 요청한다(카드 결제는 /api/live-points/charge)
  if (body?.action === "charge_request") {
    const r = await requestCharge(seller!.id, body.kind === "debt" ? "debt" : "charge", seller!.userId);
    return NextResponse.json({ ...r, message: r.again ? "이미 충전 요청을 보냈어요. 본사에서 확인하고 있어요." : "본사에 충전 요청을 보냈어요. 입금 안내를 받으면 결제해 주세요." });
  }
  if (body?.action === "dismiss_new_key") {
    await dismissNewKeyNotice(seller!.id);
    return NextResponse.json({ ok: true });
  }
  if (body?.action === "rotate_key") {
    if (!isIvsConfigured()) return integrationNotReady("ivs", "SELLER");
    const issuable = await canIssueSellerStreamKey(seller!.id);
    if (!issuable.ok) return NextResponse.json({ error: keyBlockedMessage(issuable) }, { status: 402 });
    try {
      const c = await rotateSellerIvsStreamKey(seller!.id);
      // 진행 중·예정 라이브에 저장된 키도 새 키로 맞춘다
      await prisma.liveStream.updateMany({
        where: { sellerId: seller!.id, platform: "IVS", status: { in: ["SCHEDULED", "LIVE"] } },
        data: { streamKey: c.streamKey, rtmpUrl: c.ingestUrl },
      });
      return NextResponse.json({ ok: true, channel: { ingestUrl: c.ingestUrl, streamKey: c.streamKey, playbackUrl: c.playbackUrl } });
    } catch (e: any) {
      if (e instanceof AppStreamBusy) return NextResponse.json({ error: e.message }, { status: 409 });
      return NextResponse.json({ error: `스트림 키 재발급 실패: ${e?.message || e}` }, { status: 500 });
    }
  }
  return NextResponse.json({ error: "알 수 없는 action" }, { status: 400 });
}
