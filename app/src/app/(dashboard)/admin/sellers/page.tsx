import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import AdminSellersClient from "@/components/admin/AdminSellersClient";
import { getAdminSellers } from "@/lib/adminSellers";
import { sellerOriginMap } from "@/lib/sellerOrigin";
import { displayAccountName } from "@/lib/accountDisplay";
import { AGENCY_LABEL, MALL_NAME, PARTNER_LABEL, SELLER_SERVICE_NAME } from "@/lib/accountLabels";

export const dynamic = "force-dynamic";

// 셀러 관리 (2026-11-26 K 라이브 박스): 라이브 셀러(K 라이브 박스 가입) / 인플루언서 셀러(K 브랜드몰 가입)로 나눠 관리한다.
// 외부(손님·셀러 화면)에서는 둘 다 '셀러'로만 보인다 — 이 구분은 최고관리자 화면에서만.
const TABS = [
  { key: "live", label: "라이브 셀러", sub: `${SELLER_SERVICE_NAME} 가입` },
  { key: "group", label: "공동구매 셀러", sub: "공동구매 몰" },
  { key: "influencer", label: "인플루언서 셀러", sub: `${MALL_NAME} 가입` },
] as const;

export default async function AdminSellersPage({ searchParams }: { searchParams: { tab?: string } }) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");
  const tab = TABS.find(t=>t.key === searchParams.tab)?.key || "live";

  const [all, middleAdmins] = await Promise.all([
    getAdminSellers(),
    prisma.middleAdminProfile.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const om = await sellerOriginMap(prisma, all.map((s: any) => s.userId));
  // 2026-11-28 에이전시가 직접 등록한 셀러 표시(승인 대기 줄에 "에이전시 ○○ 등록")
  const regs: { userId: string }[] = await (prisma as any).kliveboxAgencySellerReg?.findMany({ where: { userId: { in: all.map((s: any) => s.userId) } }, select: { userId: true } }).catch(() => []) ?? [];
  const regSet = new Set(regs.map((r) => r.userId));
  const sellers: any[] = all.map((s: any) => {
    const o = om.get(s.userId);
    return { ...s, middleAdminName: displayAccountName(s.middleAdminName), origin: o?.origin ?? "KLIVEBOX", kliveboxEnabled: o?.kliveboxEnabled ?? true, agencyName: o?.agencyName ?? null, registeredByAgency: regSet.has(s.userId) };
  });
  const live = sellers.filter((s) => !s.groupSeller && s.origin === "KLIVEBOX");
  const group = sellers.filter(s=>s.groupSeller);
  const inf = sellers.filter((s) => !s.groupSeller && s.origin === "BRANDMALL");
  const list = {influencer:inf,group,live}[tab];
  const count = { group:group.length, live: live.length, influencer: inf.length };
  const stat = {
    total: list.length,
    partner: list.filter((s) => s.middleAdminId).length,
    agency: list.filter((s) => s.agencyName).length,
    kliveboxOn: list.filter((s) => s.kliveboxEnabled).length,
  };

  return (
    <div className="animate-fade-in">
      <div className="mb-4">
        <h1 className="text-lg sm:text-xl font-bold text-gray-900">셀러 관리</h1>
        <p className="mt-0.5 text-xs sm:text-sm text-gray-500">
          승인된 셀러의 판매 방식과 소속을 관리하세요.
        </p>
      </div>

      <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-gray-100 p-1 sm:w-fit sm:grid-cols-[repeat(3,minmax(150px,auto))]" role="tablist" aria-label="셀러 종류">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "live" ? "/admin/sellers" : "/admin/sellers?tab=" + t.key}
            role="tab"
            aria-selected={tab === t.key}
            className={`flex min-h-[44px] flex-col items-center justify-center rounded-lg px-2 py-1.5 text-center leading-tight ${tab === t.key ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200" : "text-gray-500 hover:text-gray-800"}`}
            data-testid={`seller-tab-${t.key}`}
          >
            <span className="text-[13px] font-semibold">
              {t.label} <span className="text-gray-400">{count[t.key]}</span>
            </span>
            <span className="text-[11px] text-gray-500">{t.sub}</span>
          </Link>
        ))}
      </div>

      <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="seller-stats">
        <Stat label="전체" value={`${stat.total}명`} />
        <Link className="flex items-center justify-center rounded-xl border border-brand-200 bg-brand-50 px-3 py-3 text-sm font-bold text-brand-800" href="/admin/seller-approvals">셀러 가입 승인 →</Link>
        <Stat label={`${PARTNER_LABEL} 소속`} value={`${stat.partner}명`} />
        {tab === "influencer" ? <Stat label={`${SELLER_SERVICE_NAME} 이용 승인`} value={`${stat.kliveboxOn}명`} /> : <Stat label={`${AGENCY_LABEL} 소속`} value={`${stat.agency}명`} />}
      </div>

      {tab === "influencer" && (
        <p className="mb-4 rounded-xl bg-pink-50 px-3 py-2 text-xs leading-relaxed text-pink-800">
          {MALL_NAME}에서 가입한 셀러예요. {MALL_NAME} 가입 승인·{SELLER_SERVICE_NAME} 이용 승인은 ‘셀러 가입 승인’에서 처리해요. {SELLER_SERVICE_NAME} 이용 승인을 받아도 이 탭에 그대로 있어요.
        </p>
      )}

      <AdminSellersClient key={tab} sellers={list as any} middleAdmins={middleAdmins.map((m) => ({ id: m.id, name: displayAccountName(m.name) }))} hideHeader />
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-gray-100 bg-white px-3 py-2.5">
      <p className="text-[11px] text-gray-500">{label}</p>
      <p className={`text-base font-bold ${tone ?? "text-gray-900"}`}>{value}</p>
    </div>
  );
}
