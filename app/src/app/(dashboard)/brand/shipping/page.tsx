import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { BRAND_ACCOUNTS_ENABLED } from "@/lib/accountLabels";
import { PageHeader } from "@/components/ui/PageHeader";
import ShippingManagerClient from "@/components/shared/ShippingManagerClient";

export const dynamic = "force-dynamic";

// 송장관리 (2026-12-02) — 택배사·3PL 송장 엑셀 출력 + 송장번호 일괄 반영
export default async function ShippingPage() {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  if ((session?.user as { role?: string } | undefined)?.role !== "BRAND_ADMIN" || !BRAND_ACCOUNTS_ENABLED) redirect("/");
  return (
    <div className="animate-fade-in">
      <PageHeader title="송장관리" description="우리 브랜드 상품이 담긴 주문을 택배사 양식 엑셀로 정리하고, 송장번호를 한 번에 넣어요." />
      <ShippingManagerClient kind="BRAND" />
    </div>
  );
}
