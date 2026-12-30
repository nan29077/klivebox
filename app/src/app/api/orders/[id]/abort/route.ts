import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { voidPendingOrder } from "@/lib/orderStock";
import { canAbandonPayment } from "@/lib/paymentAbandon";
import { canAccessOrder } from "@/lib/guestOrder";

export const dynamic = "force-dynamic";

// 결제 시작 전/중 사용자가 취소했거나 결제 준비가 실패한 경우, PENDING 주문을 정리.
// 선점했던 재고·캠페인 카운터·추천 커미션도 함께 롤백한다. (lib/orderStock)
// 비회원 주문은 주문 생성 시 발급된 게스트 쿠키 토큰으로 본인 확인한다.
export async function POST(_request: Request, { params }: { params: { id: string } }) {
  const session = await auth();

  const order = await prisma.order.findUnique({
    where: { id: params.id },
    select: { id: true, userId: true, guestToken: true, pgProvider: true, pgTid: true, paidAt: true },
  });
  if (!order) {
    return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
  }
  if (!canAccessOrder(order, session?.user?.id)) {
    return NextResponse.json({ error: "본인 주문만 취소할 수 있습니다." }, { status: 403 });
  }

  // 간편계좌·해외결제는 결제창을 연 표시(pgProvider)가 있어도 결제 통지가 없으면 구매자가 그만둘 수 있다.
  // 그 뒤에 결제 통지가 오면 주문을 되살리지 않고 최고관리자에게 환불하라고 알린다.
  const opened = order.pgProvider && canAbandonPayment(order) ? order.pgProvider : null;
  const result = await voidPendingOrder(order.id, opened ? { cancelReason: "구매자가 결제를 그만둠" } : {}, opened);

  if (result === "VERIFY") {
    return NextResponse.json({ code: "VERIFY", error: "승인 여부를 확인 중이에요. 주문 상태를 먼저 확인해 주세요." }, { status: 409 });
  }
  if (result === "COMPLETED") {
    return NextResponse.json({ error: "이미 결제 완료된 주문은 취소 API로 처리하세요." }, { status: 400 });
  }
  if (result === "NOT_FOUND") {
    return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
  }
  // ALREADY — 이미 취소된 주문. 재고는 앞선 호출이 복원했으므로 여기서 다시 복원하지 않는다.
  if (result === "ALREADY") {
    return NextResponse.json({ ok: true, alreadyCancelled: true });
  }

  return NextResponse.json({ ok: true });
}
