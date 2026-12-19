import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import AdminAlimtalkClient from "./AdminAlimtalkClient";
import AlimtalkChargeHistory from "@/components/admin/AlimtalkChargeHistory";
import { Tabs } from "@/components/ui/Tabs";
import { roleHome } from "@/lib/roleHome";

export default async function AdminAlimtalkPage({ searchParams }: { searchParams?: { tab?: string } }) {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  const role = (session.user as any).role;
  // 2026-12-03: 알림톡 관리는 최고관리자 전용 (파트너 허용 제거). 다른 역할은 자기 첫 화면으로
  if (role !== "SUPER_ADMIN") redirect(roleHome(role).href);
  // 2026-12-20: 셀러 카드 충전 기록을 보는 '충전 결제 내역' 탭
  const tab = searchParams?.tab === "charges" ? "charges" : "send";
  return (
    <div>
      <Tabs
        items={[{ key: "send", label: "발송·템플릿 관리" }, { key: "charges", label: "충전 결제 내역" }]}
        value={tab}
        hrefs={{ send: "/admin/alimtalk", charges: "/admin/alimtalk?tab=charges" }}
        ariaLabel="알림톡 관리"
        className="mb-5"
      />
      {tab === "charges" ? (
        <div className="animate-fade-in">
          <div className="mb-4">
            <h1 className="text-xl font-bold text-gray-900">알림톡 충전 결제 내역</h1>
            <p className="text-sm text-gray-500 mt-0.5">셀러가 카드로 알림톡을 충전한 기록이에요. 결제가 끝나면 종 알림으로도 알려 드려요.</p>
          </div>
          <AlimtalkChargeHistory />
        </div>
      ) : (
        <AdminAlimtalkClient isSuperAdmin={role === "SUPER_ADMIN"} />
      )}
    </div>
  );
}
