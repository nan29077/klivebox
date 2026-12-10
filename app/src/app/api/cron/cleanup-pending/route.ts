import { NextResponse } from "next/server";
import { cleanupStalePendingOrders } from "@/lib/orderCleanup";
import { runLivePointsWatchdog } from "@/lib/livePointsWatchdog";
import { snapshotBalanceIfDue } from "@/lib/bankBalanceLedger";

export const dynamic = "force-dynamic";

// 방치된 PENDING 주문 정리용 크론 엔드포인트.
// EC2 crontab 등에서 주기적으로 호출한다. 예) 5분마다:
//   */5 * * * * curl -s -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3099/api/cron/cleanup-pending
// CRON_SECRET 환경변수로 보호한다(미설정 시 비활성).
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET 미설정" }, { status: 503 });
  }

  const auth = request.headers.get("authorization");
  const url = new URL(request.url);
  const key = url.searchParams.get("key");
  const provided = auth?.replace(/^Bearer\s+/i, "") || key;
  if (provided !== secret) {
    return NextResponse.json({ error: "인증 실패" }, { status: 401 });
  }

  const deleted = await cleanupStalePendingOrders();
  // 자체 송출 포인트 계량 크론 감시 — 별도 크론 줄에서 돌아야 계량 크론이 멈춘 것을 잡을 수 있어 여기에 얹는다.
  // 실패해도 주문 정리 결과에는 영향을 주지 않는다.
  const livePointsWatch = await runLivePointsWatchdog()
    .then((r) => ({ watched: r.health.watched, problems: r.health.problems, alerted: r.alerted }))
    .catch((e: any) => ({ error: String(e?.message || e) }));
  // 출금계좌 잔액 자동 기록 (입금 내역 역산용). 자체적으로 20분 간격을 지키며, 실패해도 다른 결과에 영향 없음.
  const balanceSnapshot = await snapshotBalanceIfDue();
  // 폐쇄몰(2026-11-24): 결제 대기 30분 자동 취소 · 배송 완료 7일 자동 구매 확정 · 포인트 유효기간 소멸
  // 폐쇄몰 표가 없는 DB 에서는 오류만 담고 넘어간다(다른 정리에 영향 없음).
  const mall = await (async () => {
    try {
      const { autoConfirmMallOrders, cancelStalePendingMallOrders, expireMallPoints } = await import("@/lib/mall/core");
      const { prisma } = await import("@/lib/prisma");
      const cancelled = await cancelStalePendingMallOrders(prisma);
      const confirmed = await autoConfirmMallOrders(prisma);
      const pointsExpired = await expireMallPoints(prisma);
      return { cancelled, confirmed, pointsExpired };
    } catch (e: any) {
      return { error: String(e?.message || e) };
    }
  })();
  return NextResponse.json({ ok: true, deleted, livePointsWatch, balanceSnapshot, mall });
}
