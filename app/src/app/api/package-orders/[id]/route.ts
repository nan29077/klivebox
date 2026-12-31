import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { transactionWithRetry } from "@/lib/txRetry";

export const dynamic = "force-dynamic";

/**
 * 패키지 주문 처리(최고관리자) — paid: 입금 확인, cancel: 주문 취소(재고 되돌리기).
 * 패키지 주문은 접수 뒤 담당자가 입금을 확인하는 방식인데 확인·취소할 곳이 없어 재고가 묶이고
 * 배송 관리에도 나타나지 않았다.
 */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  if (session.user.role !== "SUPER_ADMIN") return NextResponse.json({ error: "최고관리자만 처리할 수 있어요." }, { status: 403 });

  const body = await request.json().catch(() => null);
  const action = body?.action;
  if (action !== "paid" && action !== "cancel") return NextResponse.json({ error: "처리 종류가 올바르지 않습니다." }, { status: 400 });

  const problem = await transactionWithRetry(prisma, async (tx) => {
    await tx.$queryRaw`SELECT id FROM package_order_items WHERE id = ${params.id} FOR UPDATE`;
    const order = await tx.packageOrderItem.findUnique({ where: { id: params.id }, include: { purchaseOrders: { select: { status: true } } } });
    if (!order) return { error: "주문을 찾을 수 없습니다.", status: 404 };
    if (order.status === "CANCELLED") return { error: "이미 취소된 주문이에요.", status: 409 };
    if (action === "paid") {
      if (order.status === "PAID") return { error: "이미 입금 확인한 주문이에요.", status: 409 };
      await tx.packageOrderItem.update({ where: { id: order.id }, data: { status: "PAID", paidAt: new Date() } });
      return null;
    }
    if (order.purchaseOrders.some((p) => p.status === "SHIPPED" || p.status === "COMPLETED"))
      return { error: "이미 배송을 시작한 구성품이 있어 취소할 수 없어요.", status: 409 };
    await tx.packageOrderItem.update({ where: { id: order.id }, data: { status: "CANCELLED" } });
    await tx.packageProduct.update({ where: { id: order.packageId }, data: { stock: { increment: order.quantity } } });
    return null;
  });
  if (problem) return NextResponse.json({ error: problem.error }, { status: problem.status });
  return NextResponse.json({ ok: true, status: action === "paid" ? "PAID" : "CANCELLED" });
}
