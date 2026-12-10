// 자체 송출(IVS) 셀러별 비용 집계 — 서버 전용.
// 1) collectLiveUsage: 라이브 1건의 CloudWatch 사용량 + 녹화 용량 → 관리자 단가로 추정 비용(LiveUsage)
// 2) syncSellerAwsCosts: Cost Explorer 를 sellerId 태그로 그룹화해 셀러별 일별 실제 청구액(SellerAwsCostDaily)
// 3) recollectRecentIvsUsages: 지표 반영 지연을 감안해 최근 종료 라이브를 다시 집계 (크론)

import { CostExplorerClient, GetCostAndUsageCommand } from "@aws-sdk/client-cost-explorer";
import { S3Client, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { prisma } from "@/lib/prisma";
import { getSettingsMap } from "@/lib/settings";
import { fetchIvsChannelMetrics, isIvsConfigured, ivsChannelIdFromArn } from "@/lib/ivs";
import {
  IVS_PLATFORM,
  IVS_RATE_DEFAULTS,
  IVS_RATE_KEYS,
  estimateIvsCost,
  type IvsRateKey,
  type IvsRates,
} from "@/lib/ivsRatesShared";

const RECORDING_BUCKET = process.env.IVS_RECORDING_BUCKET || "";
const RECORDING_REGION = process.env.AWS_S3_REGION || process.env.AWS_IVS_REGION || "ap-northeast-2";
// 녹화 재생 URL 기준(CloudFront 등). 예: https://d123.cloudfront.net — 비우면 S3 공개 URL 로 조합
const RECORDING_PUBLIC_URL = process.env.IVS_RECORDING_PUBLIC_URL || "";

export async function getIvsRates(): Promise<IvsRates> {
  const map = await getSettingsMap();
  const out = { ...IVS_RATE_DEFAULTS };
  (Object.keys(IVS_RATE_KEYS) as IvsRateKey[]).forEach((k) => {
    const raw = map[IVS_RATE_KEYS[k]];
    const n = raw != null ? parseFloat(raw) : NaN;
    if (Number.isFinite(n)) out[k] = n;
  });
  return out;
}

// 녹화 prefix 로 재생 URL 조합. IVS 자동 녹화는 <prefix>/media/hls/master.m3u8 를 만든다.
export function recordingPlaybackUrl(recordPrefix: string): string | null {
  if (!recordPrefix) return null;
  const clean = recordPrefix.replace(/^\/+|\/+$/g, "");
  if (RECORDING_PUBLIC_URL) return `${RECORDING_PUBLIC_URL.replace(/\/+$/, "")}/${clean}/media/hls/master.m3u8`;
  if (RECORDING_BUCKET) return `https://${RECORDING_BUCKET}.s3.${RECORDING_REGION}.amazonaws.com/${clean}/media/hls/master.m3u8`;
  return null;
}

let _s3: S3Client | null = null;
function s3(): S3Client {
  if (!_s3) {
    _s3 = new S3Client({
      region: RECORDING_REGION,
    });
  }
  return _s3;
}

// 녹화 파일 용량(MB). 녹화 prefix 를 알면 그 아래만, 모르면 채널 ID 가 포함된 키 중 방송 시간대에 쓰인 것만 합산.
async function measureRecordingMb(opts: { channelArn: string; recordPrefix: string | null; start: Date; end: Date }): Promise<number> {
  if (!RECORDING_BUCKET || !isIvsConfigured()) return 0;
  const channelId = ivsChannelIdFromArn(opts.channelArn);
  const prefix = opts.recordPrefix ? opts.recordPrefix.replace(/^\/+/, "") : (process.env.IVS_RECORDING_PREFIX || "").replace(/^\/+/, "");
  const windowStart = opts.start.getTime() - 5 * 60 * 1000;
  const windowEnd = opts.end.getTime() + 30 * 60 * 1000;
  let bytes = 0;
  let token: string | undefined;
  let pages = 0;
  do {
    const res = await s3().send(new ListObjectsV2Command({ Bucket: RECORDING_BUCKET, Prefix: prefix || undefined, ContinuationToken: token, MaxKeys: 1000 }));
    for (const obj of res.Contents || []) {
      if (!obj.Key || !obj.Size) continue;
      if (!opts.recordPrefix) {
        if (!obj.Key.includes(`/${channelId}/`)) continue;
        const t = obj.LastModified?.getTime() ?? 0;
        if (t < windowStart || t > windowEnd) continue;
      }
      bytes += obj.Size;
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
    pages += 1;
  } while (token && pages < 50); // 버킷 전체 스캔 상한(5만 객체) — prefix 가 있으면 보통 1페이지로 끝난다
  return Math.round((bytes / (1024 * 1024)) * 100) / 100;
}

export type CollectResult = {
  ok: boolean;
  reason?: string;
  usage?: { inputSeconds: number; deliveredSeconds: number; recordedSeconds: number; peakConcurrent: number; storageMb: number; totalCostUsd: number };
};

// 라이브 1건 사용량 집계 → LiveUsage upsert. 자체 송출(IVS) 라이브가 아니거나 시작 전이면 건너뛴다.
export async function collectLiveUsage(liveId: string): Promise<CollectResult> {
  if (!isIvsConfigured()) return { ok: false, reason: "AWS 자격증명 미설정" };
  const live = await prisma.liveStream.findUnique({
    where: { id: liveId },
    select: {
      id: true, sellerId: true, platform: true, status: true, startedAt: true, endedAt: true, ivsRecordPrefix: true,
      seller: { select: { ivsChannelArn: true } },
    },
  });
  if (!live) return { ok: false, reason: "라이브 없음" };
  if (live.platform !== IVS_PLATFORM) return { ok: false, reason: "자체 송출 라이브가 아님" };
  if (!live.seller.ivsChannelArn) return { ok: false, reason: "IVS 채널 없음" };
  if (!live.startedAt) return { ok: false, reason: "아직 시작하지 않은 라이브" };

  const periodStart = live.startedAt;
  const periodEnd = live.endedAt ?? new Date();
  const [metrics, rates] = await Promise.all([
    fetchIvsChannelMetrics(live.seller.ivsChannelArn, periodStart, periodEnd),
    getIvsRates(),
  ]);
  const storageMb = await measureRecordingMb({ channelArn: live.seller.ivsChannelArn, recordPrefix: live.ivsRecordPrefix, start: periodStart, end: periodEnd }).catch(() => 0);
  const cost = estimateIvsCost({ inputSeconds: metrics.inputSeconds, deliveredSeconds: metrics.deliveredSeconds, storageMb }, rates);

  const data = {
    sellerId: live.sellerId,
    periodStart,
    periodEnd,
    inputSeconds: metrics.inputSeconds,
    deliveredSeconds: metrics.deliveredSeconds,
    recordedSeconds: metrics.recordedSeconds,
    peakConcurrent: metrics.peakConcurrent,
    storageMb,
    inputCostUsd: cost.inputCostUsd,
    outputCostUsd: cost.outputCostUsd,
    storageCostUsd: cost.storageCostUsd,
    totalCostUsd: cost.totalCostUsd,
    ratesSnapshot: JSON.stringify(rates),
    collectedAt: new Date(),
  };
  await prisma.liveUsage.upsert({
    where: { liveStreamId: live.id },
    create: { liveStreamId: live.id, ...data },
    update: data,
  });
  return { ok: true, usage: { ...metrics, storageMb, totalCostUsd: cost.totalCostUsd } };
}

// 최근 N시간 안에 끝난 자체 송출 라이브를 다시 집계 (CloudWatch 지표·녹화 파일이 뒤늦게 반영되는 것을 흡수)
export async function recollectRecentIvsUsages(hours = 48): Promise<{ attempted: number; collected: number }> {
  const since = new Date(Date.now() - hours * 3600 * 1000);
  const lives = await prisma.liveStream.findMany({
    where: { platform: IVS_PLATFORM, status: "ENDED", endedAt: { gte: since } },
    select: { id: true },
  });
  let collected = 0;
  for (const l of lives) {
    const r = await collectLiveUsage(l.id).catch(() => ({ ok: false }));
    if (r.ok) collected += 1;
  }
  return { attempted: lives.length, collected };
}

let _ce: CostExplorerClient | null = null;
function costExplorer(): CostExplorerClient {
  if (!_ce) {
    // Cost Explorer API 는 us-east-1 단일 엔드포인트
    _ce = new CostExplorerClient({ region: "us-east-1" });
  }
  return _ce;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

// Cost Explorer: sellerId 태그 × 서비스로 그룹화해 일별 실제 비용 upsert.
// sellerId 태그가 비용 할당 태그로 활성화돼 있어야 그룹이 나온다(활성화 후 최대 24시간 소요, 활성화 이전 비용은 소급되지 않음).
// 기간: days 를 주면 최근 N일, 안 주면 이번 달 1일(UTC)부터 — AWS 가 지난 날짜 비용을 월 마감까지 고치므로 이번 달 전체를 다시 받는다.
//       매월 5일까지는 지난달 마감 보정분도 받도록 지난달 1일부터.
export async function syncSellerAwsCosts(days?: number): Promise<{ rows: number; untaggedUsd: number; from: string; to: string }> {
  if (!isIvsConfigured()) throw new Error("AWS 자격증명 미설정");
  const end = new Date();
  end.setUTCDate(end.getUTCDate() + 1);
  let start: Date;
  if (days && days > 0) {
    start = new Date();
    start.setUTCDate(start.getUTCDate() - days);
  } else {
    const now = new Date();
    start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (now.getUTCDate() <= 5 ? 1 : 0), 1));
  }
  const from = ymd(start);
  const to = ymd(end);

  const sellerIds = new Set((await prisma.sellerProfile.findMany({ where: { ivsChannelArn: { not: null } }, select: { id: true } })).map(s => s.id));
  let rows = 0;
  let untaggedUsd = 0;
  let nextToken: string | undefined;
  const syncedAt = new Date();
  do {
    const res = await costExplorer().send(new GetCostAndUsageCommand({
      TimePeriod: { Start: from, End: to },
      Granularity: "DAILY",
      Metrics: ["UnblendedCost"],
      GroupBy: [
        { Type: "TAG", Key: "sellerId" },
        { Type: "DIMENSION", Key: "SERVICE" },
      ],
      NextPageToken: nextToken,
    }));
    for (const day of res.ResultsByTime || []) {
      const date = day.TimePeriod?.Start;
      if (!date) continue;
      for (const g of day.Groups || []) {
        const [tagKey, service] = g.Keys || [];
        const amount = parseFloat(g.Metrics?.UnblendedCost?.Amount || "0");
        if (!Number.isFinite(amount) || amount === 0) continue;
        const sellerId = (tagKey || "").split("$")[1] || "";
        if (!sellerId) { untaggedUsd += amount; continue; }
        if (!sellerIds.has(sellerId)) continue; // 삭제된 셀러 등
        await prisma.sellerAwsCostDaily.upsert({
          where: { sellerId_date_service: { sellerId, date: new Date(`${date}T00:00:00.000Z`), service: service || "unknown" } },
          create: { sellerId, date: new Date(`${date}T00:00:00.000Z`), service: service || "unknown", costUsd: amount, syncedAt },
          update: { costUsd: amount, syncedAt },
        });
        rows += 1;
      }
    }
    nextToken = res.NextPageToken;
  } while (nextToken);
  return { rows, untaggedUsd: Math.round(untaggedUsd * 10000) / 10000, from, to };
}
