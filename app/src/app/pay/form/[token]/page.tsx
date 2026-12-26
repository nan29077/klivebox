import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ORDER_TYPE, normalizeOrderType } from "@/lib/shopOrderForm";
import { countryFromHeaders } from "@/lib/overseasAccess";
import FormPayClient from "./FormPayClient";
import { formShippingNotice, refreshFormShipping } from "@/lib/shippingBundle";

export const dynamic = "force-dynamic";

/**
 * 셀러가 문자로 보낸 결제 링크로 구매자가 여는 카드 결제 페이지.
 *
 * ★ 로그인 필수 (2026-08 변경)
 *   셀러샵은 로그인해야 주문서를 쓸 수 있으므로, 주문서에는 작성한 계정(buyerUserId)이 남는다.
 *   결제 링크도 로그인해야 열리게 해서 "주문한 사람 = 결제하는 사람" 을 보장한다.
 *   예전에는 토큰만 있으면 누구나 열려서, 문자가 잘못 전달되면 남이 결제할 수 있었다.
 *
 *   실제 차단은 결제창 호출(form-launch)에서 서버가 다시 확인한다.
 *   이 화면은 안내를 담당한다.
 */
export default async function PayFormPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const order = await prisma.socialOrder.findUnique({
    where: { payToken: token },
    select: {
      id: true,
      sellerId: true,
      title: true,
      amount: true,
      name: true,
      sellerMemo: true,
      paymentStatus: true,
      orderType: true,
      buyerUserId: true,
    },
  });

  if (!order || normalizeOrderType(order.orderType) !== ORDER_TYPE.CARD) {
    notFound();
  }

  // SocialOrder 에는 셀러 관계가 없어 따로 조회한다.
  // 샵 이름은 안내에, 입금 계좌는 해외 접속자에게 카드 대신 계좌이체를 안내할 때 쓴다.
  const seller = await prisma.sellerProfile.findUnique({
    where: { id: order.sellerId },
    select: {
      shopName: true,
      user: { select: { bankName: true, bankAccount: true, bankHolder: true } },
    },
  });

  const session = await auth();
  const viewerId = (session?.user?.id as string | undefined) ?? null;

  // 주문서를 쓴 뒤 다른 주문을 먼저 결제했으면 배송비가 달라진다 — 작성한 본인이 열 때 지금 기준으로 맞춘다
  const mine = viewerId !== null && viewerId === order.buyerUserId;
  let amount = order.amount != null ? Number(order.amount) : 0;
  if (mine && order.paymentStatus === "PENDING") {
    amount = (await refreshFormShipping(order.id).catch((e) => {
      console.error("[pay/form] 배송비 확인 실패:", (e as Error)?.message ?? e);
      return null;
    })) ?? amount;
  }
  const shippingNotice = mine ? await formShippingNotice(order.id) : null;

  // CDN·프록시가 국가 헤더를 붙여 주면 그것으로 해외 접속을 판단한다 (없으면 화면이 시간대로 판단)
  const serverCountry = countryFromHeaders(headers());

  return (
    <FormPayClient
      token={token}
      title={order.title || "주문건"}
      buyerName={order.name || ""}
      sellerMemo={order.sellerMemo || ""}
      shopName={seller?.shopName || ""}
      amount={amount}
      shippingNotice={shippingNotice}
      alreadyPaid={order.paymentStatus === "PAID"}
      viewerId={viewerId}
      ownerId={order.buyerUserId}
      serverCountry={serverCountry}
      bank={{
        bankName: seller?.user?.bankName ?? null,
        bankAccount: seller?.user?.bankAccount ?? null,
        bankHolder: seller?.user?.bankHolder ?? null,
      }}
    />
  );
}
