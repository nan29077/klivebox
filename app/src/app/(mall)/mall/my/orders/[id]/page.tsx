import { firstParams } from "@/lib/firstParams";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import OrderDetailView from "@/components/mall/OrderDetailView";
import { prisma } from "@/lib/prisma";
import { getSessionUser, mallDemo, mallReady } from "@/lib/mall/server";
import { DEMO_ORDERS } from "@/lib/mall/demo-my";
import { serializeOrder } from "@/lib/mall/orderView";

export const dynamic = "force-dynamic";

export default async function MallOrderDetail({ params, searchParams }: { params: { id: string }; searchParams: { paid?: string; payFail?: string } }) {
  searchParams = firstParams(searchParams);
  const user = await getSessionUser();
  if (!user) redirect(`/mall/login?callbackUrl=/mall/my/orders/${params.id}`);
  let view;
  if (await mallDemo()) {
    // 미리보기 예시 주문
    view = DEMO_ORDERS.find((x) => x.id === params.id);
    if (!view) notFound();
  } else {
    if (!(await mallReady())) notFound();
    const o = await prisma.mallOrder.findFirst({ where: { id: params.id, userId: user.id, groupSellerId:null }, include: { items: true } });
    if (!o) notFound();
    view = serializeOrder(o);
  }
  return (
    <div className="px-4 pt-4">
      <div className="mx-auto mb-4 max-w-2xl">
        <Link href="/mall/my" className="inline-flex items-center text-sm text-gray-500"><ChevronLeft className="h-4 w-4" />주문 내역</Link>
      </div>
      <OrderDetailView initial={view} justPaid={searchParams.paid === "1"} payFail={searchParams.payFail ?? null} />
    </div>
  );
}
