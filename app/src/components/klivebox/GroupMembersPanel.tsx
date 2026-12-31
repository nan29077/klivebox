import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { myGroupStore } from "@/lib/klivebox/group";
import { groupSellerRoutes as routes } from "@/lib/klivebox/groupRoutes";
import ShowMore, { listLimit } from "@/components/klivebox/ShowMore";
import { dateText } from "@/lib/klivebox/storefrontDisplay";

async function changeMember(admin: boolean, form: FormData) {
  "use server";
  const session = await auth();
  if (admin && (session?.user.role !== "SUPER_ADMIN" || session.user.mfaRequired)) return;
  const sellerId = admin ? String(form.get("sellerId") || "") : (await myGroupStore()).sellerId;
  const userId = String(form.get("userId") || "");
  await prisma.groupMember.updateMany({ where: { sellerId, userId }, data: { blocked: form.get("blocked") === "1" } });
  revalidatePath(admin ? "/admin/group-members" : routes.members);
}

export default async function GroupMembersPanel({ sellerId, admin = false, query = "", n }: { sellerId?: string; admin?: boolean; query?: string; n?: string }) {
  const limit = listLimit(n);
  const term = query.trim().slice(0, 80);
  const found = await prisma.groupMember.findMany({ where: {
    sellerId,
    ...(term ? { OR: [{user:{name:{contains:term}}},{user:{email:{contains:term}}},{store:{seller:{shopName:{contains:term}}}}] } : {})
  }, take: limit + 1, orderBy: { lastVisitAt: "desc" }, include: {
    user: { select: { name: true, email: true } }, store: { select: { seller: { select: { shopName: true } } } }
  } });
  const members = found.slice(0, limit);
  return <section className="rounded-2xl border border-gray-100 bg-white p-4 sm:p-6">
    <form className="mb-4 flex flex-wrap gap-2"><input className="input-field max-w-72" name="q" defaultValue={term} maxLength={80} placeholder="이름·이메일로 검색"/><button className="rounded-lg border px-4">검색</button></form>
    {members.length === 0 && <p className="text-sm text-gray-500">조회된 공동구매 몰 회원이 없습니다.</p>}
    <div className="grid gap-3 md:grid-cols-2">{members.map(m=><article key={m.sellerId + m.userId} className="min-w-0 rounded-xl border border-gray-200 p-4">
      {admin && <p className="text-xs font-medium text-indigo-700">{m.store.seller.shopName}</p>}
      <div className="flex flex-wrap justify-between gap-1"><b>{m.user.name || "구매 회원"}</b><span className="text-xs">{m.blocked ? "이용 제한" : "정상"}</span></div>
      <p className="break-all text-sm text-gray-600">{m.user.email.endsWith("@klivebox.test") ? "테스트 계정" : m.user.email}</p>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-gray-600">
        <div><dt>가입일</dt><dd>{dateText(m.joinedAt)}</dd></div><div><dt>최근 로그인</dt><dd>{dateText(m.lastVisitAt)}</dd></div>
        <div><dt>쿠폰 이용</dt><dd>{m.couponUsedAt ? dateText(m.couponUsedAt) : "기록 없음"}</dd></div>
      </dl>
      <form action={changeMember.bind(null, admin)} className="mt-3"><input type="hidden" name="sellerId" value={m.sellerId}/><input type="hidden" name="userId" value={m.userId}/><input type="hidden" name="blocked" value={m.blocked ? "0" : "1"}/><button className="rounded-lg border px-3 py-2 text-sm">{m.blocked ? "제한 해제" : "이용 제한"}</button></form>
    </article>)}</div>
    <div className="mt-3"><ShowMore more={found.length > limit} limit={limit} params={{ q: term }}/></div>
  </section>;
}
