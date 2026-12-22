// 방송 중 영상 신호가 끊겼을 때 셀러에게 알린다(2026-12-22).
//  - AWS 신호 종료 이벤트(ivs-events)를 받으면 잠깐 기다렸다가 그대로 끊겨 있을 때만 알린다.
//    앱·OBS가 몇 초 만에 다시 붙는 경우까지 알리면 방송 중에 방해가 된다.
//  - 이벤트가 오지 않는 환경은 자동 종료 크론(5분)이 대신 확인한다.
//  - 끊긴 신호 하나에 한 번만 알린다(eventKey).
import { prisma } from "@/lib/prisma";
import { getIvsStreamState } from "@/lib/ivs";
import { IVS_PLATFORM } from "@/lib/ivsRatesShared";
import { notifyPointRecipients } from "@/lib/live/pointRecipients";

export const SIGNAL_LOST_WAIT_MS = 15_000;

/** 끊긴 신호가 아직 이 방송의 마지막 신호이고, 방송이 계속 진행 중이면 알린다 */
export async function alertSignalLost(liveId: string, streamId: string): Promise<boolean> {
  const live = await prisma.liveStream.findFirst({
    where: { id: liveId, status: "LIVE", platform: IVS_PLATFORM, ivsStreamId: streamId },
    select: { title: true, sellerId: true },
  });
  if (!live) return false;
  await notifyPointRecipients(live.sellerId,
    "방송 영상이 끊겼어요",
    `“${live.title}” 방송의 영상 신호가 끊겼어요. 방송은 끝나지 않았으니 K-LIVE 앱·PRISM·OBS에서 송출을 다시 시작하면 같은 방송으로 이어져요.`,
    `signal-lost-${liveId}-${streamId}`);
  return true;
}

/** 신호 종료 이벤트를 받은 뒤 잠시 기다렸다가 확인한다 */
export function watchSignalLost(liveId: string, streamId: string, channelArn: string, waitMs = SIGNAL_LOST_WAIT_MS) {
  const timer = setTimeout(async () => {
    try {
      const state = await getIvsStreamState(channelArn);
      if (!state.live) await alertSignalLost(liveId, streamId);
    } catch (e) {
      console.error("[live:signal] 신호 끊김 확인 실패", (e as Error)?.message);
    }
  }, waitMs);
  timer.unref?.();
}
