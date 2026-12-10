import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import AdminTaxClient from "@/components/admin/AdminTaxClient";

export const dynamic = "force-dynamic";

// 세무관리 — 셀러 세무유형, 세금계산서, 정산명세서, 부가세신고, 지급명세서, 비사업자 모니터링, 세무기장 자료
export default async function AdminTaxPage() {
  const session = await auth();
  if ((session?.user as any)?.role !== "SUPER_ADMIN") redirect("/");

  return (
    <div className="animate-fade-in">
      <AdminTaxClient />
    </div>
  );
}
