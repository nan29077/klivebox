import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import PackagePurchaseOrdersClient from "@/components/shared/PackagePurchaseOrdersClient";
import { PageHeader } from "@/components/ui/PageHeader";

export const dynamic = "force-dynamic";

export default async function SellerPackagePurchaseOrdersPage() {
  const session = await auth();
  if (session?.user?.role !== "SELLER") redirect("/");

  // 셀러: 본인이 등록한 패키지의 CREATOR 발주서
  const purchaseOrders = await prisma.packagePurchaseOrder.findMany({
    where: {
      recipientId: session.user.id,
    },
    include: {
      packageOrderItem: {
        include: {
          package: {
            select: { id: true, name: true, packagePrice: true },
          },
        },
      },
      recipient: { select: { id: true, name: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const serialized = purchaseOrders.map((po) => ({
    ...po,
    amount: Number(po.amount),
    createdAt: po.createdAt.toISOString(),
    updatedAt: po.updatedAt.toISOString(),
    packageOrderItem: {
      ...po.packageOrderItem,
      packagePrice: Number(po.packageOrderItem.packagePrice),
      paidAt: po.packageOrderItem.paidAt?.toISOString() || null,
      createdAt: po.packageOrderItem.createdAt.toISOString(),
      updatedAt: po.packageOrderItem.updatedAt.toISOString(),
      package: {
        ...po.packageOrderItem.package,
        packagePrice: Number(po.packageOrderItem.package.packagePrice),
      },
    },
  }));

  return (
    <div className="animate-fade-in">
      <PageHeader title="패키지 발주서" description="내가 등록한 패키지 상품의 발주서입니다." />
      <PackagePurchaseOrdersClient purchaseOrders={serialized} role="SELLER" />
    </div>
  );
}
