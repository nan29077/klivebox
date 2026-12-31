import { firstParams } from "@/lib/firstParams";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import GroupMembersPanel from "@/components/klivebox/GroupMembersPanel";
export default async function Page({ searchParams }: { searchParams: { q?: string; n?: string } }) {
  searchParams = firstParams(searchParams);
  const session = await auth();
  if (session?.user.role !== "SUPER_ADMIN" || session.user.mfaRequired) redirect("/");
  return <div className="space-y-4"><h1 className="text-xl font-bold">공동구매 몰 회원 관리</h1><GroupMembersPanel admin query={searchParams.q} n={searchParams.n}/></div>;
}
