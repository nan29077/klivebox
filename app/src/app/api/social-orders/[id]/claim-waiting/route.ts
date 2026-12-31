import { ORDER_BUSY_MESSAGE, isDbBusy, transactionWithRetry } from "@/lib/txRetry";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseQuickProductItems } from "@/lib/quickProduct";
import {
  QuickStockShortageError,
  reserveQuickStockInTx,
  toQuickStockOps,
} from "@/lib/quickProductStock";

export const dynamic = "force-dynamic";

/**
 * POST — 대기 주문서를 일반 주문서로 전환한다 (구매자의 "주문 진행").
 *
 * 대기 주문서는 접수만 되어 있고 재고를 잡고 있지 않다.
 * 재고가 복원되어 알림을 받은 구매자가 이 API 를 부르는 시점에 비로소 선점한다.
 *
 * 동시성: 알림을 받은 대기자가 여러 명일 수 있고, 같은 사람이 버튼을 두 번 누를 수도 있다.
 *   1) isWaiting=true 인 건만 조건부로 먼저 전이시켜(count===1) 중복 진입을 막고
 *   2) 그 뒤에 재고를 조건부 차감한다. 부족하면 트랜잭션째 롤백되어 대기 상태가 유지된다.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } },
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }

    const { id } = await Promise.resolve(params);
    const order = await prisma.socialOrder.findUnique({
      where: { id },
      select: {
        id: true,
        buyerUserId: true,
        isWaiting: true,
        cancelStatus: true,
        paymentStatus: true,
        quickProductItems: true,
      },
    });
    if (!order) {
      return NextResponse.json({ error: "주문서를 찾을 수 없습니다." }, { status: 404 });
    }
    // 주문서를 쓴 본인만 진행할 수 있다.
    if (order.buyerUserId !== session.user.id) {
      return NextResponse.json({ error: "본인 주문서만 진행할 수 있습니다." }, { status: 403 });
    }
    if (!order.isWaiting) {
      return NextResponse.json({ error: "대기 중인 주문서가 아닙니다." }, { status: 400 });
    }
    if (order.cancelStatus === "COMPLETED") {
      return NextResponse.json({ error: "취소된 주문서입니다." }, { status: 400 });
    }

    const ops = toQuickStockOps(parseQuickProductItems(order.quickProductItems));

    await transactionWithRetry(prisma, async (tx) => {
      const flipped = await tx.socialOrder.updateMany({
        where: { id, isWaiting: true, OR: [{ cancelStatus: null }, { cancelStatus: { not: "COMPLETED" } }] },
        data: { isWaiting: false },
      });
      // 이미 다른 요청이 진행시켰다 — 재고를 두 번 차감하지 않는다.
      if (flipped.count !== 1) return;
      if (ops.length > 0) await reserveQuickStockInTx(tx, ops);
    });

    return NextResponse.json({ success: true, id, isWaiting: false });
  } catch (e: any) {
    // 알림을 받고 들어왔지만 그새 다른 대기자가 먼저 가져간 경우.
    if (e instanceof QuickStockShortageError) {
      return NextResponse.json(
        { error: e.message, code: "STOCK_SHORTAGE", productName: e.productName },
        { status: 409 },
      );
    }
    if (isDbBusy(e)) return NextResponse.json({ error: ORDER_BUSY_MESSAGE, code: "BUSY" }, { status: 503 });
    console.error("[social-orders claim-waiting]", e?.name, e?.code ?? "", e?.message || e);
    return NextResponse.json({ error: "주문 진행에 실패했습니다." }, { status: 500 });
  }
}
