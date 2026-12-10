"use client";

// 소속 구조 관리 화면 (2026-11-23) — 최고관리자 / 총판 / 파트너 공용
//  - 최고관리자: 승인 대기 · 소속 구조(트리) · 총판 · 파트너 · 바이어 · 인플루언서 · 셀러 · 테스트 계정
//  - 총판·파트너: 승인 대기(권한 있을 때) · 내 소속 구조 · 수익률별 실적
// 수수료는 차등 방식: 각 단계는 "내 % − 바로 아래 %"를 가져간다. 아래에 줄 수 있는 값은 내 값을 넘을 수 없다.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAppDialog } from "@/components/shared/AppDialog";
import { AGENCY_LABEL, AGENCY_MODE, BRAND_ACCOUNTS_ENABLED, BRAND_LABEL, CREW_LABEL, DISTRIBUTOR_LABEL, MALL_NAME, OCCUPATIONS, PARTNER_LABEL, SELLER_NO_APPROVAL, SELLER_UNIFIED } from "@/lib/accountLabels";
import AgencyConsole from "@/components/account/AgencyConsole";
import DateRangeBar from "@/components/shared/DateRangeBar";

type Node = {
  userId: string;
  name: string;
  email: string | null;
  role: string;
  type: "DISTRIBUTOR" | "PARTNER" | "BUYER" | "INFLUENCER" | "SELLER";
  isActive: boolean;
  parentUserId: string | null;
  rate: number | null;
  rateIsCustom: boolean;
  partnerCode: string | null;
  canApprove: boolean;
  brandBasis: "SALES" | "SUPPLY" | null;
  brandRate: number | null;
  kliveboxEnabled: boolean;
  sellerRequested: boolean;
  isTest: boolean;
  ownSales: number;
  orderCount: number;
  ownEarn: number;
  treeSales: number;
  childCount: number;
  products?: { id: string; name: string; listPrice: number; supplyPrice: number }[];
  payout?: { bankName: string; accountMasked: string; accountHolder: string } | null;
  /** 2026-11-24 셀러 직업군·에이전시(관리자만) */
  occupation?: string | null;
  agencyId?: string | null;
};
type Resp = {
  viewer: { id: string; role: string; node: Node | null };
  defaults: { influencer: number; seller: number; distributorMax: number };
  nodes: Node[];
  pending: any[];
  sellerRequests: { userId: string; name: string; parentName: string | null; canReview: boolean }[];
  test?: { enabled: boolean; allowed: boolean; rows: any[] };
  agencies?: { id: string; name: string; code: string; isActive: boolean }[];
  agencyReady?: boolean;
  error?: string;
  notReady?: boolean;
};
type Mode = "admin" | "upline";
type Tab = "pending" | "tree" | "rates" | "DISTRIBUTOR" | "PARTNER" | "BUYER" | "INFLUENCER" | "SELLER" | "test" | "agency" | "agencySettle";

export const TYPE_NAME: Record<Node["type"], string> = {
  DISTRIBUTOR: DISTRIBUTOR_LABEL,
  PARTNER: PARTNER_LABEL,
  BUYER: BRAND_LABEL,
  // 2026-11-26 K 라이브 박스 관리자 화면: 가입처로 구분(K 브랜드몰 가입 = 인플루언서 셀러, K 라이브 박스 가입 = 라이브 셀러). 외부에서는 모두 '셀러'
  INFLUENCER: SELLER_UNIFIED ? "인플루언서 셀러" : "인플루언서",
  SELLER: SELLER_UNIFIED ? "라이브 셀러" : "셀러",
};
const TYPE_COLOR: Record<Node["type"], string> = {
  DISTRIBUTOR: "bg-teal-50 text-teal-700",
  PARTNER: "bg-amber-50 text-amber-700",
  BUYER: "bg-purple-50 text-purple-700",
  INFLUENCER: "bg-pink-50 text-pink-700",
  SELLER: "bg-blue-50 text-blue-700",
};
const won = (v: number) => `${Math.round(v || 0).toLocaleString("ko-KR")}원`;
const btn = "rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50";
const today = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const monthStart = (offset = 0) => {
  const d = new Date(Date.now() + 9 * 3600_000);
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1));
  return m.toISOString().slice(0, 10);
};

export default function NetworkConsole({ mode }: { mode: Mode }) {
  const { appAlert, appConfirm, appPrompt } = useAppDialog();
  const [tab, setTab] = useState<Tab>("pending");
  const [d, setD] = useState<Resp | null>(null);
  const [busy, setBusy] = useState(false);
  const [period, setPeriod] = useState<{ from: string; to: string }>({ from: "", to: "" });
  const [create, setCreate] = useState<null | "DISTRIBUTOR" | "PARTNER">(null);
  const [payoutFor, setPayoutFor] = useState<Node | null>(null);
  // 소속 트리: 접은 계정 · 이름 검색 (2026-11-24 보기 쉽게)
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  // 2026-11-28 에이전시 직접 가입 신청(승인 대기) 수 — 에이전시 관리 탭 이름·가입 승인 대기 안내에 보여 준다
  const [agencyPending, setAgencyPending] = useState(0);
  useEffect(() => {
    if (mode !== "admin" || !AGENCY_MODE) return;
    fetch("/api/admin/agencies", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setAgencyPending(Array.isArray(j?.accounts) ? j.accounts.filter((a: { status?: string }) => a.status === "PENDING").length : 0))
      .catch(() => {});
  }, [mode, tab]);

  // 다른 화면에서 ?tab=agency 처럼 들어오면 그 탭을 연다(2026-11-24)
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("tab");
    if (p && ["pending", "tree", "rates", "DISTRIBUTOR", "PARTNER", "BUYER", "INFLUENCER", "SELLER", "test", "agency", "agencySettle"].includes(p)) setTab(p as Tab);
  }, []);
  const load = useCallback(async () => {
    const q = new URLSearchParams();
    if (period.from) q.set("from", period.from);
    if (period.to) q.set("to", period.to);
    const r = await fetch(`/api/network?${q}`, { cache: "no-store" });
    setD(await r.json().catch(() => ({ error: "불러오지 못했어요." })));
  }, [period]);
  useEffect(() => {
    load();
  }, [load]);

  const call = async (body: any, ok?: string) => {
    setBusy(true);
    const r = await fetch("/api/network", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) {
      await appAlert(j.error || "처리하지 못했어요.");
      return null;
    }
    if (ok) await appAlert(ok);
    await load();
    return j;
  };
  const ask = (message: string, placeholder?: string): Promise<string | null> => appPrompt({ message, placeholder });

  const nodes = d?.nodes ?? [];
  const byId = useMemo(() => new Map(nodes.map((x) => [x.userId, x])), [nodes]);
  const kids = useMemo(() => {
    const m = new Map<string, Node[]>();
    for (const x of nodes) if (x.parentUserId && byId.has(x.parentUserId)) m.set(x.parentUserId, [...(m.get(x.parentUserId) ?? []), x]);
    return m;
  }, [nodes, byId]);
  const me = d?.viewer.node ?? null;
  const isAdmin = mode === "admin";
  const uplines = nodes.filter((x) => x.type === "DISTRIBUTOR" || x.type === "PARTNER");
  const roots = isAdmin ? nodes.filter((x) => !x.parentUserId || !byId.has(x.parentUserId)) : me ? [me] : [];

  const canEditRate = (x: Node) => x.type !== "BUYER" && (isAdmin ? true : x.parentUserId === d?.viewer.id && x.type !== "DISTRIBUTOR");
  const rateLimit = (x: Node) => (x.type === "DISTRIBUTOR" ? d?.defaults.distributorMax ?? 50 : x.parentUserId && byId.get(x.parentUserId) ? byId.get(x.parentUserId)!.rate ?? 0 : 90);

  const editRate = async (x: Node) => {
    const limit = rateLimit(x);
    const isSales = x.type === "SELLER" || x.type === "INFLUENCER";
    const v = await ask(
      `${x.name}님 수수료(%)를 입력하세요. (최대 ${limit}%${x.parentUserId ? " — 위 계정 수수료 이내" : ""})\n지금: ${x.rate ?? 0}%${isSales ? (x.rateIsCustom ? " (개인 지정)" : " (기본값)") + "\n기본값으로 되돌리려면 '기본'" : ""}`,
      String(x.rate ?? ""),
    );
    if (v === null || v.trim() === "") return;
    await call({ action: "setRate", userId: x.userId, rate: v.trim() === "기본" ? null : v.trim() });
  };
  const editParent = async (x: Node, parentUserId: string) => {
    const target = parentUserId ? byId.get(parentUserId) : null;
    if (!(await appConfirm(`${x.name}님을 ${target ? `${TYPE_NAME[target.type]} ${target.name} 아래로` : "최고관리자 직속으로"} 옮길까요?\n앞으로의 주문부터 새 소속으로 수수료가 계산돼요. (지난 주문은 그대로)`))) return;
    await call({ action: "setParent", userId: x.userId, parentUserId: parentUserId || null });
  };
  const editBrand = async (x: Node, basis: "SALES" | "SUPPLY") => {
    let rate: string | null = null;
    if (basis === "SALES") {
      rate = await ask(`${x.name} — 매출 기준 정산: 판매가에서 뺄 수수료(%)를 입력하세요.`, String(x.brandRate ?? ""));
      if (rate === null || rate.trim() === "") return;
    }
    await call({ action: "setBrandBasis", userId: x.userId, basis, rate });
  };

  if (!d) return <p className="py-16 text-center text-sm text-gray-500">불러오는 중…</p>;
  if (d.error) return <p className="py-16 text-center text-sm text-red-600">{d.error}</p>;

  const pendingCount = d.pending.filter((p) => p.status === "PENDING").length + d.sellerRequests.length;
  // [탭, 이름, 이 탭에서 하는 일] — 2026-11-24 쉬운 이름 + 한 줄 설명
  // 에이전시 방식(2026-11-24 회의): 총판·파트너·소속 트리 대신 셀러 + 에이전시(꼬리표)
  const TABS: [Tab, string, string][] = isAdmin && AGENCY_MODE
    ? [
        ["pending", `가입 승인 대기${pendingCount ? ` ${pendingCount}` : ""}`, "새로 가입을 신청한 셀러예요. 하는 일·에이전시 코드를 확인하고 ‘승인’ 또는 ‘반려’를 눌러 주세요."],
        ["SELLER", "셀러 관리", `모든 셀러(라이브 셀러·인플루언서 등)예요. 직업군과 ${AGENCY_LABEL}는 관리자만 봐요. 수수료·정산 계좌도 여기서 정해요.`],
        ["agency", `${AGENCY_LABEL} 관리${agencyPending ? ` ${agencyPending}` : ""}`, `${AGENCY_LABEL} 가입 신청을 승인하고, 직접 등록·코드 발급·로그인 계정 연결을 해요. 셀러가 가입할 때 이 코드를 넣으면 그 ${AGENCY_LABEL} 소속이 돼요.`],
        ["agencySettle", `${AGENCY_LABEL} 정산`, `달마다 ${AGENCY_LABEL}별 소속 셀러 매출과 ${AGENCY_LABEL} 수수료를 보고, 입금한 뒤 ‘입금 완료’를 눌러요.`],
        ...(BRAND_ACCOUNTS_ENABLED ? ([["BUYER", `${BRAND_LABEL} 관리`, `상품을 공급하는 계정이에요. 정산 기준(공급가 기준 / 매출 기준)을 정해요.`]] as [Tab, string, string][]) : []),
        ["test", "테스트 계정", "오픈 전 확인용 로그인 버튼을 켜고 끄고, 버튼에 넣을 계정을 관리해요. 실제 오픈 전에 꼭 꺼 주세요."],
      ]
    : isAdmin
    ? [
        ["pending", `가입 승인 대기${pendingCount ? ` ${pendingCount}` : ""}`, "새로 가입을 신청한 계정이에요. 신청 내용과 소속을 확인하고 ‘승인’ 또는 ‘반려’를 눌러 주세요."],
        ["tree", "소속 한눈에", "누가 누구 아래에 있는지 나무 모양으로 보여 줘요. ▸ 를 누르면 아래 계정을 펼치거나 접어요."],
        ["DISTRIBUTOR", `${DISTRIBUTOR_LABEL} 관리`, `가장 위 단계예요. 계정 만들기 · 수수료 · 하위 가입 승인 권한 · 소속 코드를 관리해요.`],
        ["PARTNER", `${PARTNER_LABEL} 관리`, `${DISTRIBUTOR_LABEL} 아래 단계예요(협회·MCN 등). 어느 ${DISTRIBUTOR_LABEL} 아래인지와 수수료를 정해요.`],
        // K 라이브 박스·K 브랜드몰은 바이어(브랜드사) 계정을 쓰지 않는다(2026-11-23)
        ...(BRAND_ACCOUNTS_ENABLED ? ([["BUYER", `${BRAND_LABEL} 관리`, `상품을 공급하는 계정이에요. 정산 기준(공급가 기준 / 매출 기준)을 정해요.`]] as [Tab, string, string][]) : []),
        ["INFLUENCER", "셀러 관리", `${MALL_NAME}에서 회원(${CREW_LABEL})을 모으는 인플루언서 계정이에요. 소속 · 수수료 · 셀러 승인 · 정산 계좌를 관리해요.`],
        ["SELLER", "셀러 관리", "셀러 계정이에요. 소속 · 수수료 · 정산 계좌를 관리해요."],
        ["test", "테스트 계정", "오픈 전 확인용 로그인 버튼을 켜고 끄고, 버튼에 넣을 계정을 관리해요. 실제 오픈 전에 꼭 꺼 주세요."],
      ]
    : [
        ["pending", `가입 승인 대기${pendingCount ? ` ${pendingCount}` : ""}`, "내 소속 코드로 가입을 신청한 계정이에요. 승인 권한이 있으면 여기서 승인해요."],
        ["tree", "내 아래 계정", "내 아래에 있는 계정과 매출·수익을 나무 모양으로 봐요. ▸ 를 누르면 펼치거나 접어요."],
        ["rates", "수수료별 실적", "바로 아래 계정을 수수료가 같은 것끼리 묶어서, 매출과 내 몫을 보여 줘요."],
      ];
  const TAB_DESC = Object.fromEntries(TABS.map((t) => [t[0], t[2]])) as Record<string, string>;
  const noPayout = isAdmin ? nodes.filter((x) => x.isActive && !x.isTest && x.type !== "BUYER" && (!AGENCY_MODE || x.type === "SELLER" || x.type === "INFLUENCER") && x.payout === null).length : 0;
  // 검색어가 있으면 이름·이메일이 맞는 계정과 그 위 계정만 보여 준다
  const ql = q.trim().toLowerCase();
  const hit = (x: Node): boolean => !ql || `${x.name} ${x.email ?? ""} ${x.partnerCode ?? ""}`.toLowerCase().includes(ql) || (kids.get(x.userId) ?? []).some(hit);
  const toggle = (id: string) =>
    setClosed((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  // 에이전시 방식: 셀러 관리 탭에 인플루언서도 함께(모두 셀러)
  const all = (t: Node["type"]) => nodes.filter((x) => x.type === t || (AGENCY_MODE && t === "SELLER" && x.type === "INFLUENCER"));
  const agencyName = (id: string | null | undefined) => (id ? d?.agencies?.find((a) => a.id === id)?.name ?? "(없는 에이전시)" : "");
  const totalSales = isAdmin ? roots.reduce((a, r) => a + r.treeSales, 0) : me?.treeSales ?? 0;

  const row = (x: Node, depth = 0): React.ReactElement | null => {
    if (!hit(x)) return null;
    const children = (kids.get(x.userId) ?? []).filter(hit);
    const open = !!ql || !closed.has(x.userId);
    return (
      <div key={x.userId}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-gray-100 py-2.5 text-sm" style={{ paddingLeft: depth * 20 }} data-testid="tree-row">
          {children.length > 0 ? (
            <button type="button" onClick={() => toggle(x.userId)} className="flex h-6 w-6 items-center justify-center rounded-md border border-gray-200 text-xs text-gray-600" aria-expanded={open} aria-label={`${x.name} 아래 계정 ${open ? "접기" : "펼치기"}`}>
              {open ? "▾" : "▸"}
            </button>
          ) : (
            <span className="w-6 text-center text-gray-300" aria-hidden>·</span>
          )}
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${TYPE_COLOR[x.type]}`}>{TYPE_NAME[x.type]}</span>
          <span className="font-semibold text-gray-900">{x.name || x.email}</span>
          {x.isTest && <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">테스트</span>}
          {!x.isActive && <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500">비활성</span>}
          {x.type === "INFLUENCER" && x.kliveboxEnabled && <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">셀러 승인</span>}
          <span className="text-xs text-gray-500">
            {x.type === "BUYER" ? `정산: ${x.brandBasis === "SALES" ? `매출 기준 · 수수료 ${x.brandRate ?? 0}%` : "공급가 기준"}` : `수수료 ${x.rate ?? 0}%`}
          </span>
          <span className="text-xs text-gray-500">본인 매출 {won(x.ownSales)}</span>
          {children.length > 0 && <span className="text-xs text-gray-500">아래 {x.childCount}명 포함 {won(x.treeSales)}</span>}
          <span className="text-xs font-semibold text-brand-700">수익 {won(x.ownEarn)}</span>
          {canEditRate(x) && (
            <button className={`${btn} border border-gray-300 text-gray-700`} disabled={busy} onClick={() => editRate(x)} data-testid="edit-rate">
              수수료
            </button>
          )}
        </div>
        {x.type === "BUYER" && x.products?.length ? (
          <div className="border-b border-gray-50 py-1.5 text-xs text-gray-500" style={{ paddingLeft: depth * 18 + 24 }}>
            공급 상품: {x.products.slice(0, 8).map((p) => p.name).join(" · ")}
            {x.products.length > 8 ? ` 외 ${x.products.length - 8}개` : ""}
          </div>
        ) : null}
        {open && children.map((c) => row(c, depth + 1))}
      </div>
    );
  };

  // 셀러·계정 표의 칸(2026-11-24) — PC 표와 모바일 카드가 함께 쓴다
  const cAccount = (x: Node) => (
    <>
                      <p className="font-semibold text-gray-900">
                        {x.name}
                        {x.isTest && <span className="ml-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">테스트</span>}
                        {x.type === "INFLUENCER" && !x.kliveboxEnabled && <span className="ml-1 rounded-full bg-pink-50 px-1.5 py-0.5 text-[10px] font-bold text-pink-700" title="몰에서 가입한 셀러 — 본 사이트 셀러 승인 전">{MALL_NAME} 전용</span>}
                        {x.type === "INFLUENCER" && x.sellerRequested && !x.kliveboxEnabled && <span className="ml-1 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">셀러 승인 신청함</span>}
                      </p>
                      <p className="text-xs text-gray-500">{x.email}</p>
                      {x.partnerCode && <p className="text-xs text-gray-500">소속 코드 <b className="font-mono">{x.partnerCode}</b></p>}
    </>
  );
  const cTag = (x: Node) => (
    <>
                      {AGENCY_MODE ? (
                        x.type === "SELLER" || x.type === "INFLUENCER" ? (
                          <div className="flex flex-col gap-1.5">
                            <select className="h-8 max-w-[180px] rounded-lg border border-gray-300 px-2 text-xs" value={x.occupation ?? ""} disabled={busy || !d.agencyReady} onChange={(e) => call({ action: "setOccupation", userId: x.userId, occupation: e.target.value || null })} aria-label="직업군" data-testid="set-occupation">
                              <option value="">직업군 없음</option>
                              {OCCUPATIONS.map((o) => (
                                <option key={o} value={o}>{o}</option>
                              ))}
                            </select>
                            <select className="h-8 max-w-[180px] rounded-lg border border-gray-300 px-2 text-xs" value={x.agencyId ?? ""} disabled={busy || !d.agencyReady} onChange={async (e) => { const v = e.target.value; if (await appConfirm(v ? `${x.name}님을 ${agencyName(v)} 소속으로 바꿀까요? 그달 매출부터 새 ${AGENCY_LABEL} 정산에 들어가요.` : `${x.name}님의 ${AGENCY_LABEL} 소속을 뺄까요?`)) call({ action: "setAgency", userId: x.userId, agencyId: v || null }); }} aria-label={AGENCY_LABEL} data-testid="set-agency">
                              <option value="">{AGENCY_LABEL} 없음</option>
                              {(d.agencies ?? []).map((a) => (
                                <option key={a.id} value={a.id} disabled={!a.isActive && a.id !== x.agencyId}>{a.name}{a.isActive ? "" : " (쉬는 중)"}</option>
                              ))}
                            </select>
                            {!d.agencyReady && <span className="text-[10px] text-amber-700">에이전시 표(SQL) 실행 전</span>}
                          </div>
                        ) : (
                          <span className="text-xs text-gray-400">—</span>
                        )
                      ) : x.type === "DISTRIBUTOR" ? (
                        <span className="text-xs text-gray-500">최고관리자 직속</span>
                      ) : (
                        <select className="h-8 max-w-[180px] rounded-lg border border-gray-300 px-2 text-xs" value={x.parentUserId ?? ""} disabled={busy} onChange={(e) => editParent(x, e.target.value)} aria-label="소속 변경">
                          <option value="">최고관리자 직속</option>
                          {uplines
                            .filter((u) => u.userId !== x.userId)
                            .map((u) => (
                              <option key={u.userId} value={u.userId}>
                                {TYPE_NAME[u.type]} {u.name}
                              </option>
                            ))}
                        </select>
                      )}
    </>
  );
  const cRate = (x: Node) => (
    <>
                      {x.type === "BUYER" ? (
                        <select className="h-8 rounded-lg border border-gray-300 px-2 text-xs" value={x.brandBasis ?? "SUPPLY"} disabled={busy} onChange={(e) => editBrand(x, e.target.value as "SALES" | "SUPPLY")} aria-label="정산 기준">
                          <option value="SUPPLY">공급가 기준</option>
                          <option value="SALES">매출 기준{x.brandBasis === "SALES" ? ` (${x.brandRate ?? 0}%)` : ""}</option>
                        </select>
                      ) : (
                        <button className={`${btn} border border-gray-300 text-gray-700`} disabled={busy} onClick={() => editRate(x)}>
                          {x.rate ?? 0}%{(x.type === "SELLER" || x.type === "INFLUENCER") && !x.rateIsCustom ? " (기본)" : ""}
                        </button>
                      )}
                      {x.type === "BUYER" && x.brandBasis === "SALES" && (
                        <button className={`${btn} ml-1 border border-gray-300 text-gray-700`} onClick={() => editBrand(x, "SALES")}>
                          {x.brandRate ?? 0}%
                        </button>
                      )}
    </>
  );
  const cSales = (x: Node) => (
    <>
                      {won(x.ownSales)}
                      {x.childCount > 0 && <span className="block text-gray-500">하위 포함 {won(x.treeSales)}</span>}
    </>
  );
  const cEarn = (x: Node) => (
    <>
{won(x.ownEarn)}
    </>
  );
  const cActions = (x: Node) => (
    <>
                      <div className="flex flex-wrap gap-1.5">
                        {(x.type === "DISTRIBUTOR" || x.type === "PARTNER") && (
                          <>
                            <button className={`${btn} ${x.canApprove ? "bg-emerald-600 text-white tone-on" : "border border-gray-300 text-gray-700"}`} disabled={busy} onClick={() => call({ action: "setCanApprove", userId: x.userId, enabled: !x.canApprove })} data-testid="toggle-approve">
                              하위 승인 {x.canApprove ? "켜짐" : "꺼짐"}
                            </button>
                            <button className={`${btn} border border-gray-300 text-gray-700`} disabled={busy} onClick={() => call({ action: "newCode", userId: x.userId })}>
                              {x.partnerCode ? "코드 다시 발급" : "코드 발급"}
                            </button>
                          </>
                        )}
                        {x.type === "INFLUENCER" && !SELLER_NO_APPROVAL && (
                          <button
                            className={`${btn} ${x.kliveboxEnabled ? "bg-blue-600 text-white tone-on" : "border border-gray-300 text-gray-700"}`}
                            disabled={busy}
                            data-testid="toggle-seller"
                            onClick={async () =>
                              (await appConfirm(x.kliveboxEnabled ? `${x.name}님의 셀러 승인을 취소할까요? 몰 전용으로 돌아가요(데이터 유지).` : `${x.name}님을 셀러로 승인할까요? 같은 아이디로 셀러 기능을 써요.`)) &&
                              call({ action: "klivebox", userId: x.userId, enabled: !x.kliveboxEnabled })
                            }
                          >
                            셀러 승인 {x.kliveboxEnabled ? "켜짐" : "꺼짐"}
                          </button>
                        )}
                        {x.type === "BUYER" && x.products && <span className="text-xs text-gray-500">공급 상품 {x.products.length}개</span>}
                        {mode === "admin" && (
                          <button className={`${btn} ${x.payout ? "border border-gray-300 text-gray-700" : "border border-amber-300 bg-amber-50 text-amber-800"}`} disabled={busy} onClick={() => setPayoutFor(x)} data-testid="edit-payout">
                            {x.payout ? `정산 ${x.payout.bankName} ${x.payout.accountMasked}` : "정산 정보 등록"}
                          </button>
                        )}
                      </div>
    </>
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-gray-900">{isAdmin ? (AGENCY_MODE ? `셀러·${AGENCY_LABEL} 관리` : "가입 승인·소속 구조") : me ? `${TYPE_NAME[me.type]} 관리` : "소속 관리"}</h1>
        <p className="mt-1 text-sm text-gray-600">
          {isAdmin
            ? AGENCY_MODE ? `셀러 가입 신청을 승인하고, 셀러·${AGENCY_LABEL}와 수수료·정산 계좌를 관리해요.` : `가입 신청을 승인하고, 계정마다 누구 아래에 있는지(소속)와 수수료를 정하는 곳이에요.`
            : `내 아래 계정의 실적과 수수료를 관리해요. 바로 아래 계정에게 내 수수료(${me?.rate ?? 0}%) 안에서 수수료를 정해 줄 수 있고, 나는 "내 % − 아래 %"를 가져가요.`}
        </p>
      </div>

      {AGENCY_MODE && isAdmin ? <HowItWorksAgency /> : <HowItWorks admin={isAdmin} />}

      <DateRangeBar value={period} onChange={setPeriod} label="매출·수익 기간" />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {isAdmin && AGENCY_MODE ? (
          <>
            <Card label="셀러(라이브·인플루언서 등)" value={`${all("SELLER").length}명`} />
            <Card label={AGENCY_LABEL} value={`${(d.agencies ?? []).filter((a) => a.isActive).length}곳`} />
            <Card label={`기간 ${MALL_NAME} 매출`} value={won(all("SELLER").reduce((a, x) => a + x.ownSales, 0))} />
            <Card label="승인 대기" value={`${pendingCount}건`} />
          </>
        ) : isAdmin ? (
          <>
            <Card label={`${DISTRIBUTOR_LABEL}·${PARTNER_LABEL}`} value={`${all("DISTRIBUTOR").length} · ${all("PARTNER").length}`} />
            {BRAND_ACCOUNTS_ENABLED ? (
              <Card label={`${BRAND_LABEL}·셀러·인플루언서`} value={`${all("BUYER").length} · ${all("SELLER").length} · ${all("INFLUENCER").length}`} />
            ) : (
              <Card label="셀러(라이브·인플루언서)" value={`${all("SELLER").length + all("INFLUENCER").length}명`} />
            )}
            <Card label="기간 매출(판매·공급)" value={won(totalSales)} />
            <Card label="승인 대기" value={`${pendingCount}건`} />
          </>
        ) : (
          <>
            <Card label="내 수수료" value={`${me?.rate ?? 0}%`} />
            <Card label="하위 계정" value={`${Math.max(0, nodes.length - 1)}개`} />
            <Card label="하위 전체 매출" value={won(me?.treeSales ?? 0)} />
            <Card label="내 수익(차등)" value={won(me?.ownEarn ?? 0)} />
          </>
        )}
      </div>

      {(pendingCount > 0 && tab !== "pending") || noPayout > 0 ? (
        <div className="space-y-2" data-testid="todo">
          {pendingCount > 0 && tab !== "pending" && (
            <button type="button" onClick={() => setTab("pending")} className="flex w-full items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm">
              <span>
                <b className="text-amber-900">지금 할 일</b> <span className="text-amber-800">가입 승인을 기다리는 신청이 {pendingCount}건 있어요.</span>
              </span>
              <span className="shrink-0 text-xs font-bold text-amber-900">바로 보기 →</span>
            </button>
          )}
          {noPayout > 0 && (
            <p className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-xs text-gray-600">
              정산 계좌가 없는 계정이 <b className="text-gray-900">{noPayout}개</b> 있어요. 각 관리 탭의 ‘정산 정보 등록’ 버튼(노란색)으로 넣을 수 있어요. 계좌가 없으면 수익이 생겨도 보내 드릴 수 없어요.
            </p>
          )}
        </div>
      ) : null}

      {!isAdmin && me?.partnerCode && (
        <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-sm text-gray-700" data-testid="my-code">
          내 소속 코드 <b className="font-mono text-brand-700">{me.partnerCode}</b> — 인플루언서·{BRAND_LABEL}가 {MALL_NAME} 가입 신청 때 이 코드를 넣으면 내 아래로 들어와요.
          {me.type === "PARTNER" ? " 셀러는 최고관리자에게 소속 연결을 요청해 주세요." : ` ${PARTNER_LABEL}·셀러 연결은 최고관리자에게 요청해 주세요.`}
          <span className="ml-1 text-xs text-gray-500">가입 링크: /mall/signup?mode=account&code={me.partnerCode}</span>
          {!me.canApprove && <span className="ml-1 text-xs text-amber-700">(하위 가입 승인 권한이 꺼져 있어요 — 최고관리자가 승인해요)</span>}
        </div>
      )}

      <div className="grid grid-cols-3 gap-1 rounded-xl bg-gray-100 p-1 sm:flex sm:flex-wrap" role="tablist">
        {TABS.map(([k, l, desc]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-lg px-2 py-2 text-center text-[13px] font-semibold leading-tight break-keep transition sm:px-3.5 sm:text-sm ${tab === k ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"}`} data-testid={`tab-${k}`} title={desc}>
            {l}
          </button>
        ))}
      </div>
      <p className="-mt-2 rounded-lg bg-gray-50 px-3 py-2 text-xs leading-relaxed text-gray-600" data-testid="tab-desc">{TAB_DESC[tab]}</p>

      {tab === "pending" && (
        <section className="space-y-3">
          {isAdmin && AGENCY_MODE && agencyPending > 0 && (
            <button type="button" onClick={() => setTab("agency")} className="w-full rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-left text-sm text-rose-700" data-testid="pending-agency-apply">
              {AGENCY_LABEL} 가입 신청 <b>{agencyPending}건</b>이 승인을 기다려요 → ‘{AGENCY_LABEL} 관리’ 탭에서 승인·반려
            </button>
          )}
          {d.pending.length === 0 && d.sellerRequests.length === 0 && <p className="rounded-xl border border-gray-200 bg-white py-10 text-center text-sm text-gray-500">승인 대기 중인 신청이 없어요.</p>}
          {d.pending.map((a) => (
            <div key={a.userId} className="rounded-xl border border-gray-200 bg-white p-4 text-sm" data-testid="pending-row">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${TYPE_COLOR[a.type as Node["type"]] ?? "bg-gray-100"}`}>{TYPE_NAME[a.type as Node["type"]] ?? a.type}</span>
                <b className="text-gray-900">{a.name}</b>
                <span className="text-xs text-gray-500">{a.email} · {a.phone}</span>
                {a.status === "REJECTED" && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-600">반려됨 — {a.rejectReason}</span>}
              </div>
              {AGENCY_MODE ? (
                <p className="mt-1.5 text-xs text-gray-600" data-testid="pending-agency">
                  하는 일: <b>{a.data?.occupation ?? "-"}</b> · {AGENCY_LABEL}: {a.agencyName ? <b>{a.agencyName} ({a.agencyCode})</b> : a.agencyCode ? <span className="text-amber-700">코드 {a.agencyCode} — 찾을 수 없음</span> : "없음"}
                </p>
              ) : (
              <p className="mt-1.5 text-xs text-gray-600">
                소속: {a.parentName ? `${a.parentName} (코드 ${a.partnerCode})` : a.partnerCode ? `코드 ${a.partnerCode} — 찾을 수 없음` : "없음(최고관리자 직속)"}
              </p>
              )}
              <p className="mt-1 text-xs text-gray-500">
                {Object.entries(a.data || {})
                  .filter(([k]) => !["accountNumber", "agencyCode", "occupation"].includes(k))
                  .map(([k, v]) => `${FIELD[k] ?? k}: ${v}`)
                  .join(" · ")}
              </p>
              {a.status === "PENDING" && a.canReview && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {isAdmin && !AGENCY_MODE && (
                    <select className="h-8 rounded-lg border border-gray-300 px-2 text-xs" defaultValue={a.parentUserId ?? ""} id={`par-${a.userId}`} aria-label="소속">
                      <option value="">최고관리자 직속</option>
                      {uplines.map((u) => (
                        <option key={u.userId} value={u.userId}>
                          {TYPE_NAME[u.type]} {u.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    className={`${btn} bg-brand-500 text-white hover:bg-brand-600`}
                    disabled={busy}
                    data-testid="approve"
                    onClick={async () => {
                      if (!(await appConfirm(`${a.name}님을 ${TYPE_NAME[a.type as Node["type"]]}(으)로 승인할까요?`))) return;
                      const sel = isAdmin && !AGENCY_MODE ? (document.getElementById(`par-${a.userId}`) as HTMLSelectElement | null)?.value ?? "" : undefined;
                      await call({ action: "approve", userId: a.userId, ...(isAdmin && !AGENCY_MODE ? { parentUserId: sel || null } : {}) }, "승인했어요.");
                    }}
                  >
                    승인
                  </button>
                  <button
                    className={`${btn} border border-gray-300 text-gray-700`}
                    disabled={busy}
                    onClick={async () => {
                      const reason = await ask(`${a.name}님 신청을 반려할 사유를 적어 주세요. (신청자에게 보여요)`);
                      if (reason) await call({ action: "reject", userId: a.userId, reason });
                    }}
                  >
                    반려
                  </button>
                </div>
              )}
              {a.status === "PENDING" && !a.canReview && <p className="mt-2 text-xs text-amber-700">승인 권한이 없어요 — 최고관리자가 승인해요.</p>}
            </div>
          ))}
          {d.sellerRequests.map((s) => (
            <div key={s.userId} className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/40 p-4 text-sm" data-testid="seller-request">
              <span className="rounded-full bg-pink-50 px-2 py-0.5 text-[11px] font-bold text-pink-700">셀러 신청</span>
              <b>{s.name}</b>
              <span className="text-xs text-gray-500">인플루언서{s.parentName ? ` · 소속 ${s.parentName}` : ""}</span>
              {s.canReview ? (
                <span className="ml-auto flex gap-2">
                  <button className={`${btn} bg-brand-500 text-white hover:bg-brand-600`} disabled={busy} data-testid="seller-approve" onClick={async () => (await appConfirm(`${s.name}님을 셀러로 승인할까요? 같은 아이디로 셀러 기능을 쓸 수 있어요.`)) && call({ action: "sellerReview", userId: s.userId, approve: true }, "셀러로 승인했어요.")}>
                    셀러 승인
                  </button>
                  <button className={`${btn} border border-gray-300 text-gray-700`} disabled={busy} onClick={() => call({ action: "sellerReview", userId: s.userId, approve: false })}>
                    반려
                  </button>
                </span>
              ) : (
                <span className="ml-auto text-xs text-amber-700">최고관리자가 승인해요</span>
              )}
            </div>
          ))}
        </section>
      )}

      {tab === "tree" && (
        <section className="rounded-xl border border-gray-200 bg-white p-4" data-testid="tree">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·이메일·소속 코드로 찾기" className="h-8 min-w-[200px] flex-1 rounded-lg border border-gray-300 px-2.5 text-xs" aria-label="계정 찾기" />
            <button type="button" className={`${btn} border border-gray-300 text-gray-700`} onClick={() => setClosed(new Set())}>모두 펼치기</button>
            <button type="button" className={`${btn} border border-gray-300 text-gray-700`} onClick={() => setClosed(new Set(nodes.filter((x) => (kids.get(x.userId) ?? []).length).map((x) => x.userId)))}>모두 접기</button>
          </div>
          <div className="mb-2 flex flex-wrap gap-1.5 text-[11px] text-gray-500">
            {(Object.keys(TYPE_NAME) as Node["type"][])
              .filter((t) => BRAND_ACCOUNTS_ENABLED || t !== "BUYER")
              .map((t) => (
                <span key={t} className={`rounded-full px-2 py-0.5 font-bold ${TYPE_COLOR[t]}`}>{TYPE_NAME[t]}</span>
              ))}
            <span className="py-0.5">· 수수료 = 이 단계에 주는 % · 수익 = 그 계정이 실제로 받는 돈(내 % − 아래 %)</span>
          </div>
          {roots.length === 0 ? <p className="py-8 text-center text-sm text-gray-500">아직 계정이 없어요.</p> : roots.map((r) => row(r))}
          {ql && roots.every((r) => !hit(r)) && <p className="py-6 text-center text-sm text-gray-500">‘{q}’에 맞는 계정이 없어요.</p>}
        </section>
      )}

      {tab === "rates" && me && (
        <section className="rounded-xl border border-gray-200 bg-white p-4">
          <h2 className="text-sm font-bold text-gray-900">바로 아래 계정 — 수익률별</h2>
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-xs text-gray-500">
              <tr>
                <th className="py-2">수수료</th>
                <th>계정 수</th>
                <th>하위 포함 매출</th>
                <th>그 계정들의 수익</th>
                <th>내 몫(차이)</th>
              </tr>
            </thead>
            <tbody>
              {groupRates(kids.get(me.userId) ?? []).map((g) => (
                <tr key={g.key} className="border-t border-gray-100" data-testid="rate-group">
                  <td className="py-2 font-semibold">{g.key === "BUYER" ? `${BRAND_LABEL}(공급 매출)` : `${g.rate}%`}</td>
                  <td>{g.count}개</td>
                  <td>{won(g.sales)}</td>
                  <td>{won(g.earn)}</td>
                  <td className="text-brand-700">{g.key === "BUYER" ? `${me.rate ?? 0}%` : `${Math.max(0, (me.rate ?? 0) - (g.rate ?? 0))}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(kids.get(me.userId) ?? []).length === 0 && <p className="py-6 text-center text-sm text-gray-500">아직 아래 계정이 없어요.</p>}
        </section>
      )}

      {isAdmin && AGENCY_MODE && (tab === "agency" || tab === "agencySettle") && <AgencyConsole view={tab === "agency" ? "manage" : "settle"} onChanged={load} />}

      {isAdmin && ["DISTRIBUTOR", "PARTNER", "BUYER", "INFLUENCER", "SELLER"].includes(tab) && (
        <section className="space-y-3">
          {(tab === "DISTRIBUTOR" || tab === "PARTNER") && (
            <div className="flex justify-end">
              <button className={`${btn} bg-brand-500 text-white hover:bg-brand-600`} onClick={() => setCreate(tab as "DISTRIBUTOR" | "PARTNER")} data-testid="create-open">
                {TYPE_NAME[tab as Node["type"]]} 만들기
              </button>
            </div>
          )}
          {create && <CreateForm type={create} uplines={[...all("DISTRIBUTOR"), ...all("PARTNER")]} max={d.defaults.distributorMax} busy={busy} onCancel={() => setCreate(null)} onSubmit={async (body) => (await call({ action: "createAccount", ...body }, `${TYPE_NAME[create]} 계정을 만들었어요.`)) && setCreate(null)} />}
          {payoutFor && (
            <PayoutForm
              node={payoutFor}
              busy={busy}
              onCancel={() => setPayoutFor(null)}
              onSubmit={async (body) => (await call({ action: "setPayout", userId: payoutFor.userId, ...body }, "정산 정보를 저장했어요.")) && setPayoutFor(null)}
            />
          )}
          <ul className="grid gap-1 rounded-xl bg-gray-50 px-3 py-2 text-[11px] leading-relaxed text-gray-600 md:grid-cols-2">
            {AGENCY_MODE ? (
              <li>· <b>직업군 · {AGENCY_LABEL}</b>: 관리자만 보는 구분이에요. {AGENCY_LABEL}를 바꾸면 그달 매출부터 새 {AGENCY_LABEL} 정산에 들어가요.</li>
            ) : (
              <li>· <b>소속(위 계정)</b>: 이 계정이 누구 아래에 있는지예요. 바꾸면 다음 주문부터 새 소속으로 계산돼요.</li>
            )}
            <li>· <b>{tab === "BUYER" ? "정산 기준" : "수수료"}</b>: {tab === "BUYER" ? "공급가로 정산할지, 판매가에서 수수료를 뺄지 정해요." : "판매 금액의 몇 %를 이 단계에 줄지예요. 위 계정 수수료보다 클 수 없어요."}</li>
            <li>· <b>{AGENCY_MODE ? `${MALL_NAME} 매출` : "본인 매출 / 하위 포함"}</b>: {AGENCY_MODE ? `이 셀러의 쿠폰·코드로 들어온 회원이 ${MALL_NAME}에서 산 금액이에요(기간 기준).` : "이 계정 소속으로 팔린 금액 / 아래 계정까지 합친 금액이에요."}</li>
            <li>· <b>수익</b>: {AGENCY_MODE ? `이 셀러가 받는 ${MALL_NAME} 판매 수익(적립)이에요.` : "이 계정이 받는 돈이에요(내 % − 바로 아래 %)."}</li>
          </ul>
          {/* 모바일: 표 대신 카드 */}
          <ul className="space-y-2 md:hidden" data-testid="type-cards">
            {all(tab as Node["type"]).map((x) => (
              <li key={x.userId} className="rounded-xl border border-gray-200 bg-white p-3.5 text-sm" data-testid="type-card">
                {cAccount(x)}
                <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-gray-100 pt-2.5 text-xs">
                  <div className="col-span-2">
                    <p className="mb-1 text-[11px] text-gray-400">{AGENCY_MODE ? `직업군 · ${AGENCY_LABEL}` : "소속(위 계정)"}</p>
                    {cTag(x)}
                  </div>
                  <div>
                    <p className="mb-1 text-[11px] text-gray-400">{tab === "BUYER" ? "정산 기준" : "수수료"}</p>
                    {cRate(x)}
                  </div>
                  <div>
                    <p className="mb-1 text-[11px] text-gray-400">{AGENCY_MODE ? `${MALL_NAME} 매출` : "본인 매출"} · 수익</p>
                    <div className="text-gray-700">{cSales(x)}</div>
                    <div className="font-semibold text-brand-700">{cEarn(x)}</div>
                  </div>
                </div>
                <div className="mt-2.5 border-t border-gray-100 pt-2.5">{cActions(x)}</div>
              </li>
            ))}
            {all(tab as Node["type"]).length === 0 && <li className="rounded-xl border border-gray-200 bg-white py-8 text-center text-sm text-gray-500">계정이 없어요.</li>}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl md:block border border-gray-200 bg-white">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-gray-50 text-left text-xs text-gray-500">
                <tr>
                  <th className="px-3 py-2">계정</th>
                  <th className="px-3 py-2">{AGENCY_MODE ? `직업군 · ${AGENCY_LABEL}` : "소속(위 계정)"}</th>
                  <th className="px-3 py-2">{tab === "BUYER" ? "정산 기준" : "수수료"}</th>
                  <th className="px-3 py-2">{AGENCY_MODE ? `${MALL_NAME} 매출` : "본인 매출 / 하위 포함"}</th>
                  <th className="px-3 py-2">수익</th>
                  <th className="px-3 py-2">관리</th>
                </tr>
              </thead>
              <tbody>
                {all(tab as Node["type"]).map((x) => (
                  <tr key={x.userId} className="border-t border-gray-100 align-top" data-testid="type-row">
                    <td className="px-3 py-2.5">{cAccount(x)}</td>
                    <td className="px-3 py-2.5">{cTag(x)}</td>
                    <td className="px-3 py-2.5">{cRate(x)}</td>
                    <td className="px-3 py-2.5 text-xs text-gray-700">{cSales(x)}</td>
                    <td className="px-3 py-2.5 text-xs font-semibold text-brand-700">{cEarn(x)}</td>
                    <td className="px-3 py-2.5">{cActions(x)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {all(tab as Node["type"]).length === 0 && <p className="py-8 text-center text-sm text-gray-500">계정이 없어요.</p>}
          </div>
          {tab === "BUYER" && <p className="text-xs text-gray-500">{BRAND_LABEL} 상품 연결: 폐쇄몰 관리 &gt; 상품에서 상품마다 &lsquo;공급 {BRAND_LABEL}&rsquo;를 고르면 그 상품 매출이 이 {BRAND_LABEL}와 위 계정에 잡혀요.</p>}
        </section>
      )}

      {isAdmin && tab === "test" && d.test && (
        <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <b>테스트 로그인</b>
            <button className={`${btn} ${d.test.enabled ? "bg-emerald-600 text-white tone-on" : "border border-gray-300"}`} disabled={busy} onClick={() => call({ action: "testToggle", enabled: !d.test!.enabled })}>
              {d.test.enabled ? "켜짐" : "꺼짐"}
            </button>
          </div>
          <p className="text-[11px] text-gray-500">켜 두면 {MALL_NAME} 로그인 화면에 아래 계정 버튼이 보이고, 누르면 비밀번호 없이 바로 로그인돼요. 테스트 계정 주문은 수익·정산이 생기지 않아요(주문 목록·매출 합계에는 보여요).</p>
          <p className={`text-[11px] font-semibold ${d.test.allowed ? "text-emerald-700" : "text-amber-700"}`} data-testid="test-allowed">
            {d.test.allowed ? "스위치가 켜져 있으면 실서버를 포함해 로그인 화면에 테스트 버튼이 나와요. 실제 오픈 전에 꼭 꺼 주세요." : "이 서버는 설정(MALL_TEST_ACCOUNTS=0)으로 테스트 로그인이 완전히 막혀 있어요."}
          </p>
          <ul className="divide-y divide-gray-100">
            {d.test.rows.map((r: any) => (
              <li key={r.userId} className="flex items-center gap-2 py-2">
                <b>{r.label}</b>
                <span className="text-xs text-gray-500">
                  {r.name} · {r.email} · {r.role}
                </span>
                <button className={`${btn} ml-auto border border-gray-300`} disabled={busy} onClick={() => call({ action: "testRemove", userId: r.userId })}>
                  빼기
                </button>
              </li>
            ))}
          </ul>
          <button
            className={`${btn} border border-gray-300`}
            disabled={busy}
            onClick={async () => {
              const key = await ask("테스트 계정으로 등록할 회원 이메일(또는 ID)");
              if (!key) return;
              const label = await ask("버튼에 보일 이름", "예) 테스트 셀러");
              await call({ action: "testAdd", userIdOrEmail: key, label: label ?? "" });
            }}
          >
            테스트 계정 추가
          </button>
        </section>
      )}
    </div>
  );
}

const FIELD: Record<string, string> = {
  channelUrl: "채널",
  channelName: "채널 이름",
  subscribers: "구독자",
  brandName: "브랜드명",
  companyName: "상호",
  managerName: "담당자",
  businessNo: "사업자번호",
  mainProducts: "주요 상품",
  bankName: "은행",
  accountHolder: "예금주",
};

function groupRates(list: Node[]) {
  const g = new Map<string, { key: string; rate: number | null; count: number; sales: number; earn: number }>();
  for (const x of list) {
    const key = x.type === "BUYER" ? "BUYER" : String(x.rate ?? 0);
    const cur = g.get(key) ?? { key, rate: x.type === "BUYER" ? null : x.rate ?? 0, count: 0, sales: 0, earn: 0 };
    cur.count += 1;
    cur.sales += x.treeSales;
    cur.earn += x.ownEarn;
    g.set(key, cur);
  }
  return [...g.values()].sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
}

/** 처음 보는 사람을 위한 설명 — 구조와 수수료 나누는 방법을 예시로 (2026-11-24) */
/** 에이전시 방식 설명(2026-11-24) */
function HowItWorksAgency() {
  return (
    <details className="rounded-xl border border-gray-200 bg-white p-4 text-sm" data-testid="how-it-works">
      <summary className="cursor-pointer font-semibold text-gray-900">처음이면 읽어 보세요 — 셀러와 {AGENCY_LABEL}는 이렇게 돼요</summary>
      <div className="mt-3 space-y-3 text-xs leading-relaxed text-gray-600">
        <div>
          <p className="font-semibold text-gray-800">① 계정은 셀러 · 크루뿐</p>
          <p className="mt-1">쿠폰을 뿌리는 사람은 모두 ‘셀러’예요(라이브 셀러·인플루언서·유통사 대표·방판 대표 등). 이 구분은 ‘직업군’으로 관리자만 봐요. 셀러가 데려온 구매자는 크루예요.</p>
        </div>
        <div>
          <p className="font-semibold text-gray-800">② {AGENCY_LABEL} = 꼬리표</p>
          <p className="mt-1">{AGENCY_LABEL}는 K 라이브 박스 회원가입에서 직접 가입 신청하고 최고관리자 승인 후 로그인해 활동해요(최고관리자가 ‘{AGENCY_LABEL} 관리’에서 대리 등록·로그인 계정 연결도 할 수 있어요). 승인되면 코드가 켜져요. 셀러가 가입할 때 그 코드를 넣으면 그 {AGENCY_LABEL} 소속이 되고, 코드가 없으면 비워 두고 가입해요.</p>
        </div>
        <div>
          <p className="font-semibold text-gray-800">③ {AGENCY_LABEL} 수수료</p>
          <p className="mt-1">소속 셀러 매출 × {AGENCY_LABEL} 수수료(기본 2%, {AGENCY_LABEL}마다 바꿀 수 있음)를 달마다 계산해요. 예) 소속 셀러 매출 1,000만 원 × 2% = <b>20만 원</b>. 셀러 수익에서 빼지 않고 따로 정산해요(계산서·기부 등). 입금한 뒤 ‘{AGENCY_LABEL} 정산’에서 ‘입금 완료’를 눌러 기록해요.</p>
        </div>
      </div>
    </details>
  );
}

function HowItWorks({ admin }: { admin: boolean }) {
  const chain = [DISTRIBUTOR_LABEL, PARTNER_LABEL, "셀러"];
  return (
    <details className="rounded-xl border border-gray-200 bg-white p-4 text-sm" data-testid="how-it-works">
      <summary className="cursor-pointer font-semibold text-gray-900">처음이면 읽어 보세요 — 소속과 수수료는 이렇게 돼요</summary>
      <div className="mt-3 space-y-3 text-xs leading-relaxed text-gray-600">
        <div>
          <p className="font-semibold text-gray-800">① 소속 구조</p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-gray-900 px-2 py-0.5 font-bold text-white">최고관리자</span>
            {chain.map((c) => (
              <span key={c} className="flex items-center gap-1.5">
                <span className="text-gray-400">→</span>
                <span className="rounded-full px-2 py-0.5 font-bold text-brand-700" style={{ background: "#f3f4f6" }}>{c}</span>
              </span>
            ))}
          </p>
          <p className="mt-1">위 계정이 아래 계정을 데려오고, 아래 계정이 판매하면 위 계정들도 몫을 나눠 받아요. 위 계정이 없으면 ‘최고관리자 직속’이에요.</p>
        </div>
        <div>
          <p className="font-semibold text-gray-800">② 수수료 나누는 방법(차등)</p>
          <p className="mt-1">각 단계는 ‘내 수수료 − 바로 아래 수수료’를 가져가요. 아래에 내 수수료보다 큰 값은 줄 수 없어요.</p>
          <div className="mt-2 overflow-x-auto">
            <table className="min-w-[320px] text-left">
              <thead className="text-gray-500"><tr><th className="pr-4 font-medium">예) 10만 원 판매</th><th className="pr-4 font-medium">정해진 수수료</th><th className="font-medium">실제로 받는 돈</th></tr></thead>
              <tbody>
                <tr><td className="pr-4">{DISTRIBUTOR_LABEL}</td><td className="pr-4">10%</td><td>10% − 7% = 3% → <b>3,000원</b></td></tr>
                <tr><td className="pr-4">{PARTNER_LABEL}</td><td className="pr-4">7%</td><td>7% − 5% = 2% → <b>2,000원</b></td></tr>
                <tr><td className="pr-4">셀러</td><td className="pr-4">5%</td><td>5% → <b>5,000원</b></td></tr>
              </tbody>
            </table>
          </div>
        </div>
        <div>
          <p className="font-semibold text-gray-800">③ 가입 승인</p>
          <p className="mt-1">가입 신청이 오면 ‘가입 승인 대기’에 쌓여요. 소속 코드를 넣고 신청하면 그 계정 아래로 들어오고, 승인할 때 소속을 바꿀 수도 있어요. {admin ? `${DISTRIBUTOR_LABEL}·${PARTNER_LABEL}에게 ‘하위 승인’을 켜 주면 그 계정이 직접 승인할 수 있어요.` : "‘하위 승인’ 권한이 꺼져 있으면 최고관리자가 승인해요."}</p>
        </div>
      </div>
    </details>
  );
}

function Card({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="mt-1 text-lg font-bold text-gray-900">{value}</p>
    </div>
  );
}

/** 정산 정보 등록 — 가입 때 받지 않고 승인 후 최고관리자가 입력 (2026-11-23) */
function PayoutForm({ node, busy, onCancel, onSubmit }: { node: Node; busy: boolean; onCancel: () => void; onSubmit: (body: any) => void }) {
  const [f, setF] = useState<Record<string, string>>({ bankName: node.payout?.bankName ?? "", accountHolder: node.payout?.accountHolder ?? "" });
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const input = "h-9 w-full rounded-lg border border-gray-300 px-2 text-sm";
  return (
    <form
      className="grid gap-2 rounded-xl border border-gray-200 bg-white p-4 md:grid-cols-3"
      data-testid="payout-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(f);
      }}
    >
      <p className="text-sm font-bold md:col-span-3">
        {node.name} — 정산 정보 {node.payout ? `수정 (현재 ${node.payout.bankName} ${node.payout.accountMasked})` : "등록"}
      </p>
      <label className="text-xs text-gray-600">은행<input className={input} value={f.bankName ?? ""} onChange={(e) => set("bankName", e.target.value)} name="bankName" /></label>
      <label className="text-xs text-gray-600">계좌번호(숫자만)<input className={input} inputMode="numeric" value={f.accountNumber ?? ""} onChange={(e) => set("accountNumber", e.target.value)} name="accountNumber" placeholder={node.payout ? "새 계좌번호 전체를 입력" : ""} /></label>
      <label className="text-xs text-gray-600">예금주<input className={input} value={f.accountHolder ?? ""} onChange={(e) => set("accountHolder", e.target.value)} name="accountHolder" /></label>
      <div className="flex gap-2 md:col-span-3">
        <button type="submit" className={`${btn} bg-brand-500 text-white hover:bg-brand-600`} disabled={busy} data-testid="payout-submit">
          저장
        </button>
        <button type="button" className={`${btn} border border-gray-300`} onClick={onCancel}>
          취소
        </button>
      </div>
    </form>
  );
}

function CreateForm({
  type,
  uplines,
  max,
  busy,
  onCancel,
  onSubmit,
}: {
  type: "DISTRIBUTOR" | "PARTNER";
  uplines: Node[];
  max: number;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (body: any) => void;
}) {
  const [f, setF] = useState<Record<string, string>>({});
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const input = "h-9 w-full rounded-lg border border-gray-300 px-2 text-sm";
  return (
    <form
      className="grid gap-2 rounded-xl border border-gray-200 bg-white p-4 md:grid-cols-3"
      data-testid="create-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ type, ...f });
      }}
    >
      <p className="text-sm font-bold md:col-span-3">{TYPE_NAME[type]} 만들기 — 최고관리자가 직접 만들고 바로 승인돼요</p>
      <label className="text-xs text-gray-600">이름(상호)<input className={input} value={f.name ?? ""} onChange={(e) => set("name", e.target.value)} name="name" /></label>
      <label className="text-xs text-gray-600">이메일(로그인 아이디)<input className={input} type="email" value={f.email ?? ""} onChange={(e) => set("email", e.target.value)} name="email" /></label>
      <label className="text-xs text-gray-600">비밀번호(영문·숫자 8자 이상)<input className={input} type="password" value={f.password ?? ""} onChange={(e) => set("password", e.target.value)} name="password" /></label>
      <label className="text-xs text-gray-600">휴대폰<input className={input} value={f.phone ?? ""} onChange={(e) => set("phone", e.target.value)} name="phone" /></label>
      <label className="text-xs text-gray-600">수수료(%) — 최대 {max}%<input className={input} inputMode="decimal" value={f.rate ?? ""} onChange={(e) => set("rate", e.target.value)} name="rate" /></label>
      {type === "PARTNER" && (
        <label className="text-xs text-gray-600">
          소속 {TYPE_NAME.DISTRIBUTOR}·{TYPE_NAME.PARTNER}(선택)
          <select className={input} value={f.parentUserId ?? ""} onChange={(e) => set("parentUserId", e.target.value)} name="parentUserId">
            <option value="">최고관리자 직속</option>
            {uplines.map((u) => (
              <option key={u.userId} value={u.userId}>
                [{TYPE_NAME[u.type]}] {u.name} ({u.rate ?? 0}%)
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="flex gap-2 md:col-span-3">
        <button type="submit" className={`${btn} bg-brand-500 text-white hover:bg-brand-600`} disabled={busy} data-testid="create-submit">
          만들기
        </button>
        <button type="button" className={`${btn} border border-gray-300`} onClick={onCancel}>
          취소
        </button>
      </div>
    </form>
  );
}
