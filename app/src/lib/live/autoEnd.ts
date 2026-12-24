import { prisma } from "@/lib/prisma";
import { getIvsStreamState, isIvsConfigured } from "@/lib/ivs";
import { IVS_PLATFORM } from "@/lib/ivsRatesShared";
import { endRunningLive } from "@/lib/liveEnd";
import { alertSignalLost } from "@/lib/live/signalAlert";
import { healSimulcast } from "@/lib/simulcast";
import { autoEndManualLives } from "@/lib/live/manualLive";

// 방송 자동 종료(2026-12-16, 구영 님 결정)
//  - 자체 송출: 송출 신호가 1시간 동안 끊겨 있으면 종료
//  - 외부 방송(YouTube·Facebook 등): 시작하고 12시간이 지나면 종료
//  - YouTube만 방송(셀러샵 "라이브 중 표시"를 AI 비서로 켠 것): 시작하고 12시간이 지나면 끔(2026-12-24)
// 셀러가 종료를 잊어 방송이 계속 "방송 중"으로 남는 것을 막는다. 크론이 5분마다 부른다.

export const SELF_STREAM_SIGNAL_LOST_MS = 60 * 60_000;
export const EXTERNAL_LIVE_MAX_MS = 12 * 60 * 60_000;
const signalKey = (liveId: string) => `live.signalSeen.${liveId}`;

export type AutoEndResult = { checked: number; ended: { id: string; reason: string }[]; manualEnded: string[]; skippedIvs: number; errors: { id: string; error: string }[] };

async function lastSignalSeen(liveId: string): Promise<number | null> {
  const row = await prisma.setting.findUnique({ where: { key: signalKey(liveId) } }).catch(() => null);
  const t = row ? Number(row.value) : NaN;
  return Number.isFinite(t) ? t : null;
}

async function markSignalSeen(liveId: string, at: number) {
  await prisma.setting.upsert({ where: { key: signalKey(liveId) }, update: { value: String(at) }, create: { key: signalKey(liveId), value: String(at) } });
}

export async function autoEndStaleLives(opts: {
  now?: number;
  /** 시험용: 자체 송출 신호 상태를 대신 알려 준다 */
  streamState?: (channelArn: string) => Promise<{ live: boolean } | null>;
} = {}): Promise<AutoEndResult> {
  const now = opts.now ?? Date.now();
  const out: AutoEndResult = { checked: 0, ended: [], manualEnded: [], skippedIvs: 0, errors: [] };
  const lives = await prisma.liveStream.findMany({
    where: { status: "LIVE" },
    select: { id: true, sellerId: true, platform: true, startedAt: true, ivsSignalAt: true, ivsStreamId: true, seller: { select: { ivsChannelArn: true } } },
  });
  const ivsReady = !!opts.streamState || isIvsConfigured();
  const stateOf = opts.streamState ?? ((arn: string) => getIvsStreamState(arn));
  for (const live of lives) {
    out.checked += 1;
    try {
      const started = live.startedAt?.getTime() ?? now;
      if (live.platform !== IVS_PLATFORM) {
        if (now - started >= EXTERNAL_LIVE_MAX_MS) {
          if (await endRunningLive(live.id, live.sellerId)) out.ended.push({ id: live.id, reason: "external-12h" });
        }
        continue;
      }
      if (!ivsReady || !live.seller.ivsChannelArn) { out.skippedIvs += 1; continue; }
      const state = await stateOf(live.seller.ivsChannelArn).catch(() => null);
      if (state === null) { out.skippedIvs += 1; continue; } // 상태를 모르면 끝내지 않는다
      if (state.live) {
        await markSignalSeen(live.id, now);
        // 유튜브 중계가 방송 도중 멈췄으면 다시 켠다(2026-12-22)
        await healSimulcast(live.id).catch(() => {});
        continue;
      }
      const seen = Math.max(started, live.ivsSignalAt?.getTime() ?? 0, (await lastSignalSeen(live.id)) ?? 0);
      // 신호 종료 이벤트가 오지 않는 환경에서도 끊김을 알린다(신호 하나에 한 번, 2026-12-22)
      if (live.ivsStreamId && now - seen >= 60_000 && now - seen < SELF_STREAM_SIGNAL_LOST_MS) {
        await alertSignalLost(live.id, live.ivsStreamId).catch(() => {});
      }
      if (now - seen >= SELF_STREAM_SIGNAL_LOST_MS) {
        if (await endRunningLive(live.id, live.sellerId)) out.ended.push({ id: live.id, reason: "ivs-signal-lost-1h" });
      }
    } catch (e: any) {
      out.errors.push({ id: live.id, error: String(e?.message || e) });
    }
  }
  try {
    out.manualEnded = await autoEndManualLives(now);
  } catch (e: any) {
    out.errors.push({ id: "manual", error: String(e?.message || e) });
  }
  return out;
}
