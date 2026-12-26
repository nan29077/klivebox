// 셀러의 라이브 대문을 로그인한 상태로 연 회원 기록 (2026-12-26)
// - 라이브 시작 알림톡 대상("그 셀러의 라이브 대문에서 로그인한 사람")에 쓴다. 방송 중이 아닐 때의 방문도 남긴다.
// - 회원·셀러마다 한 줄. 같은 회원은 10분에 한 번만 쓴다(서버 메모리로 거른다).
// - 실패하거나 표가 없어도 대문은 그대로 열린다.
import { prisma } from "@/lib/prisma";
import { createTableCheck } from "@/lib/tableReady";

const WRITE_GAP_MS = 10 * 60_000;
const lastWrite = new Map<string, number>();

export const roomVisitorsReady = createTableCheck(async () => {
  await prisma.liveRoomVisitor.findFirst({ select: { userId: true } });
  return true;
});

export async function recordRoomVisitor(sellerId: string, userId: string): Promise<void> {
  const key = `${sellerId}:${userId}`;
  const now = Date.now();
  if (now - (lastWrite.get(key) ?? 0) < WRITE_GAP_MS) return;
  if (lastWrite.size > 20_000) lastWrite.clear();
  lastWrite.set(key, now);
  try {
    if (!(await roomVisitorsReady())) return;
    // 같은 회원의 요청이 겹쳐도 오류 없이 한 줄만 남긴다
    await prisma.$executeRaw`INSERT INTO klivebox_live_room_visitors (sellerId, userId, firstSeenAt, lastSeenAt)
      VALUES (${sellerId}, ${userId}, NOW(3), NOW(3)) ON DUPLICATE KEY UPDATE lastSeenAt = NOW(3)`;
  } catch (e) {
    lastWrite.delete(key);
    console.error("[live/roomVisitors] 대문 방문 기록 실패:", (e as Error)?.message ?? e);
  }
}
