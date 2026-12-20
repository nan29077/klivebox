// Amazon IVS(Interactive Video Service) 서버 전용 액세스 레이어.
// - 셀러당 채널 1개 생성/재사용 (sellerId 태그 → AWS 비용 할당 태그로 셀러별 청구액 분리)
// - 송출 상태(GetStream) 조회, 스트림 키 발급·회수
// - CloudWatch(AWS/IVS) 지표로 라이브별 사용량 조회
// 로컬은 환경변수 키, 운영은 AWS_USE_INSTANCE_ROLE=true로 EC2 역할의 임시 자격증명을 사용한다.

import {
  IvsClient,
  CreateChannelCommand,
  CreateStreamKeyCommand,
  DeleteStreamKeyCommand,
  GetChannelCommand,
  GetStreamCommand,
  StopStreamCommand,
  type ChannelType,
} from "@aws-sdk/client-ivs";
import { CloudWatchClient, GetMetricDataCommand } from "@aws-sdk/client-cloudwatch";
import { prisma } from "@/lib/prisma";
import { AppStreamBusy, hasActiveLease } from "@/lib/klive/active";
import type { Prisma } from "@/generated/prisma";

export const IVS_REGION = process.env.AWS_IVS_REGION || process.env.AWS_S3_REGION || "ap-northeast-2";
// BASIC(트랜스코딩 없음) / ADVANCED_SD(최대 480p) / ADVANCED_HD(최대 720p) / STANDARD(최대 1080p, 시간당 가장 비쌈)
const IVS_CHANNEL_TYPE = (process.env.IVS_CHANNEL_TYPE || "ADVANCED_HD") as ChannelType;
const IVS_RECORDING_CONFIG_ARN = process.env.IVS_RECORDING_CONFIG_ARN || undefined;

export function isIvsConfigured(): boolean {
  return process.env.AWS_USE_INSTANCE_ROLE === "true" || Boolean(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY);
}

let _ivs: IvsClient | null = null;
function ivs(): IvsClient {
  if (!isIvsConfigured()) throw new Error("AWS 액세스 키 또는 EC2 역할 모드(AWS_USE_INSTANCE_ROLE=true)를 설정하세요.");
  if (!_ivs) _ivs = new IvsClient({ region: IVS_REGION });
  return _ivs;
}

let _cw: CloudWatchClient | null = null;
function cloudwatch(): CloudWatchClient {
  if (!isIvsConfigured()) throw new Error("AWS 액세스 키 또는 EC2 역할 모드(AWS_USE_INSTANCE_ROLE=true)를 설정하세요.");
  if (!_cw) _cw = new CloudWatchClient({ region: IVS_REGION });
  return _cw;
}

// OBS/PRISM 에 입력할 서버 주소. IVS 는 RTMPS(443) 인제스트를 권장한다.
export function ivsIngestUrl(ingestEndpoint: string): string {
  return `rtmps://${ingestEndpoint}:443/app/`;
}

// arn:aws:ivs:region:acct:channel/AbCdEf → AbCdEf (CloudWatch Channel 디멘션 값)
export function ivsChannelIdFromArn(arn: string): string {
  return arn.split("/").pop() || arn;
}

export type SellerIvsChannel = {
  channelArn: string;
  ingestEndpoint: string;
  ingestUrl: string;
  playbackUrl: string;
  streamKey: string;
};

// 셀러의 IVS 채널을 보장한다. 없으면 생성(sellerId 태그), 채널은 있는데 키가 없으면 키만 새로 발급.
// 셀러 화면 조회·라이브 생성·관리자 토글이 동시에 들어와도 채널이 2개 생기지 않도록 셀러 행을 잠그고 처리한다.
export async function ensureSellerIvsChannel(sellerId: string): Promise<SellerIvsChannel> {
  const ch = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${sellerId} FOR UPDATE`;
    return ensureSellerIvsChannelLocked(tx, sellerId);
  }, { maxWait: 15000, timeout: 30000 });
  // 키가 새로 발급됐으면(충전 후 재발급 등) 예정·진행 중 라이브에 복사해 둔 키도 맞춘다
  await prisma.liveStream.updateMany({
    where: { sellerId, platform: "IVS", status: { in: ["SCHEDULED", "LIVE"] }, OR: [{ streamKey: null }, { streamKey: { not: ch.streamKey } }] },
    data: { streamKey: ch.streamKey, rtmpUrl: ch.ingestUrl },
  });
  // 포인트 부족으로 회수된 뒤 처음 발급된 키면 셀러에게 "새 키를 다시 넣어 주세요" 알림(2026-12-16)
  if (ch.streamKey) {
    const { alertStreamKeyReissued } = await import("@/lib/live/pointAlerts");
    await alertStreamKeyReissued(sellerId).catch(() => {});
  }
  return ch;
}

type Tx = Prisma.TransactionClient;

async function ensureSellerIvsChannelLocked(tx: Tx, sellerId: string): Promise<SellerIvsChannel> {
  const seller = await tx.sellerProfile.findUnique({
    where: { id: sellerId },
    select: { id: true, shopName: true, ivsChannelArn: true, ivsIngestEndpoint: true, ivsPlaybackUrl: true, ivsStreamKey: true, ivsStreamKeyArn: true },
  });
  if (!seller) throw new Error("셀러를 찾을 수 없습니다.");

  if (seller.ivsChannelArn && seller.ivsIngestEndpoint && seller.ivsPlaybackUrl && seller.ivsStreamKey) {
    return {
      channelArn: seller.ivsChannelArn,
      ingestEndpoint: seller.ivsIngestEndpoint,
      ingestUrl: ivsIngestUrl(seller.ivsIngestEndpoint),
      playbackUrl: seller.ivsPlaybackUrl,
      streamKey: seller.ivsStreamKey,
    };
  }

  const client = ivs();

  if (seller.ivsChannelArn) {
    // 채널은 있고 키만 없는 경우(플랜 해지 후 재개 등): 채널 정보 재확인 + 키 재발급
    const ch = await client.send(new GetChannelCommand({ arn: seller.ivsChannelArn }));
    const key = await client.send(new CreateStreamKeyCommand({ channelArn: seller.ivsChannelArn, tags: { sellerId, app: "klivebox" } }));
    const ingestEndpoint = ch.channel?.ingestEndpoint || seller.ivsIngestEndpoint || "";
    const playbackUrl = ch.channel?.playbackUrl || seller.ivsPlaybackUrl || "";
    await tx.sellerProfile.update({
      where: { id: sellerId },
      data: { ivsIngestEndpoint: ingestEndpoint, ivsPlaybackUrl: playbackUrl, ivsStreamKey: key.streamKey?.value || null, ivsStreamKeyArn: key.streamKey?.arn || null },
    });
    return { channelArn: seller.ivsChannelArn, ingestEndpoint, ingestUrl: ivsIngestUrl(ingestEndpoint), playbackUrl, streamKey: key.streamKey?.value || "" };
  }

  const created = await client.send(new CreateChannelCommand({
    name: `klb-seller-${sellerId}`.slice(0, 128),
    type: IVS_CHANNEL_TYPE,
    latencyMode: "LOW",
    recordingConfigurationArn: IVS_RECORDING_CONFIG_ARN,
    // sellerId 태그: AWS 결제 콘솔에서 비용 할당 태그로 활성화하면 Cost Explorer 에서 셀러별로 집계된다.
    tags: { sellerId, app: "klivebox", shopName: seller.shopName.slice(0, 200) },
  }));
  const channel = created.channel;
  const streamKey = created.streamKey;
  if (!channel?.arn || !channel.ingestEndpoint || !channel.playbackUrl || !streamKey?.value) {
    throw new Error("IVS 채널 생성 응답이 비어 있습니다.");
  }
  await tx.sellerProfile.update({
    where: { id: sellerId },
    data: {
      ivsChannelArn: channel.arn,
      ivsIngestEndpoint: channel.ingestEndpoint,
      ivsPlaybackUrl: channel.playbackUrl,
      ivsStreamKey: streamKey.value,
      ivsStreamKeyArn: streamKey.arn || null,
    },
  });
  return {
    channelArn: channel.arn,
    ingestEndpoint: channel.ingestEndpoint,
    ingestUrl: ivsIngestUrl(channel.ingestEndpoint),
    playbackUrl: channel.playbackUrl,
    streamKey: streamKey.value,
  };
}

// 플랜 해지: 진행 중 송출을 끊고 스트림 키를 삭제해 더 이상 송출하지 못하게 한다. 채널(ARN)은 비용 이력 추적을 위해 남긴다.
export async function revokeSellerIvsStreamKey(sellerId: string, db: Tx = prisma): Promise<void> {
  const seller = await db.sellerProfile.findUnique({
    where: { id: sellerId },
    select: { ivsChannelArn: true, ivsStreamKeyArn: true },
  });
  if (!seller?.ivsChannelArn) return;
  const client = ivs();
  await client.send(new StopStreamCommand({ channelArn: seller.ivsChannelArn })).catch(() => {});
  if (seller.ivsStreamKeyArn) {
    await client.send(new DeleteStreamKeyCommand({ arn: seller.ivsStreamKeyArn })).catch(() => {});
  }
  await db.sellerProfile.update({ where: { id: sellerId }, data: { ivsStreamKey: null, ivsStreamKeyArn: null } });
  // 예정·진행 중 라이브에 복사해 둔 키도 비운다(무효 키가 송출 설정에 계속 보이지 않게)
  await db.liveStream.updateMany({
    where: { sellerId, platform: "IVS", status: { in: ["SCHEDULED", "LIVE"] } },
    data: { streamKey: null },
  });
}

// 스트림 키 유출 시 재발급
export async function rotateSellerIvsStreamKey(sellerId: string): Promise<SellerIvsChannel> {
  // 앱 송출 권한 발급과 같은 셀러 행을 먼저 잠근다. 포인트 소진 시 회수는 기존 동작을 유지한다.
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${sellerId} FOR UPDATE`;
    if (await hasActiveLease(tx, sellerId)) throw new AppStreamBusy();
    await revokeSellerIvsStreamKey(sellerId, tx);
  }, { maxWait: 15000, timeout: 30000 });
  const ch = await ensureSellerIvsChannel(sellerId);
  // 2026-12-20 직접 재발급도 셀러·채널 대표에게 알린다(새 라이브를 만들 때도 다시 안내)
  const { alertStreamKeyRotated } = await import("@/lib/live/pointAlerts");
  await alertStreamKeyRotated(sellerId).catch(() => {});
  return ch;
}

export type IvsStreamState = {
  live: boolean;
  streamId: string | null;
  startTime: string | null;
  viewerCount: number;
  health: string | null; // HEALTHY | STARVING | UNKNOWN
  state: string | null; // LIVE | OFFLINE
};

// 채널에 지금 송출 신호가 들어오고 있는지. 송출 중이 아니면 ChannelNotBroadcasting 예외가 나므로 live:false 로 정리한다.
export async function getIvsStreamState(channelArn: string): Promise<IvsStreamState> {
  try {
    const res = await ivs().send(new GetStreamCommand({ channelArn }));
    const s = res.stream;
    return {
      live: s?.state === "LIVE",
      streamId: s?.streamId || null,
      startTime: s?.startTime ? new Date(s.startTime).toISOString() : null,
      viewerCount: Number(s?.viewerCount ?? 0),
      health: s?.health || null,
      state: s?.state || null,
    };
  } catch (e: any) {
    if (e?.name === "ChannelNotBroadcasting") {
      return { live: false, streamId: null, startTime: null, viewerCount: 0, health: null, state: "OFFLINE" };
    }
    throw e;
  }
}

export type IvsChannelMetrics = {
  inputSeconds: number;
  deliveredSeconds: number;
  recordedSeconds: number;
  peakConcurrent: number;
};

// CloudWatch AWS/IVS 지표를 기간 합산한다.
// - 라이브별 표시(collectLiveUsage): 지표 반영 지연을 감안해 종료 시각 뒤로 5분을 더 본다(padEndMs 기본값).
// - 포인트 계량(livePoints): 분 단위로 맞춘 [start, end) 구간을 겹침 없이 이어 붙이므로 padEndMs: 0.
//   1분 지표는 15일만 보관되므로 그보다 오래된 구간은 period 300(5분)으로 조회한다.
export async function fetchIvsChannelMetrics(
  channelArn: string, start: Date, end: Date,
  opts: { padEndMs?: number; period?: number } = {},
): Promise<IvsChannelMetrics> {
  const channelId = ivsChannelIdFromArn(channelArn);
  const dims = [{ Name: "Channel", Value: channelId }];
  const endPadded = new Date(end.getTime() + (opts.padEndMs ?? 5 * 60 * 1000));
  const period = opts.period ?? 60;
  const q = (id: string, metric: string, stat: "Sum" | "Maximum") => ({
    Id: id,
    MetricStat: { Metric: { Namespace: "AWS/IVS", MetricName: metric, Dimensions: dims }, Period: period, Stat: stat },
    ReturnData: true,
  });
  const res = await cloudwatch().send(new GetMetricDataCommand({
    StartTime: start,
    EndTime: endPadded,
    ScanBy: "TimestampAscending",
    MetricDataQueries: [
      q("input", "LiveInputTime", "Sum"),
      q("delivered", "LiveDeliveredTime", "Sum"),
      q("recorded", "RecordedTime", "Sum"),
      q("concurrent", "ConcurrentViews", "Maximum"),
    ],
  }));
  const sum = (id: string) => (res.MetricDataResults?.find(r => r.Id === id)?.Values || []).reduce((a, b) => a + (b || 0), 0);
  const max = (id: string) => (res.MetricDataResults?.find(r => r.Id === id)?.Values || []).reduce((a, b) => Math.max(a, b || 0), 0);
  return {
    inputSeconds: Math.round(sum("input")),
    deliveredSeconds: Math.round(sum("delivered")),
    recordedSeconds: Math.round(sum("recorded")),
    peakConcurrent: Math.round(max("concurrent")),
  };
}
