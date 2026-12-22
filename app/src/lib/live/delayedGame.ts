// 게임 결과를 시청자 화면의 영상에 맞춰 늦춰 보여 준다(2026-12-22).
//  시청자는 몇 초 전 장면을 보고 있으므로, 서버가 발표한 순간 바로 띄우면 영상보다 결과가 먼저 나온다.
//  지연은 플레이어가 알려 주는 값(서버→시청자)이며 모르면 늦추지 않는다.
export const GAME_DELAY_MAX_S = 20;

export function gameDelayMs(seconds: number | null | undefined): number {
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, GAME_DELAY_MAX_S) * 1000 : 0;
}

/** 다음 확인까지 기다릴 시간: 방금 바뀌었으면(발표 연출 중) 빠르게, 진행 중이면 3초, 게임이 없으면 천천히. 바뀌는 순간은 실시간 알림으로 받는다 */
export function gamePollMs(running: boolean, sinceChangeMs: number): number {
  return sinceChangeMs < 15_000 ? 950 : running ? 3_000 : 8_000;
}
