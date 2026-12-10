// 최고관리자 전용 화면 보호 (2026-12-03)
// - "use client" 로만 된 관리자 화면은 서버에서 역할을 확인하지 않아, 다른 역할이 주소를 직접 열면
//   화면 틀만 보였다(데이터는 API 권한 확인에 막혀 보이지 않음). 그런 화면 폴더의 layout.tsx 에서 부른다.
// - 비로그인은 로그인 화면으로, 다른 역할은 자기 첫 화면으로 보낸다.
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { roleHome } from "@/lib/roleHome";

export async function requireSuperAdminPage() {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  const role = (session.user as any).role;
  if (role !== "SUPER_ADMIN") redirect(roleHome(role).href);
}
