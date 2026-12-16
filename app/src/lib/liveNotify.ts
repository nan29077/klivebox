import { startLiveNotice } from "@/lib/live/noticeQueue";

export interface LiveNotifyResult {
  notified: boolean;
  reason?: string;
  attempted?: number;
  successCount?: number;
  failCount?: number;
  /** 전체 대상 수 */
  total?: number;
  /** 아직 남아 1분마다 이어서 보낼 수 */
  queued?: number;
  /** 잔액이 부족해 멈춘 상태 */
  waitingBalance?: boolean;
}

/**
 * 라이브 방송 시작 시, 수신 동의한 팔로워·방송 알림 신청자에게 카카오 알림톡을 보낸다.
 * 2026-12-16(인수인계 A6): 잔액이 대상보다 적어도 막지 않고 잔액만큼 먼저 보낸 뒤, 나머지는 대기열로 1분마다 100명씩 이어서 보낸다.
 *  순서·재확인·자동 이어 보내기는 lib/live/noticeQueue.ts 참고.
 * - 이미 발송된(kakaoNotified) 라이브는 force=false면 건너뛴다.
 * - 알리고 미설정/수신자 없음 등은 에러가 아니라 "건너뜀"으로 처리하여 방송 시작을 막지 않는다.
 */
export async function notifyLiveStartToFollowers(
  liveId: string,
  opts: { force?: boolean } = {},
): Promise<LiveNotifyResult> {
  return startLiveNotice(liveId, opts);
}
