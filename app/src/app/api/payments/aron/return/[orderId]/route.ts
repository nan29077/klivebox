import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// 아론 결제창 → 구매자 복귀(frontUrl). 쿼리에 결과가 붙어 오지만 서명이 없으므로
// 주문 상태는 바꾸지 않고 완료 페이지로 넘기기만 한다. 확정은 callback 이 하고,
// 완료 페이지가 주문 상태를 폴링한다.
export async function GET(request: Request, { params }: { params: { orderId: string } }) {
  const url = new URL(request.url);
  const respCode = url.searchParams.get("respCode");
  const base =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.AUTH_URL ||
    url.origin;

  const target = new URL(`${base}/checkout/complete`);
  target.searchParams.set("orderId", params.orderId);
  if (respCode && respCode !== "00") {
    target.searchParams.set("status", "fail");
    target.searchParams.set("msg", url.searchParams.get("respMsg") || "결제가 완료되지 않았습니다.");
  }
  return NextResponse.redirect(target.toString(), 303);
}
