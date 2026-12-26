import { Icon } from "@/components/shared/Icon";
import BrandLogo from "@/components/shared/BrandLogo";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { formShippingNotice } from "@/lib/shippingBundle";

export const dynamic = "force-dynamic";

// 카드 결제 주문서 결제 결과 화면
export default async function PayFormDonePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ status?: string; msg?: string }>;
}) {
  const { token } = await params;
  const { status, msg } = await searchParams;

  const order = token
    ? await prisma.socialOrder.findUnique({
        where: { payToken: token },
        select: { id: true, title: true, amount: true, paymentStatus: true },
      })
    : null;

  const paid = status === "success" || order?.paymentStatus === "PAID";
  const shippingNotice = order && paid ? await formShippingNotice(order.id) : null;
  const amount = order?.amount != null ? Number(order.amount) : 0;

  return (
    <div className="min-h-screen bg-[#f8faff] flex items-center justify-center px-5 py-8">
      <div className="w-full max-w-[400px] bg-white rounded-3xl border border-brand-200 shadow-[0_10px_40px_rgba(120,90,20,0.10)] overflow-hidden">
        <div className="bg-[#f8faff] border-b border-brand-200 px-6 pt-8 pb-6 text-center">
          <div
            className={`w-[132px] h-[104px] mx-auto rounded-2xl bg-white border-[6px] flex items-center justify-center ${
              paid ? "border-[#1f66d6]" : "border-red-300"
            }`}
            role="img"
            aria-label={paid ? "결제 완료" : "결제 미완료"}
          >
            {paid ? (
              <Icon name="CircleCheck" size={48} className="text-brand-700" />
            ) : (
              <Icon name="CircleAlert" size={48} className="text-red-500" />
            )}
          </div>
          <p className="mt-3 text-[19px] font-extrabold text-gray-900 tracking-tight">
            {paid ? "결제 완료" : "결제 미완료"}
          </p>
          <BrandLogo className="h-6 w-auto mx-auto mt-3" />
        </div>

        <div className="px-6 py-6 text-center">
          {order?.title && <p className="text-[14px] font-bold text-gray-800">{order.title}</p>}

          {paid && amount > 0 && (
            <p className="text-[30px] leading-none font-extrabold text-[#0042a6] mt-3 tabular-nums">
              {amount.toLocaleString("ko-KR")}
              <span className="text-[17px] font-bold ml-1">원</span>
            </p>
          )}

          {shippingNotice && (
            <p className="mt-4 rounded-xl bg-brand-50 px-4 py-3 text-[12.5px] font-semibold leading-relaxed text-brand-800" data-shipping-notice>
              {shippingNotice}
            </p>
          )}

          {!paid && msg && <p className="text-[13px] text-red-500 mt-3">{msg}</p>}

          <p className="text-[12.5px] text-gray-400 mt-5 leading-relaxed">
            {paid
              ? "셀러가 확인 후 배송을 준비합니다."
              : "다시 시도하시거나 셀러에게 문의해 주세요."}
          </p>

          {!paid && token && (
            <Link
              href={`/pay/form/${token}`}
              className="mt-6 inline-flex w-full items-center justify-center py-4 bg-[#1f66d6] hover:bg-[#0050c8] text-white font-extrabold text-[15px] rounded-full transition-colors"
            >
              다시 결제하기
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
