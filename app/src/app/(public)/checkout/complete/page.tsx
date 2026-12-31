import { firstParams } from "@/lib/firstParams";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getShopAwareLoginPath } from "@/lib/shopLoginRedirect";
import { verifyGuestOrderCookie } from "@/lib/guestOrder";
import { orderShippingNotice } from "@/lib/shippingBundle";
import { canAbandonPayment } from "@/lib/paymentAbandon";
import CheckoutCompleteClient from "./CheckoutCompleteClient";

export const dynamic = "force-dynamic";

export default async function CheckoutCompletePage({
  searchParams,
}: {
  searchParams: { orderId?: string; status?: string; msg?: string };
}) {
  searchParams = firstParams(searchParams);
  const session = await auth();

  const { orderId, status, msg } = searchParams;
  if (!orderId) redirect("/");

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      orderNumber: true,
      finalAmount: true,
      discountAmount: true,
      paymentStatus: true,
      userId: true,
      guestToken: true,
      pgTid: true,
      pgProvider: true,
    },
  });
  if (!order) redirect("/");

  // 회원 주문 — 세션 본인 확인. 게스트 주문 — 주문 생성 시 발급된 쿠키 토큰 확인.
  const isGuestOrder = !order.userId;
  if (isGuestOrder) {
    if (!verifyGuestOrderCookie(order)) redirect("/");
  } else {
    if (!session) redirect(getShopAwareLoginPath());
    if (order.userId !== session.user!.id) redirect("/");
  }

  // 상태가 PENDING 이면 client 가 폴링하여 ONGI 등 비동기 콜백 결과를 기다린다.
  return (
    <CheckoutCompleteClient
      initialOrder={{
        id: order.id,
        orderNumber: order.orderNumber,
        finalAmount: Number(order.finalAmount),
        discountAmount: Number(order.discountAmount),
        paymentStatus: order.paymentStatus,
        pgTid: order.pgTid,
      }}
      shippingNotice={await orderShippingNotice(order.id)}
      initialStatusQuery={order.paymentStatus === "PENDING" && order.pgProvider ? null : status ?? null}
      initialMsg={msg ?? null}
      // 간편계좌·해외 결제창만 열고 아직 결제하지 않은 주문은 여기서 바로 그만둘 수 있다
      canAbort={order.paymentStatus === "PENDING" && !!order.pgProvider && canAbandonPayment(order)}
      isGuest={isGuestOrder}
    />
  );
}
