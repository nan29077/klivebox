import { NextRequest, NextResponse } from "next/server";
import { clearKeyChange, pendingKeyChange } from "@/lib/live/pointAlerts";
import { prisma } from "@/lib/prisma";
import { collectLiveUsage, recordingPlaybackUrl } from "@/lib/ivsUsage";
import { IVS_PLATFORM } from "@/lib/ivsRatesShared";
import { startSimulcast } from "@/lib/simulcast";
import { watchSignalLost } from "@/lib/live/signalAlert";

export const dynamic = "force-dynamic";

// Amazon IVS → EventBridge → (API Destination) → 이 엔드포인트.
// EventBridge 규칙: source = aws.ivs, detail-type = "IVS Stream State Change" | "IVS Recording State Change"
// API Destination 의 헤더에 x-ivs-webhook-secret: <IVS_WEBHOOK_SECRET> 를 넣어 보호한다.
// 로컬 개발(외부에서 못 들어옴)에서는 셀러 송출 설정 화면의 폴링(/api/seller/live/ivs?state=1)으로 상태를 본다.
//
// 처리:
//  - Stream Start    → 셀러의 진행 중/예정 자체송출 라이브에 streamId·신호 시각 기록 (방송 시작/종료 자체는 셀러가 앱에서 누른다)
//  - Stream End      → 그 streamId 의 라이브가 이미 종료 상태면 사용량 집계
//  - Recording Start → 녹화 S3 prefix 만 먼저 저장(2026-12-20, 방송 중 돌려보기가 이 녹화를 재생한다)
//  - Recording End   → 녹화 S3 prefix 저장 + 다시보기 URL 연결 + 사용량 재집계(녹화 용량 반영)
export async function POST(req: NextRequest) {
  const secret = process.env.IVS_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "IVS_WEBHOOK_SECRET 미설정" }, { status: 503 });
  const provided = req.headers.get("x-ivs-webhook-secret") || req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (provided !== secret) return NextResponse.json({ error: "인증 실패" }, { status: 401 });

  const event = await req.json().catch(() => null);
  if (!event) return NextResponse.json({ error: "JSON 아님" }, { status: 400 });

  const detailType: string = event["detail-type"] || "";
  const detail = event.detail || {};
  const channelArn: string | undefined = Array.isArray(event.resources) ? event.resources[0] : undefined;
  if (!channelArn) return NextResponse.json({ ok: true, skipped: "채널 ARN 없음" });

  const seller = await prisma.sellerProfile.findFirst({ where: { ivsChannelArn: channelArn }, select: { id: true } });
  if (!seller) return NextResponse.json({ ok: true, skipped: "셀러 매칭 없음" });

  const streamId: string | null = detail.stream_id || null;
  if (!streamId) return NextResponse.json({ ok: true, skipped: "스트림 ID 없음" });
  const when = event.time ? new Date(event.time) : new Date();
  if (!Number.isFinite(when.getTime())) return NextResponse.json({ error: "잘못된 이벤트 시각" }, { status: 400 });
  const scope = { sellerId: seller.id, platform: IVS_PLATFORM };
  const key = { sellerId_streamId: { sellerId: seller.id, streamId } };
  const select = { id: true, status: true, ivsStreamId: true, ivsSignalAt: true } as const;
  const findByStreamId = async () => {
    const binding = await prisma.ivsStreamBinding.findUnique({ where: key });
    return binding
      ? prisma.liveStream.findFirst({ where: { ...scope, id: binding.liveStreamId }, select })
      : prisma.liveStream.findFirst({ where: { ...scope, ivsStreamId: streamId }, select });
  };

  if (detailType === "IVS Stream State Change") {
    const name: string = detail.event_name || "";
    if (name === "Stream Start") {
      // 2026-12-20 키가 바뀐 뒤 송출 신호가 들어왔다 = 새 키를 넣었다(예전 키는 지워져 신호가 못 들어온다) → 키 바뀜 안내 끝
      const changedAt = await pendingKeyChange(seller.id).catch(() => null);
      if (changedAt && when.getTime() >= changedAt - 1000) await clearKeyChange(seller.id).catch(() => {});
      const known = await findByStreamId();
      // AWS 이벤트 시각은 초 단위다. 이미 연결된 세션은 재전송돼도 다른 방송에 붙이지 않는다.
      const endOfSecond = new Date(Math.floor(when.getTime() / 1000) * 1000 + 999);
      const historical = known ?? await prisma.liveStream.findFirst({
        where: { ...scope, startedAt: { lte: endOfSecond }, OR: [{ status: "LIVE" }, { endedAt: { gte: when } }] },
        orderBy: { startedAt: "desc" }, select,
      });
      const upcoming = historical ? [] : await prisma.liveStream.findMany({
        where: { ...scope, status: "SCHEDULED", createdAt: { lte: endOfSecond } }, select, take: 2,
      });
      const live = historical ?? (upcoming.length === 1 ? upcoming[0] : null);
      if (!live) return NextResponse.json({ ok: true, skipped: "대상 라이브 미확정" });
      await prisma.$transaction(async tx => {
        // 배포 전에 연결된 기존 세션도 재연결 시 원래 방송으로 찾을 수 있게 보존한다.
        if (live.ivsStreamId && live.ivsStreamId !== streamId) {
          await tx.ivsStreamBinding.createMany({ skipDuplicates: true, data: {
            sellerId: seller.id, streamId: live.ivsStreamId, liveStreamId: live.id, signalAt: live.ivsSignalAt ?? when,
          } });
        }
        const binding = await tx.ivsStreamBinding.upsert({ where: key, update: {},
          create: { sellerId: seller.id, streamId, liveStreamId: live.id, signalAt: when },
        });
        await tx.liveStream.updateMany({ where: { id: binding.liveStreamId, OR: [{ ivsSignalAt: null }, { ivsSignalAt: { lte: binding.signalAt } }] },
          data: { ivsStreamId: streamId, ivsSignalAt: binding.signalAt } });
      });
      if (live.status === "LIVE") void startSimulcast(live.id);
      return NextResponse.json({ ok: true, liveId: live.id, event: name });
    }
    if (name === "Stream End") {
      const live = await findByStreamId();
      if (live?.status === "ENDED") {
        const r = await collectLiveUsage(live.id).catch((e) => ({ ok: false, reason: String(e?.message || e) }));
        return NextResponse.json({ ok: true, liveId: live.id, event: name, collected: r.ok });
      }
      // 방송 중인데 마지막 신호가 끝났다 → 잠시 뒤에도 끊겨 있으면 셀러에게 알린다(2026-12-22)
      if (live?.status === "LIVE" && live.ivsStreamId === streamId) watchSignalLost(live.id, streamId, channelArn);
      return NextResponse.json({ ok: true, event: name, skipped: "종료 전(셀러가 앱에서 종료하면 집계)" });
    }
    return NextResponse.json({ ok: true, event: name, skipped: "무시" });
  }

  if (detailType === "IVS Recording State Change") {
    const status: string = detail.recording_status || "";
    if (status === "Recording Start") {
      const prefix: string | null = detail.recording_s3_key_prefix || null;
      if (!prefix) return NextResponse.json({ ok: true, skipped: "녹화 경로 없음" });
      const live = await findByStreamId();
      // Stream Start 매핑이 아직이면 EventBridge 재시도로 기다린다(Recording End 와 같은 방식)
      if (!live) return NextResponse.json({ error: "녹화 세션의 방송 연결을 기다리는 중" }, { status: 503 });
      if (live.status !== "LIVE" && live.status !== "SCHEDULED") return NextResponse.json({ ok: true, skipped: "진행 중 방송 아님" });
      const r = await prisma.liveStream.updateMany({
        where: { id: live.id, OR: [{ ivsStreamId: streamId }, { ivsRecordPrefix: null }] },
        data: { ivsRecordPrefix: prefix },
      });
      return NextResponse.json({ ok: true, liveId: live.id, event: status, saved: r.count > 0 });
    }
    if (status !== "Recording End") return NextResponse.json({ ok: true, event: status, skipped: "무시" });
    const prefix: string | null = detail.recording_s3_key_prefix || null;
    if (!prefix) return NextResponse.json({ ok: true, skipped: "녹화 경로 없음" });
    const live = await findByStreamId();
    if (!live) {
      // Recording End가 먼저 배달되면 EventBridge 재시도로 Stream Start 매핑을 기다린다.
      return NextResponse.json({ error: "녹화 세션의 방송 연결을 기다리는 중" }, { status: 503 });
    }
    const sessionIds = Array.isArray(detail.recording_session_stream_ids)
      ? detail.recording_session_stream_ids.filter((id: unknown): id is string => typeof id === "string") : [];
    if (sessionIds.length > 1) {
      const other = await prisma.ivsStreamBinding.findFirst({
        where: { sellerId: seller.id, streamId: { in: sessionIds }, liveStreamId: { not: live.id } },
      });
      if (other) return NextResponse.json({ ok: true, skipped: "여러 편성의 영상이 섞인 녹화" });
    }
    const vodUrl = recordingPlaybackUrl(prefix);
    const current = await prisma.liveStream.updateMany({
      where: { id: live.id, OR: [{ ivsStreamId: streamId }, { ivsRecordPrefix: null }, { ivsRecordPrefix: prefix }] },
      data: { ivsRecordPrefix: prefix, ...(vodUrl ? { vodUrl, isVodSaved: true } : {}) },
    });
    if (!current.count) return NextResponse.json({ ok: true, liveId: live.id, skipped: "새 녹화가 이미 연결됨" });
    const r = await collectLiveUsage(live.id).catch((e) => ({ ok: false, reason: String(e?.message || e) }));
    return NextResponse.json({ ok: true, liveId: live.id, event: status, vodUrl, collected: r.ok });
  }

  return NextResponse.json({ ok: true, skipped: `미지원 detail-type: ${detailType}` });
}
