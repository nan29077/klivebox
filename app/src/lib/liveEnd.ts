import { transactionWithRetry } from "@/lib/txRetry";
import { clearRoomEffect } from "@/lib/live/roomEffectServer";
import {notifyShow} from "@/lib/klive/events";
import { prisma } from "@/lib/prisma";
import { IVS_PLATFORM } from "@/lib/ivsRatesShared";
import { recordingPlaybackUrl, collectLiveUsage } from "@/lib/ivsUsage";
import { stopSimulcast } from "@/lib/simulcast";
import { clearLiveViewers } from "@/lib/liveViewers";
import { lockLiveProducts } from "@/lib/live/productLock";
import { invalidateHotCache } from "@/lib/hotCache";
import { clearChatEffects, notifyLiveProducts } from "@/lib/live/productEvents";

// 방송 종료 공통 처리(2026-12-16) — 셀러의 [라이브 종료]와 자동 종료 크론이 같은 규칙을 쓴다.
export const endFields = { id: true, platform: true, ivsRecordPrefix: true, externalUrl: true } as const;

export function endedData(live: { platform: string | null; ivsRecordPrefix: string | null; externalUrl: string | null }) {
  const isIvs = live.platform === IVS_PLATFORM;
  const vodUrl = isIvs && live.ivsRecordPrefix ? recordingPlaybackUrl(live.ivsRecordPrefix) : null;
  return {
    status: "ENDED" as const, endedAt: new Date(), viewerCount: 0, vodUrl,
    isVodSaved: isIvs ? Boolean(vodUrl) : Boolean(live.externalUrl),
    // 끝나면 일시정지 상태도 푼다
    isPaused: false,
  };
}

export function afterLiveEnd(live: { id: string; platform: string | null }) {
  if (live.platform === IVS_PLATFORM) {
    notifyShow(live.id, "end");
    void prisma.studioLease.deleteMany({where:{liveId:live.id}}).catch(()=>{});
  }
  clearLiveViewers(live.id);
  clearChatEffects(live.id);
  clearRoomEffect(live.id);
  // 자동 종료 크론이 남긴 "마지막 송출 신호" 기록도 지운다(끝난 방송마다 설정 표에 쌓이지 않게)
  void prisma.setting.deleteMany({ where: { key: `live.signalSeen.${live.id}` } }).catch(() => {});
  if (live.platform === IVS_PLATFORM) {
    void stopSimulcast(live.id);
    collectLiveUsage(live.id).catch(e => console.error("[live:end] IVS 사용량 집계 실패:", e?.message || e));
    // 2026-12-19: 방송 중에는 미납으로 이어 갔으니, 끝나면 미납이 있을 때 키를 회수하고 결제 안내를 보낸다
    void import("@/lib/live/pointDebt").then(m => m.settleAfterLive(live.id)).catch(e => console.error("[live:end] 미납 처리 실패:", e?.message || e));
  }
}

/** 진행 중인 방송 하나를 끝낸다. 이미 끝났거나 상태가 바뀌었으면 null. */
export async function endRunningLive(liveId: string, sellerId: string) {
  const live = await transactionWithRetry(prisma, async tx => {
    if (await lockLiveProducts(tx, liveId, sellerId) !== "LIVE") return null;
    const before = await tx.liveStream.findUniqueOrThrow({ where: { id: liveId }, select: endFields });
    return tx.liveStream.update({ where: { id: liveId }, data: endedData(before) });
  });
  if (!live) return null;
  afterLiveEnd(live);
  invalidateHotCache("live-detail:");
  // 열린 시청 화면이 바로 다시 읽어 종료 화면으로 바뀌게 한다
  notifyLiveProducts(live.id);
  return live;
}
