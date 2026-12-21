"use client";
import AppDownload from "@/components/seller/klive/AppDownload";
import SellerReviewDesk from "@/components/account/SellerReviewDesk";
// 에이전시 화면 (2026-11-28, K 라이브 박스)
//  - 승인 대기: 신청 내용·진행 상태 / 반려: 사유 + 고쳐서 다시 신청 / 승인: 아래 메뉴
//  - 구매자 개인정보는 보이지 않는다. 수수료율·셀러 소속 변경은 최고관리자만.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { signOut } from "next-auth/react";
import { BarChart3, Building2, ChevronRight, Copy, Download, Link2, QrCode, Radio, Share2, UserPlus, Users, Wallet, type LucideIcon } from "lucide-react";
import BrandLogo from "@/components/shared/BrandLogo";
import DashboardShell from "@/components/shared/DashboardShell";
import NotificationBell from "@/components/shared/NotificationBell";
import type { NavItem } from "@/components/shared/SidebarNavLinks";
import { useAppDialog } from "@/components/shared/AppDialog";
import { AGENCY_LABEL, MALL_NAME, SELLER_SERVICE_NAME } from "@/lib/accountLabels";
import OrgOccupationField from "@/components/account/OrgOccupationField";
import AgencyPartnersTab from "@/components/agency/AgencyPartnersTab";
import HostLiveChannel from "@/components/live/HostLiveChannel";
import { liveRoomPath } from "@/lib/live/share";
import PointDebtBanner from "@/components/shared/PointDebtBanner";
import { composeOrgOccupation, orgOccupationError, splitOrgOccupation, type OrgOccupationPick } from "@/lib/orgOccupation";

const ACCENT = "#0050c8";
const won = (v: number) => `${Math.round(v || 0).toLocaleString("ko-KR")}원`;
const man = (v: number) => (Math.abs(v) >= 10000 ? `${Math.round(v / 1000) / 10}만` : `${Math.round(v).toLocaleString("ko-KR")}`);
const card = "rounded-xl border border-gray-100 bg-white";
const input = "h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-[15px] outline-none focus:border-[#0050c8] sm:h-10 sm:text-sm";
const SOFT = "bg-[#e8f1ff] text-[#0050c8] ring-1 ring-inset ring-[#c9dcfb] hover:bg-[#d9e8ff]";
const PRIMARY = "bg-[#0050c8] text-white hover:bg-[#0046b0]";
const btn = "inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold disabled:opacity-50";
const SETTLE: Record<string, string> = { INVOICE: "계산서 발행", DONATION: "기부 처리", OTHER: "기타" };
const kstMonth = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7);
const shiftMonth = (m: string, diff: number) => {
  const [y, mm] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mm - 1 + diff, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const monthLabel = (m: string) => `${Number(m.slice(5))}월`;

type Agency = { id: string; name: string; code: string; managerName: string | null; phone: string | null; email: string | null; settleMethod: string; bankName: string | null; accountMasked: string | null; accountHolder: string | null; isActive: boolean; memo: string | null };
type Seller = { userId: string; sellerId: string | null; name: string; shopName: string | null; slug: string | null; email: string | null; phone: string | null; status: "ACTIVE" | "PENDING" | "INACTIVE"; registeredByAgency: boolean; isLive: boolean; liveCode: string | null; liveCount: number; lastLiveAt: string | null; subscribers: number; joinedAt: string; mainSales: number; mallSales: number };
type Dash = {
  month: string;
  /** 2026-12-04 파트너 소속 에이전시면 소속 파트너·수수료(판매가 기준) */
  partnerAgency?: { partnerName: string | null; rate: number } | null;
  /** 2026-12-08 소속 파트너 전체(여러 곳 가능) */
  partners?: { middleAdminId?: string; partnerName: string | null; rate: number; status: string }[];
  mainChannel: boolean;
  rates: { main: number; mall: number };
  current: { mainSales: number; mallSales: number; mainFee: number; mallFee: number; totalFee: number; mainClawback: number; mallClawback: number };
  previous: { mainSales: number; mallSales: number; totalFee: number };
  trend: { month: string; mainSales: number; mallSales: number; fee: number }[];
  sellers: Seller[];
  payouts: { month: string; channel: string; sales: number; rate: number; amount: number; paidAt: string; memo: string | null }[];
  invite: { linkVisits: number; registered: number; signedUp: number; approved: number };
};
type Me = { loggedIn: boolean; isAgency: boolean; paused?: boolean; status?: "PENDING" | "APPROVED" | "REJECTED"; rejectReason?: string | null; appliedAt?: string; agency?: Agency; occupation?: string | null; bizNumber?: string | null; dashboard?: Dash; error?: string };
type Tab = "home" | "approvals" | "sellers" | "register" | "invite" | "sales" | "payouts" | "partners" | "live" | "settings";
const TABS: (Omit<NavItem, "href"> & { key: Tab })[] = [
  { key: "home", label: "대시보드", iconName: "Dashboard" },
  { key: "approvals", label: "셀러 가입 승인", iconName: "Certified", group: "셀러 관리" },
  { key: "sellers", label: "소속 셀러", iconName: "Store", group: "셀러 관리" },
  { key: "register", label: "셀러 등록", iconName: "InviteFriend", group: "셀러 관리" },
  { key: "invite", label: "초대·홍보", iconName: "Megaphone", group: "셀러 관리" },
  { key: "live", label: "라이브 커머스", iconName: "Live", group: "셀러 관리" },
  { key: "sales", label: "매출·수수료", iconName: "Chart", group: "매출·정산" },
  { key: "payouts", label: "정산·출금", iconName: "Wallet", group: "매출·정산" },
  { key: "partners", label: "파트너 지정", iconName: "LinkShorten", group: "에이전시 관리" },
  { key: "settings", label: "설정", iconName: "Settings", group: "에이전시 관리" },
];
const tabHref = (tab: Tab) => tab === "home" ? "/agency" : `/agency?tab=${tab}`;
const navItems = TABS.map(({ key, ...item }) => ({ ...item, href: tabHref(key) }));
const agencyRole = {
  label: AGENCY_LABEL,
  labelEn: "Agency Console",
  color: "text-blue-600 bg-blue-50",
  gradient: "from-blue-500 to-indigo-600",
};

async function api(path: string, body?: unknown) {
  const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "처리하지 못했어요.");
  return j;
}

export default function AgencyApp({
  user, children,
}: {
  children?: React.ReactNode;
  user: { name?: string | null; email?: string | null; avatar?: string | null };
}) {
  const [me, setMe] = useState<Me | null>(null);
  const [err, setErr] = useState("");
  const searchParams = useSearchParams();
  const tab = TABS.find(({ key }) => key === searchParams?.get("tab"))?.key ?? "home";
  const load = useCallback(async () => {
    try {
      setMe(await api("/api/agency/me"));
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (err) return <Center><p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{err}</p></Center>;
  if (!me) return <Center><p className="text-sm text-gray-500">불러오는 중…</p></Center>;
  if (!me.isAgency)
    return (
      <Center>
        <div className={`${card} max-w-md p-6 text-center`} data-testid="agency-not-agency">
          <Building2 className="mx-auto mb-3 h-10 w-10" style={{ color: ACCENT }} />
          <h1 className="text-lg font-bold text-gray-900">{AGENCY_LABEL} 계정이 아니에요</h1>
          <p className="mt-2 text-sm text-gray-600">{AGENCY_LABEL}로 활동하려면 {SELLER_SERVICE_NAME} 회원가입에서 ‘{AGENCY_LABEL}’로 가입 신청해 주세요.</p>
          <div className="mt-5 flex justify-center gap-2">
            <Link href="/" className={`${btn} border border-gray-300 text-gray-700`}>홈으로</Link>
            <button className={`${btn} ${SOFT}`} onClick={() => signOut({ callbackUrl: "/auth/register?for=business&role=AGENCY" })}>로그아웃하고 {AGENCY_LABEL} 가입</button>
          </div>
        </div>
      </Center>
    );
  if (me.paused)
    return (
      <Center>
        <div className={`${card} max-w-md p-6 text-center`} data-testid="agency-paused">
          <Building2 className="mx-auto mb-3 h-10 w-10 text-gray-400" />
          <h1 className="text-lg font-bold text-gray-900">지금은 쉬는 중이에요</h1>
          <p className="mt-2 text-sm text-gray-600">{me.agency?.name} {AGENCY_LABEL} 계정이 잠시 꺼져 있어요. 다시 사용하려면 {SELLER_SERVICE_NAME} 고객센터(최고관리자)에 문의해 주세요.</p>
          <button onClick={() => signOut({ callbackUrl: "/" })} className="mt-5 text-sm text-gray-500 underline">로그아웃</button>
        </div>
      </Center>
    );
  if (me.status !== "APPROVED" || !me.dashboard) return <Waiting me={me} reload={load} />;

  const d = me.dashboard;
  const agency = me.agency!;
  return (
    <div data-testid="agency-app">
      <DashboardShell items={navItems} role={agencyRole} user={{ ...user, name: user.name || agency.name }}>
        {tab === "home" && <HomeTab d={d} agency={agency} />}
        {tab === "approvals" && <SellerReviewDesk onChange={load} />}
        {tab === "sellers" && <SellersTab sellers={d.sellers} />}
        {tab === "register" && <RegisterTab reload={load} partners={d.partners ?? []} />}
        {tab === "invite" && <InviteTab agency={agency} d={d} />}
        {tab === "sales" && <SalesTab mainChannel={d.mainChannel} />}
        {tab === "payouts" && <PayoutsTab d={d} agency={agency} />}
        {tab === "partners" && <AgencyPartnersTab reload={load} />}
        {tab === "live" && (children || <HostLiveChannel hostType="AGENCY" />)}
        {tab === "settings" && <SettingsTab agency={agency} occupation={me.occupation ?? null} rates={d.rates} mainChannel={d.mainChannel} partnerAgency={d.partnerAgency ?? null} partners={d.partners ?? []} reload={load} />}
      </DashboardShell>
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center px-4">{children}</div>;
}

function H({ title, desc, right }: { title: string; desc?: string; right?: React.ReactNode }) {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-5">
      <div>
        <h1 className="text-lg font-bold text-gray-900 sm:text-xl">{title}</h1>
        {desc && <p className="mt-1 text-sm text-gray-500">{desc}</p>}
      </div>
      {right}
    </header>
  );
}

// ── 승인 대기 / 반려 ─────────────────────────
function Waiting({ me, reload }: { me: Me; reload: () => void }) {
  const { appAlert } = useAppDialog();
  const a = me.agency!;
  const [f, setF] = useState({ agencyName: a.name, managerName: a.managerName ?? "", phone: a.phone ?? "", intro: "" });
  const [occ, setOcc] = useState<OrgOccupationPick>(splitOrgOccupation(me.occupation));
  const [busy, setBusy] = useState(false);
  const rejected = me.status === "REJECTED";
  return (
    <Center>
      <div className={`${card} w-full max-w-md p-6`} data-testid={rejected ? "agency-rejected" : "agency-pending"}>
        <div className="flex justify-end"><NotificationBell /></div>
        <BrandLogo className="mx-auto mb-4 h-8 w-auto" />
        <h1 className="text-center text-lg font-bold text-gray-900">{rejected ? `${AGENCY_LABEL} 가입 신청이 반려됐어요` : `${AGENCY_LABEL} 가입 승인을 기다리고 있어요`}</h1>
        <p className="mt-2 text-center text-sm text-gray-600">{rejected ? "아래 사유를 확인하고 내용을 고쳐서 다시 신청해 주세요." : "최고관리자가 신청 내용을 확인하고 있어요. 승인되면 이 화면에서 바로 이용할 수 있어요."}</p>
        <ol className="my-5 grid grid-cols-3 gap-2 text-center text-xs font-semibold">
          {["신청 완료", "승인 확인", "활동 시작"].map((s, i) => (
            <li key={s} className={`rounded-xl px-2 py-2 ${i === 0 ? "bg-[#eef4ff] text-[#0050c8]" : i === 1 ? (rejected ? "bg-rose-50 text-rose-600" : "bg-amber-50 text-amber-700") : "bg-gray-50 text-gray-400"}`}>
              {i === 1 && rejected ? "반려" : s}
            </li>
          ))}
        </ol>
        <dl className="space-y-1.5 rounded-xl bg-gray-50 p-4 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-gray-500">{AGENCY_LABEL}</dt><dd className="font-semibold text-gray-900">{a.name}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-gray-500">담당자</dt><dd className="text-gray-800">{a.managerName ?? "-"}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-gray-500">연락처</dt><dd className="text-gray-800">{a.phone ?? "-"}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-gray-500">하는 일</dt><dd className="text-gray-800">{me.occupation ?? "-"}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-gray-500">사업자번호</dt><dd className="text-gray-800">{me.bizNumber ?? "-"}</dd></div>
          {me.appliedAt && <div className="flex justify-between gap-3"><dt className="text-gray-500">신청일</dt><dd className="text-gray-800">{new Date(me.appliedAt).toLocaleDateString("ko-KR")}</dd></div>}
        </dl>
        {rejected && (
          <form
            className="mt-4 space-y-2.5"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await api("/api/agency/apply", { reapply: true, ...f, occupation: composeOrgOccupation(occ) });
                await appAlert("다시 신청했어요. 승인을 기다려 주세요.");
                reload();
              } catch (x) {
                await appAlert((x as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <p className="rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-700">반려 사유: {me.rejectReason || "-"}</p>
            <input className={input} value={f.agencyName} onChange={(e) => setF({ ...f, agencyName: e.target.value })} placeholder={`${AGENCY_LABEL} 이름`} />
            <input className={input} value={f.managerName} onChange={(e) => setF({ ...f, managerName: e.target.value })} placeholder="담당자 이름" />
            <input className={input} inputMode="numeric" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="휴대폰 번호" />
            <OrgOccupationField value={occ} onChange={setOcc} testid="agency-reapply" inputClass={input} labelClass="block text-xs font-semibold text-gray-600 mb-1" required={false} placeholderOption="하는 일(그대로 두기)" />
            <textarea className={`${input} h-24 py-2`} value={f.intro} onChange={(e) => setF({ ...f, intro: e.target.value })} placeholder="보완한 내용·소개(선택)" />
            <button className={`${btn} ${PRIMARY} w-full`} disabled={busy} data-testid="agency-reapply">다시 신청하기</button>
          </form>
        )}
        <button onClick={() => signOut({ callbackUrl: "/" })} className="mt-4 w-full text-center text-sm text-gray-500 underline">로그아웃</button>
      </div>
    </Center>
  );
}

// ── 대시보드 ─────────────────────────────────
function Stat({ label, value, sub, icon: Icon, accent }: { label: string; value: string; sub?: string; icon: LucideIcon; accent?: boolean }) {
  return (
    <div className={`min-w-0 rounded-xl border p-3 sm:p-4 ${accent ? "border-brand-100 bg-brand-50" : "border-gray-100 bg-white"}`}>
      <p className="flex items-center gap-1.5 text-xs font-semibold text-gray-600">
        <Icon size={15} className="shrink-0 text-brand-600" aria-hidden="true" /> {label}
      </p>
      <p className={`mt-2 text-lg font-bold tabular-nums [overflow-wrap:anywhere] sm:text-xl ${accent ? "text-brand-700" : "text-gray-900"}`}>{value}</p>
      {sub && <p className="mt-1 text-xs text-gray-500">{sub}</p>}
    </div>
  );
}
const delta = (cur: number, prev: number) => {
  if (!prev) return cur ? "지난달 0원" : "지난달과 같음";
  const p = Math.round(((cur - prev) / prev) * 100);
  return `지난달 대비 ${p >= 0 ? "▲" : "▼"} ${Math.abs(p)}%`;
};

function HomeTab({ d, agency }: { d: Dash; agency: Agency }) {
  const totalSales = (d.mainChannel ? d.current.mainSales : 0) + d.current.mallSales;
  const prevSales = (d.mainChannel ? d.previous.mainSales : 0) + d.previous.mallSales;
  const active = d.sellers.filter((s) => s.status === "ACTIVE").length;
  const pending = d.sellers.filter((s) => s.status === "PENDING").length;
  const live = d.sellers.filter((s) => s.isLive);
  const max = Math.max(1, ...d.trend.map((t) => (d.mainChannel ? t.mainSales : 0) + t.mallSales));
  const todos: { text: string; tab: Tab }[] = [];
  if (pending) todos.push({ text: `승인 대기 중인 소속 셀러 ${pending}명`, tab: "approvals" });
  if (!agency.accountMasked) todos.push({ text: "정산 계좌가 아직 없어요 — 설정에서 입력해 주세요", tab: "settings" });
  const lastPaid = d.payouts[0];
  if (lastPaid) todos.push({ text: `${monthLabel(lastPaid.month)} 수수료 ${won(lastPaid.amount)} 입금 완료`, tab: "payouts" });
  if (!d.sellers.length) todos.push({ text: "아직 소속 셀러가 없어요 — 가입 링크를 보내거나 직접 등록해 보세요", tab: "invite" });
  return (
    <section data-testid="agency-home">
      <PointDebtBanner liveHref="/agency?tab=live" />
      <H right={<AppDownload />} title={`${AGENCY_LABEL} 대시보드`} desc={`${agency.name} · ${monthLabel(d.month)} 현황 · 코드 ${agency.code}`} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3 lg:grid-cols-2 xl:grid-cols-4">
        <Stat icon={BarChart3} label="이번 달 소속 셀러 매출" value={won(totalSales)} sub={delta(totalSales, prevSales)} />
        <Stat icon={Wallet} label="예상 수수료" value={won(d.current.totalFee)} sub={delta(d.current.totalFee, d.previous.totalFee)} accent />
        <Stat icon={Users} label="활동 셀러" value={`${active}명`} sub={pending ? `승인 대기 ${pending}명` : "승인 대기 없음"} />
        <Stat icon={Radio} label="지금 라이브" value={`${live.length}명`} sub={live.length ? "아래에서 방송 보기" : "방송 중인 셀러 없음"} />
      </div>
      {d.mainChannel && (
        <div className={`${card} mt-3 grid grid-cols-2 divide-x divide-gray-100 text-center`}>
          <div className="p-3"><p className="text-[11px] text-gray-500">{SELLER_SERVICE_NAME}(라이브) 매출 · {d.rates.main}%</p><p className="text-sm font-bold tabular-nums">{won(d.current.mainSales)}</p></div>
          <div className="p-3"><p className="text-[11px] text-gray-500">{MALL_NAME} 매출 · {d.rates.mall}% <span className="text-gray-400">(카드 수수료 뺀 금액)</span></p><p className="text-sm font-bold tabular-nums">{won(d.current.mallSales)}</p></div>
        </div>
      )}
      {live.length > 0 && (
        <div className={`${card} mt-4 p-4`}>
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-gray-900"><Radio className="h-4 w-4 text-rose-500" /> 지금 라이브 중인 소속 셀러</h2>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {live.map((s) => (
              <a key={s.userId} href={s.liveCode && s.sellerId ? liveRoomPath(s.sellerId, "channel") : s.slug ? `/shop/${s.slug}` : "#"} target="_blank" rel="noreferrer" className="flex w-24 shrink-0 flex-col items-center rounded-xl bg-rose-50 p-3 text-center">
                <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">LIVE</span>
                <span className="mt-1.5 line-clamp-2 text-xs font-semibold text-gray-800">{s.shopName ?? s.name}</span>
              </a>
            ))}
          </div>
        </div>
      )}
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className={`${card} min-w-0 p-4 xl:col-span-2`}>
          <h2 className="mb-1 text-sm font-bold text-gray-900">최근 6개월 매출·수수료</h2>
          <p className="mb-4 text-[11px] text-gray-400">막대 = 소속 셀러 매출 · 숫자 = 그달 수수료</p>
          <div className="flex h-40 items-end gap-2 sm:gap-4" data-testid="agency-trend">
            {d.trend.map((t) => {
              const v = (d.mainChannel ? t.mainSales : 0) + t.mallSales;
              return (
                <div key={t.month} className="flex flex-1 flex-col items-center gap-1">
                  <span className="text-[10px] font-semibold tabular-nums text-brand-700">{man(t.fee)}</span>
                  <div className="w-full max-w-[44px] rounded-t-md bg-brand-600 opacity-80" style={{ height: `${Math.max(4, (v / max) * 110)}px` }} title={won(v)} />
                  <span className="text-[11px] text-gray-500">{monthLabel(t.month)}</span>
                </div>
              );
            })}
          </div>
        </div>
        <div className={`${card} p-4`}>
          <h2 className="mb-3 text-sm font-bold text-gray-900">할 일 · 알림</h2>
          {todos.length ? (
            <ul className="space-y-2">
              {todos.map((t) => (
                <li key={t.text}>
                  <Link href={tabHref(t.tab)} className="flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2.5 text-sm text-gray-700 hover:bg-brand-50 hover:text-brand-700">
                    <span className="flex-1">{t.text}</span> <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-500">처리할 일이 없어요.</p>
          )}
        </div>
      </div>
      <div className={`${card} mt-4 p-4`}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-gray-900">이번 달 매출 상위 셀러</h2>
          <Link href={tabHref("sellers")} className="shrink-0 text-xs font-semibold text-brand-700 hover:underline">전체 보기</Link>
        </div>
        {d.sellers.filter((s) => s.mainSales + s.mallSales > 0).length ? (
          <ol className="divide-y divide-gray-100">
            {[...d.sellers].sort((a, b) => b.mainSales + b.mallSales - (a.mainSales + a.mallSales)).filter((s) => s.mainSales + s.mallSales > 0).slice(0, 5).map((s, i) => (
              <li key={s.userId} className="flex items-center gap-3 py-2.5">
                <span className="w-5 text-center text-sm font-bold text-gray-400">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-800">{s.shopName ?? s.name}</span>
                <span className="text-sm font-bold tabular-nums">{won((d.mainChannel ? s.mainSales : 0) + s.mallSales)}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="py-4 text-center text-sm text-gray-400">이번 달 매출이 아직 없어요.</p>
        )}
      </div>
    </section>
  );
}

// ── 소속 셀러 ────────────────────────────────
const STATUS: Record<Seller["status"], [string, string]> = { ACTIVE: ["활동", "bg-emerald-50 text-emerald-700"], PENDING: ["승인 대기", "bg-amber-50 text-amber-700"], INACTIVE: ["쉬는 중", "bg-gray-100 text-gray-500"] };
function SellersTab({ sellers }: { sellers: Seller[] }) {
  const [q, setQ] = useState("");
  const [st, setSt] = useState<"ALL" | Seller["status"]>("ALL");
  const [sort, setSort] = useState<"sales" | "joined" | "live">("sales");
  const [open, setOpen] = useState<string | null>(null);
  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    return sellers
      .filter((s) => (st === "ALL" || s.status === st) && (!k || `${s.name} ${s.shopName ?? ""} ${s.email ?? ""}`.toLowerCase().includes(k)))
      .sort((a, b) => (sort === "joined" ? +new Date(b.joinedAt) - +new Date(a.joinedAt) : sort === "live" ? +new Date(b.lastLiveAt ?? 0) - +new Date(a.lastLiveAt ?? 0) : b.mainSales + b.mallSales - (a.mainSales + a.mallSales)));
  }, [sellers, q, st, sort]);
  const counts = { ALL: sellers.length, ACTIVE: sellers.filter((s) => s.status === "ACTIVE").length, PENDING: sellers.filter((s) => s.status === "PENDING").length, INACTIVE: sellers.filter((s) => s.status === "INACTIVE").length };
  return (
    <section data-testid="agency-sellers">
      <H title="소속 셀러" desc="이번 달 매출 기준이에요. 셀러 소속 변경은 최고관리자만 할 수 있어요." right={<Link className={`${btn} ${SOFT}`} href={tabHref("register")}><UserPlus className="h-4 w-4" /> 셀러 등록</Link>} />
      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <input className={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="셀러 이름 · 샵 이름 검색" />
        <select className={`${input} sm:w-44`} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="sales">매출 많은 순</option>
          <option value="joined">최근 가입 순</option>
          <option value="live">최근 방송 순</option>
        </select>
      </div>
      <div className="mb-3 flex gap-1.5 overflow-x-auto">
        {(["ALL", "ACTIVE", "PENDING", "INACTIVE"] as const).map((k) => (
          <button key={k} onClick={() => setSt(k)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${st === k ? "bg-[#0050c8] text-white" : "bg-white text-gray-600 ring-1 ring-gray-200"}`}>
            {k === "ALL" ? "전체" : STATUS[k][0]} {counts[k]}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className={`${card} py-12 text-center text-sm text-gray-400`}>{sellers.length ? "조건에 맞는 셀러가 없어요." : "아직 소속 셀러가 없어요. ‘초대·홍보’에서 가입 링크를 보내거나 직접 등록해 보세요."}</p>
      ) : (
        <ul className="space-y-2">
          {list.map((s) => (
            <li key={s.userId} className={`${card} p-4`} data-testid="agency-seller-row">
              <button className="flex w-full items-start gap-3 text-left" onClick={() => setOpen(open === s.userId ? null : s.userId)}>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-[15px] font-bold text-gray-900">
                    {s.shopName ?? s.name}
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${STATUS[s.status][1]}`}>{STATUS[s.status][0]}</span>
                    {s.isLive && <span className="rounded bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">LIVE</span>}
                    {s.registeredByAgency && <span className="rounded bg-[#eef4ff] px-1.5 py-0.5 text-[10px] font-semibold text-[#0050c8]">직접 등록</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-gray-500">{s.name} · 구독자 {s.subscribers.toLocaleString("ko-KR")}명 · 방송 {s.liveCount}회{s.lastLiveAt ? ` · 최근 ${new Date(s.lastLiveAt).toLocaleDateString("ko-KR")}` : ""}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold tabular-nums">{won(s.mainSales + s.mallSales)}</p>
                  <p className="text-[11px] text-gray-400">이번 달</p>
                </div>
              </button>
              {open === s.userId && (
                <div className="mt-3 grid gap-2 border-t border-gray-100 pt-3 text-sm sm:grid-cols-2">
                  <p className="text-gray-600">{SELLER_SERVICE_NAME}(라이브) 매출 <b className="float-right tabular-nums text-gray-900">{won(s.mainSales)}</b></p>
                  <p className="text-gray-600">{MALL_NAME}(쿠폰·추천) 매출 <b className="float-right tabular-nums text-gray-900">{won(s.mallSales)}</b></p>
                  <p className="text-gray-600">연락처 <span className="float-right text-gray-900">{s.phone ?? "-"}</span></p>
                  <p className="text-gray-600">가입일 <span className="float-right text-gray-900">{new Date(s.joinedAt).toLocaleDateString("ko-KR")}</span></p>
                  {s.status === "PENDING" && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 sm:col-span-2">‘셀러 가입 승인’에서 신청을 확인해 주세요.</p>}
                  {s.slug && s.status === "ACTIVE" && (
                    <a href={`/shop/${s.slug}`} target="_blank" rel="noreferrer" className={`${btn} border border-gray-300 text-gray-700 sm:col-span-2`}>샵 보기</a>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ── 셀러 등록 ────────────────────────────────
function RegisterTab({ reload, partners }: { reload: () => void; partners: { partnerName: string | null; rate: number; status: string; middleAdminId?: string }[] }) {
  const { appAlert } = useAppDialog();
  // 2026-11-28 셀러에는 '하는 일'을 받지 않는다(하는 일은 에이전시 가입 때 고름)
  // 2026-12-08 소속 파트너가 있으면 어느 파트너 소속으로 등록할지 고른다(없음 = 독립 활동)
  const empty = { name: "", email: "", phone: "", shopName: "", channelUrl: "", tempPassword: "", partnerId: "" };
  const approved = partners.filter((p) => p.status === "APPROVED" && p.middleAdminId);
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ name: string; email: string; tempPassword: string } | null>(null);
  return (
    <section data-testid="agency-register">
      <H title="셀러 직접 등록" desc="등록 후 ‘셀러 가입 승인’에서 직접 승인할 수 있어요. 셀러에게 아이디·임시 비밀번호를 알려 주면, 첫 로그인 때 새 비밀번호로 바꿔요." />
      {done && (
        <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800" data-testid="agency-register-done">
          <p className="font-bold">{done.name} 셀러를 등록했어요 (승인 대기)</p>
          <p className="mt-1">아이디: <b>{done.email}</b> · 임시 비밀번호: <b className="font-mono">{done.tempPassword}</b></p>
          <p className="mt-1 text-xs">이 정보를 셀러에게 전달해 주세요. 이 화면을 벗어나면 임시 비밀번호는 다시 볼 수 없어요.</p>
        </div>
      )}
      <form
        className={`${card} space-y-3 p-4 sm:p-5`}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const j = await api("/api/agency/sellers", f);
            setDone({ name: f.name, email: f.email, tempPassword: j.tempPassword });
            setF(empty);
            reload();
          } catch (x) {
            await appAlert((x as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold text-gray-700">셀러 이름 *<input className={`${input} mt-1`} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></label>
          <label className="text-sm font-semibold text-gray-700">휴대폰 *<input className={`${input} mt-1`} inputMode="numeric" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="01012345678" required /></label>
          <label className="text-sm font-semibold text-gray-700 sm:col-span-2">이메일(로그인 아이디) *<input className={`${input} mt-1`} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></label>
          <label className="text-sm font-semibold text-gray-700 sm:col-span-2">샵 이름<input className={`${input} mt-1`} value={f.shopName} onChange={(e) => setF({ ...f, shopName: e.target.value })} placeholder="비우면 ‘이름의 샵’" /></label>
          <label className="text-sm font-semibold text-gray-700 sm:col-span-2">채널 주소(선택)<input className={`${input} mt-1`} value={f.channelUrl} onChange={(e) => setF({ ...f, channelUrl: e.target.value })} placeholder="https://youtube.com/@..." /></label>
          <label className="text-sm font-semibold text-gray-700 sm:col-span-2">임시 비밀번호(선택)<input className={`${input} mt-1`} value={f.tempPassword} onChange={(e) => setF({ ...f, tempPassword: e.target.value })} placeholder="비우면 자동으로 만들어요(8자 이상)" /></label>
          {approved.length > 0 && (
            <label className="text-sm font-semibold text-gray-700 sm:col-span-2">
              소속 파트너
              <select className={`${input} mt-1`} value={f.partnerId} onChange={(e) => setF({ ...f, partnerId: e.target.value })} data-testid="agency-register-partner">
                <option value="">기본(직접 등록해 준 파트너가 있으면 그 파트너, 없으면 독립 활동)</option>
                {approved.map((p) => (
                  <option key={p.middleAdminId} value={p.middleAdminId}>{p.partnerName ?? "파트너"} 소속 · 우리 수수료 판매가의 {p.rate}%(소속 파트너 정산 몫에서)</option>
                ))}
                <option value="NONE">파트너 없이 독립 활동 · 본사 에이전시 수수료</option>
              </select>
              <span className="mt-1 block text-[12px] font-normal text-gray-500">어느 파트너 소속이냐에 따라 우리 수수료를 누가 주는지가 달라져요(파트너 소속 = 그 파트너의 소속 파트너 정산 몫에서, 독립 = 본사).</span>
            </label>
          )}
        </div>
        <button className={`${btn} ${PRIMARY} w-full sm:w-auto`} disabled={busy} data-testid="agency-register-submit">{busy ? "등록 중…" : "셀러 등록하기"}</button>
      </form>
    </section>
  );
}

// ── 초대·홍보 ────────────────────────────────
function InviteTab({ agency, d }: { agency: Agency; d: Dash }) {
  const { appAlert } = useAppDialog();
  const [qr, setQr] = useState("");
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const link = `${origin}/auth/register?for=business&role=SELLER&agency=${agency.code}`;
  useEffect(() => {
    let alive = true;
    import("qrcode")
      .then((m) => m.toDataURL(link, { width: 480, margin: 1 }))
      .then((u) => alive && setQr(u))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [link]);
  const copy = async (t: string) => {
    try {
      await navigator.clipboard.writeText(t);
      await appAlert("복사했어요.");
    } catch {
      await appAlert(t);
    }
  };
  const share = async () => {
    const text = `${agency.name}과 함께 ${SELLER_SERVICE_NAME} 셀러로 시작해요. 아래 링크로 가입하면 ${agency.name} 소속이 돼요.`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `${SELLER_SERVICE_NAME} 셀러 가입`, text, url: link });
        return;
      } catch {
        /* 취소 */
      }
    }
    copy(`${text}\n${link}`);
  };
  return (
    <section data-testid="agency-invite">
      <H title="초대·홍보" desc={`이 링크로 가입한 셀러는 자동으로 ${agency.name} 소속이 돼요. ‘셀러 가입 승인’에서 직접 승인할 수 있어요.`} />
      <div className="grid gap-4 md:grid-cols-[1fr_220px]">
        <div className={`${card} space-y-4 p-4 sm:p-5`}>
          <div>
            <p className="text-xs font-semibold text-gray-500">{AGENCY_LABEL} 코드</p>
            <div className="mt-1 flex items-center gap-2">
              <b className="font-mono text-2xl tracking-wider" style={{ color: ACCENT }}>{agency.code}</b>
              <button className={`${btn} ${SOFT} py-2`} onClick={() => copy(agency.code)}><Copy className="h-4 w-4" /> 복사</button>
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-500">셀러 가입 링크</p>
            <p className="mt-1 break-all rounded-xl bg-gray-50 px-3 py-2.5 font-mono text-xs text-gray-700">{link}</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button className={`${btn} ${SOFT}`} onClick={() => copy(link)}><Link2 className="h-4 w-4" /> 링크 복사</button>
              <button className={`${btn} ${PRIMARY}`} onClick={share}><Share2 className="h-4 w-4" /> 카카오톡 등 공유</button>
            </div>
          </div>
        </div>
        <div className={`${card} flex flex-col items-center p-4`}>
          <p className="mb-2 flex items-center gap-1 text-xs font-semibold text-gray-500"><QrCode className="h-4 w-4" /> QR 코드</p>
          {qr ? <img src={qr} alt="셀러 가입 QR" className="h-44 w-44" /> : <div className="h-44 w-44 animate-pulse rounded-xl bg-gray-100" />}
          {qr && <a href={qr} download={`agency-${agency.code}-qr.png`} className={`${btn} ${SOFT} mt-3 w-full py-2`}><Download className="h-4 w-4" /> 이미지 저장</a>}
        </div>
      </div>
      <div className={`${card} mt-4 p-4`}>
        <h2 className="mb-3 text-sm font-bold text-gray-900">유입 성과</h2>
        <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
          {[
            ["가입 링크 방문", d.invite.linkVisits],
            ["가입한 셀러", d.invite.signedUp],
            ["승인된 셀러", d.invite.approved],
            ["직접 등록", d.invite.registered],
          ].map(([l, v]) => (
            <div key={l as string} className="rounded-xl bg-gray-50 p-3">
              <p className="text-lg font-bold tabular-nums text-gray-900">{Number(v).toLocaleString("ko-KR")}</p>
              <p className="text-[11px] text-gray-500">{l}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ── 매출·수수료 ──────────────────────────────
type MonthResp = { month: string; mainChannel: boolean; row: null | { mainRecovered: number; mallRecovered: number; mainRemaining: number; mallRemaining: number; mainSales: number; mallSales: number; mainClawback: number; mallClawback: number; mainRate: number; mallRate: number; mainFee: number; mallFee: number; totalFee: number; sellers: { userId: string; name: string; shopName: string | null; mainSales: number; mallSales: number; mainClawback: number; mallClawback: number }[] } };
function SalesTab({ mainChannel }: { mainChannel: boolean }) {
  const [month, setMonth] = useState(kstMonth());
  const [r, setR] = useState<MonthResp | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setR(null);
    api(`/api/agency/report?month=${month}`).then(setR).catch((e) => setErr((e as Error).message));
  }, [month]);
  const row = r?.row;
  return (
    <section data-testid="agency-sales">
      <H
        title="매출·수수료"
        desc={`결제 완료 기준이에요. 취소·환불·부분취소는 빼고, 배송비도 빼요. ${MALL_NAME} 매출은 카드 결제 수수료를 뺀 금액 기준이에요. 입금 완료한 달 이후의 취소는 다음 달에서 빠져요.${mainChannel ? ` ${SELLER_SERVICE_NAME} 판매분은 본사 공급 상품만 계산해요. 수수료는 본사가 지급해요(정산은 ${SELLER_SERVICE_NAME}가 함께 처리).` : ""}`}
        right={
          <div className="flex items-center gap-1.5">
            <button className={`${btn} border border-gray-300 px-3 text-gray-700`} onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
            <span className="min-w-[84px] text-center text-sm font-bold">{month.replace("-", ".")}</span>
            <button className={`${btn} border border-gray-300 px-3 text-gray-700`} disabled={month >= kstMonth()} onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
            <a className={`${btn} ${SOFT}`} href={`/api/agency/report?month=${month}&format=csv`}><Download className="h-4 w-4" /> 엑셀</a>
          </div>
        }
      />
      {err && <p className="mb-3 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{err}</p>}
      {!r ? (
        <p className="py-10 text-center text-sm text-gray-500">불러오는 중…</p>
      ) : !row ? (
        <p className={`${card} py-10 text-center text-sm text-gray-400`}>이 달 자료가 없어요.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {mainChannel && <Stat icon={BarChart3} label={`${SELLER_SERVICE_NAME} 매출`} value={won(row.mainSales)} sub={`수수료 상계 ${won(row.mainRecovered)} · 차감 예정 ${won(row.mainRemaining)}`} />}
            <Stat icon={BarChart3} label={`${MALL_NAME} 매출`} value={won(row.mallSales)} sub={`수수료 상계 ${won(row.mallRecovered)} · 차감 예정 ${won(row.mallRemaining)}`} />
            {mainChannel && <Stat icon={Wallet} label={`${SELLER_SERVICE_NAME} 수수료`} value={won(row.mainFee)} />}
            <Stat icon={Wallet} label="이 달 수수료 합계" value={won(row.totalFee)} accent />
          </div>
          <div className={`${card} mt-4 overflow-hidden`}>
            <div className="hidden grid-cols-[1fr_140px_140px] gap-2 bg-gray-50 px-4 py-2.5 text-xs font-semibold text-gray-500 sm:grid">
              <span>셀러</span>
              <span className="text-right">{mainChannel ? `${SELLER_SERVICE_NAME} 매출` : ""}</span>
              <span className="text-right">{MALL_NAME} 매출</span>
            </div>
            {row.sellers.length ? (
              <ul className="divide-y divide-gray-100">
                {row.sellers.map((x) => (
                  <li key={x.userId} className="grid grid-cols-2 gap-1 px-4 py-3 text-sm sm:grid-cols-[1fr_140px_140px] sm:gap-2">
                    <span className="col-span-2 truncate font-semibold text-gray-800 sm:col-span-1">{x.shopName ?? x.name}</span>
                    <span className="text-gray-500 sm:text-right sm:text-gray-900">{mainChannel ? <><span className="sm:hidden">{SELLER_SERVICE_NAME} </span><b className="tabular-nums">{won(x.mainSales)}</b></> : null}</span>
                    <span className="text-right text-gray-500 sm:text-gray-900"><span className="sm:hidden">{MALL_NAME} </span><b className="tabular-nums">{won(x.mallSales)}</b></span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-10 text-center text-sm text-gray-400">이 달 매출이 있는 셀러가 없어요.</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}

// ── 정산 내역 ────────────────────────────────
function PayoutsTab({ d, agency }: { d: Dash; agency: Agency }) {
  const byMonth = useMemo(() => {
    const m = new Map<string, Dash["payouts"]>();
    for (const p of d.payouts) m.set(p.month, [...(m.get(p.month) ?? []), p]);
    return [...m.entries()];
  }, [d.payouts]);
  const thisMonthFee = d.current.totalFee;
  return (
    <section data-testid="agency-payouts">
      <H title="정산·출금" desc={`정산 확정일 전에는 정산 예정 금액, 확정일 낮 12시가 지나면 출금 가능 금액이 돼요. 출금을 신청하면 최고관리자가 등록된 계좌로 보내 드려요. 정산 방식: ${SETTLE[agency.settleMethod] ?? agency.settleMethod}`} />
      <AgencyLedgerBox />
      <p className="mb-2 mt-6 text-sm font-bold text-gray-900">이번 달·예전 입금 기록</p>
      <div className={`${card} mb-4 flex items-center justify-between p-4`}>
        <div>
          <p className="text-xs font-semibold text-gray-500">{monthLabel(d.month)} 정산 예정(진행 중)</p>
          <p className="text-xl font-bold tabular-nums" style={{ color: ACCENT }}>{won(thisMonthFee)}</p>
        </div>
        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">정산 예정</span>
      </div>
      {agency.settleMethod === "INVOICE" && <p className="mb-3 rounded-xl bg-[#eef4ff] px-4 py-3 text-xs text-[#0050c8]">계산서 발행 방식이에요. 입금 전에 그달 수수료 금액으로 계산서를 발행해 주세요.</p>}
      {byMonth.length === 0 ? (
        <p className={`${card} py-10 text-center text-sm text-gray-400`}>예전 방식(월 입금 완료)으로 받은 정산이 없어요.</p>
      ) : (
        <ul className="space-y-2">
          {byMonth.map(([m, ps]) => (
            <li key={m} className={`${card} p-4`}>
              <div className="flex items-center justify-between">
                <p className="font-bold text-gray-900">{m.replace("-", "년 ")}월</p>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">입금 완료</span>
              </div>
              {ps.map((p) => (
                <p key={p.channel} className="mt-1.5 flex justify-between text-sm text-gray-600">
                  <span>{p.channel === "MALL" ? MALL_NAME : SELLER_SERVICE_NAME} · 매출 {won(p.sales)} × {p.rate}%</span>
                  <b className="tabular-nums text-gray-900">{won(p.amount)}</b>
                </p>
              ))}
              <p className="mt-1 text-[11px] text-gray-400">입금일 {new Date(ps[0].paidAt).toLocaleDateString("ko-KR")}{ps.find((p) => p.memo) ? ` · ${ps.find((p) => p.memo)?.memo}` : ""}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ── 정산 예정·확정·출금 (2026-12-04) ─────────────────────
type Ledger = {
  kind: "HQ" | "PARTNER" | "MIXED";
  groups?: { key: string; source: "HQ" | "PARTNER" | "CHANNEL"; label: string; rate: number | null; status: string | null; scheduled: number; confirmed: number; count: number }[];
  partnerName: string | null;
  partnerRate: number | null;
  ruleText: string;
  ruleOwn: boolean;
  scheduled: number;
  confirmed: number;
  paidLegacy: number;
  paid: number;
  requested: number;
  withdrawable: number;
  deficit: number;
  lines: { key: string; label: string; channel: string; saleAt: string | null; settleYmd: string; amount: number; base: number; confirmed: boolean; source?: string; partnerName?: string | null }[];
  payouts: { id: string; amount: number; status: "REQUESTED" | "PAID" | "REJECTED"; requestedAt: string; processedAt: string | null; rejectReason: string | null; bankName: string | null; accountMasked: string | null }[];
  ready: boolean;
};
const PAYOUT_STATUS: Record<string, { t: string; c: string }> = {
  REQUESTED: { t: "처리 대기", c: "bg-amber-50 text-amber-700" },
  PAID: { t: "지급 완료", c: "bg-emerald-50 text-emerald-700" },
  REJECTED: { t: "반려", c: "bg-rose-50 text-rose-700" },
};
function AgencyLedgerBox() {
  const { appAlert, appConfirm } = useAppDialog();
  const [l, setL] = useState<Ledger | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const load = useCallback(async () => {
    try {
      setL(await api("/api/agency/payouts"));
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  if (err) return <p className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{err}</p>;
  if (!l) return <p className="mb-4 text-sm text-gray-500">정산 금액을 불러오는 중…</p>;
  const pending = l.requested > 0;
  const lines = all ? l.lines : l.lines.slice(0, 12);
  return (
    <div className="mb-2 space-y-3" data-testid="agency-ledger">
      <p className="text-[12px] text-gray-500">
        정산 확정일: <b className="text-gray-700">{l.ruleText}</b>
        {l.kind === "PARTNER" && l.partnerRate != null ? ` · ${l.partnerName ?? "소속 파트너"} 소속 · 수수료 판매가의 ${l.partnerRate}%(소속 파트너 정산 몫에서 지급)` : ""}
      </p>
      {(l.groups?.length ?? 0) > 1 && (
        <div className={`${card} p-3`} data-testid="agency-ledger-groups">
          <p className="text-[12px] font-bold text-gray-700">어디서 받는 돈인지</p>
          <ul className="mt-1.5 divide-y divide-gray-50">
            {l.groups!.map((g) => (
              <li key={g.key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[13px]">
                <span className="text-gray-700">
                  {g.label}
                  {g.rate != null && <span className="ml-1 text-[11px] text-gray-400">· 판매가의 {g.rate}%</span>}
                  {g.status === "PAUSED" && <span className="ml-1 text-[11px] text-gray-400">· 연결 쉬는 중</span>}
                  {g.status === "ENDED" && <span className="ml-1 text-[11px] text-gray-400">· 연결 끝남(지난 주문만)</span>}
                </span>
                <span className="tabular-nums text-gray-600">
                  예정 <b>{won(g.scheduled)}</b> · 확정 <b>{won(g.confirmed)}</b>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-gray-400">독립 활동 = 파트너 없이(또는 연결 안 된 파트너 소속) 셀러가 판 매출에 본사가 주는 수수료 · 파트너 소속 = 그 파트너 코드로 들어온 셀러 매출에서 파트너가 주는 수수료. 출금은 합계에서 한 번에 신청해요.</p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {([
          ["정산 예정", l.scheduled],
          ["정산 확정(누적)", l.confirmed],
          ["지급 완료(누적)", l.paid + l.paidLegacy],
          ["출금 가능", l.withdrawable],
        ] as const).map(([t, v]) => (
          <div key={t} className={`${card} p-3`}>
            <p className="text-[11px] text-gray-500">{t}</p>
            <p className="mt-0.5 text-base font-bold tabular-nums" style={t === "출금 가능" ? { color: ACCENT } : undefined}>{won(v)}</p>
          </div>
        ))}
      </div>
      {l.requested > 0 && <p className="text-[12px] text-amber-700">출금 처리 중 {won(l.requested)}</p>}
      {l.deficit > 0 && <p className="rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-800">취소 등으로 이미 받은 금액이 확정 금액보다 {won(l.deficit)} 많아요. 다음 정산에서 먼저 차감돼요.</p>}
      <div className={`${card} flex flex-wrap items-center justify-between gap-2 p-3`}>
        <p className="text-[12px] text-gray-500">출금은 설정의 정산 계좌로 보내 드려요. 1,000원 이상부터 신청할 수 있어요.</p>
        <button
          className={`${btn} ${PRIMARY}`}
          data-strong=""
          disabled={busy || pending || l.withdrawable < 1000 || !l.ready}
          data-testid="agency-payout-request"
          onClick={async () => {
            if (!(await appConfirm({ title: "출금 신청", message: `출금 가능 금액 ${won(l.withdrawable)}을 신청할까요?`, confirmText: "신청하기" }))) return;
            setBusy(true);
            try {
              const j = await api("/api/agency/payouts", {});
              if (j.ledger) setL(j.ledger);
              else await load();
              await appAlert("출금을 신청했어요.");
            } catch (e) {
              await appAlert((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Wallet className="h-4 w-4" />
          {pending ? "출금 처리 중" : "출금 신청"}
        </button>
      </div>
      {l.payouts.length > 0 && (
        <ul className={`${card} divide-y divide-gray-50 px-4`}>
          {l.payouts.slice(0, 10).map((p) => (
            <li key={p.id} className="flex items-center justify-between py-2.5 text-sm">
              <span className="text-gray-600">
                {new Date(p.requestedAt).toLocaleDateString("ko-KR")} 출금 신청{p.rejectReason ? ` · 반려: ${p.rejectReason}` : ""}
              </span>
              <span className="flex items-center gap-2">
                <b className="tabular-nums">{won(p.amount)}</b>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${PAYOUT_STATUS[p.status].c}`}>{PAYOUT_STATUS[p.status].t}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {l.lines.length > 0 && (
        <div className={`${card} p-4`}>
          <p className="text-sm font-bold text-gray-900">{l.kind === "PARTNER" ? "주문별 수수료" : l.kind === "MIXED" ? "수수료 내역(주문별·달별)" : "달별 수수료"}</p>
          <ul className="mt-2 divide-y divide-gray-50">
            {lines.map((x) => (
              <li key={`${x.channel}-${x.key}`} className="flex items-center justify-between py-2 text-[13px]">
                <span className="min-w-0 truncate text-gray-600">
                  {x.source === "PARTNER" && x.partnerName ? <span className="text-gray-400">[{x.partnerName}] </span> : x.source === "HQ" && l.kind === "MIXED" ? <span className="text-gray-400">[독립 활동] </span> : null}
                  {x.channel === "MALL" ? `${MALL_NAME} · ` : ""}{x.label} {x.channel !== "MONTH" ? <span className="text-gray-400">{x.key}</span> : null}
                  <span className="ml-1 text-[11px] text-gray-400">· 확정일 {x.settleYmd}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <b className="tabular-nums">{won(x.amount)}</b>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${x.confirmed ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{x.confirmed ? "확정" : "예정"}</span>
                </span>
              </li>
            ))}
          </ul>
          {l.lines.length > 12 && (
            <button className="mt-2 text-[12px] text-gray-500 underline" onClick={() => setAll(!all)}>{all ? "접기" : `모두 보기(${l.lines.length}건)`}</button>
          )}
        </div>
      )}
    </div>
  );
}

// ── 설정 ─────────────────────────────────────
function PartnerRateRow({ name, rate, paused }: { name: string | null; rate: number; paused: boolean }) {
  return (
    <>
      <p className="text-gray-500">소속 파트너 · {name ?? "-"}{paused ? " (쉬는 중)" : ""}</p>
      <p className="text-right font-semibold">판매가의 {rate}%</p>
    </>
  );
}
function SettingsTab({ agency, occupation, rates, mainChannel, partnerAgency, partners, reload }: { agency: Agency; occupation: string | null; rates: { main: number; mall: number }; mainChannel: boolean; partnerAgency: { partnerName: string | null; rate: number } | null; partners: { partnerName: string | null; rate: number; status: string }[]; reload: () => void }) {
  const { appAlert } = useAppDialog();
  const [occ, setOcc] = useState<OrgOccupationPick>(splitOrgOccupation(occupation));
  const [f, setF] = useState({ managerName: agency.managerName ?? "", phone: agency.phone ?? "", email: agency.email ?? "", settleMethod: agency.settleMethod, bankName: agency.bankName ?? "", accountNumber: "", accountHolder: agency.accountHolder ?? "" });
  const [busy, setBusy] = useState(false);
  return (
    <section data-testid="agency-settings">
      <H title="설정" desc={partners.length ? "파트너 소속 수수료는 각 파트너가 정하고, 독립 활동 수수료는 최고관리자가 정해요. 파트너 연결은 ‘파트너 지정’에서 관리해요." : "수수료율·코드·셀러 소속은 최고관리자가 정해요."} />
      <div className={`${card} mb-4 grid grid-cols-2 gap-2 p-4 text-sm`}>
        <p className="text-gray-500">{AGENCY_LABEL} 이름</p><p className="text-right font-semibold">{agency.name}</p>
        <p className="text-gray-500">기본 코드</p><p className="text-right font-mono font-semibold" style={{ color: ACCENT }}>{agency.code}</p>
        {partners.map((p, i) => (
          <PartnerRateRow key={i} name={p.partnerName} rate={p.rate} paused={p.status === "PAUSED"} />
        ))}
        {(!partnerAgency || partners.length > 1) && (
          <>
            {mainChannel && <><p className="text-gray-500">{partners.length ? "독립 활동 · " : ""}{SELLER_SERVICE_NAME} 수수료</p><p className="text-right font-semibold">{rates.main}%</p></>}
            <p className="text-gray-500">{partners.length ? "독립 활동 · " : ""}{MALL_NAME} 수수료</p><p className="text-right font-semibold">{rates.mall}%</p>
          </>
        )}
      </div>
      <form
        className={`${card} space-y-3 p-4 sm:p-5`}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            // 하는 일은 고른 경우에만 보낸다(비워 두면 그대로). 기타인데 입력이 없으면 저장 전에 안내
            if (occ.choice) {
              const occErr = orgOccupationError(occ);
              if (occErr) throw new Error(occErr);
            }
            await api("/api/agency/settings", occ.choice ? { ...f, occupation: composeOrgOccupation(occ) } : f);
            await appAlert("저장했어요.");
            setF((v) => ({ ...v, accountNumber: "" }));
            reload();
          } catch (x) {
            await appAlert((x as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <OrgOccupationField value={occ} onChange={setOcc} testid="agency-settings" inputClass={input} labelClass="mb-1 block text-sm font-semibold text-gray-700" />
          </div>
          <label className="text-sm font-semibold text-gray-700">담당자<input className={`${input} mt-1`} value={f.managerName} onChange={(e) => setF({ ...f, managerName: e.target.value })} /></label>
          <label className="text-sm font-semibold text-gray-700">연락처<input className={`${input} mt-1`} inputMode="numeric" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
          <label className="text-sm font-semibold text-gray-700 sm:col-span-2">이메일<input className={`${input} mt-1`} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
          <label className="text-sm font-semibold text-gray-700 sm:col-span-2">
            정산 방식
            <select className={`${input} mt-1`} value={f.settleMethod} onChange={(e) => setF({ ...f, settleMethod: e.target.value })}>
              <option value="INVOICE">계산서 발행</option>
              <option value="DONATION">기부 처리(공공기관 등)</option>
              <option value="OTHER">기타</option>
            </select>
          </label>
          <label className="text-sm font-semibold text-gray-700">은행<input className={`${input} mt-1`} value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} /></label>
          <label className="text-sm font-semibold text-gray-700">예금주<input className={`${input} mt-1`} value={f.accountHolder} onChange={(e) => setF({ ...f, accountHolder: e.target.value })} /></label>
          <label className="text-sm font-semibold text-gray-700 sm:col-span-2">
            계좌번호 {agency.accountMasked ? <span className="font-normal text-gray-400">(지금 {agency.accountMasked} — 바꿀 때만 입력)</span> : <span className="font-normal text-amber-600">(아직 없음)</span>}
            <input className={`${input} mt-1`} inputMode="numeric" value={f.accountNumber} onChange={(e) => setF({ ...f, accountNumber: e.target.value })} />
          </label>
        </div>
        <button className={`${btn} ${PRIMARY} w-full sm:w-auto`} disabled={busy}><Wallet className="h-4 w-4" /> 저장</button>
      </form>
    </section>
  );
}
