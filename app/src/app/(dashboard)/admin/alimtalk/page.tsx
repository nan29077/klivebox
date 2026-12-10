import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import AdminAlimtalkClient from "./AdminAlimtalkClient";
import { roleHome } from "@/lib/roleHome";

export default async function AdminAlimtalkPage() {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  const role = (session.user as any).role;
  // 2026-12-03: 알림톡 관리는 최고관리자 전용 (파트너 허용 제거). 다른 역할은 자기 첫 화면으로
  if (role !== "SUPER_ADMIN") redirect(roleHome(role).href);
  return <AdminAlimtalkClient isSuperAdmin={role === "SUPER_ADMIN"} />;
}
