"use client";

import { Icon } from '@/components/shared/Icon';
import { useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, Coins, CreditCard, Files, History, Send, Loader2, RefreshCw } from "lucide-react";
import AlimtalkChargeHistory from "@/components/admin/AlimtalkChargeHistory";
import { useAdminTab } from "@/components/admin/useAdminTab";
import Tabs from "@/components/ui/Tabs";
import AlimtalkTemplateRegister from "@/components/admin/AlimtalkTemplateRegister";
import AlimtalkFreeSend from "@/components/admin/AlimtalkFreeSend";
import { AlimtalkTemplatePreviewButton } from "@/components/shared/AlimtalkTemplatePreview";

interface SellerUsage {
  sellerId: string | null;
  sellerKey: string;
  sellerName: string | null;
  shopName: string;
  alimtalkCount: number;
  smsCount: number;
  acceptedCount: number;
  failCount: number;
  sendCount: number;
  cost: number;
  lastSentAt: string | null;
}

interface PurposeUsage {
  purpose: string;
  alimtalkCount: number;
  smsCount: number;
  acceptedCount: number;
  failCount: number;
  sendCount: number;
  cost: number;
  lastSentAt: string | null;
}

interface SendLog {
  id: string;
  sellerId: string | null;
  sellerName: string | null;
  shopName: string;
  kind: string;
  purpose: string;
  templateCode: string | null;
  recipientCount: number;
  acceptedCount: number;
  failCount: number;
  cost: number | null;
  errorMessage: string | null;
  createdAt: string;
}

interface Totals {
  recipientCount: number;
  acceptedCount: number;
  failCount: number;
  cost: number;
}

interface Pagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

interface PurposeSetting {
  purpose: string;
  label: string;
  description: string;
  variables: string[];
  tplCode: string | null;
  enabled: boolean;
  templateFound: boolean;
  inspStatus: string | null;
  compatible: boolean | null;
  unknownVariables: string[];
}

interface TemplateInfo {
  code: string;
  name: string;
  type: string;
  inspStatus: string;
  content: string;
  buttons: { name: string; linkType: string; linkMo: string | null }[];
  createdAt: string;
}

const PURPOSE_LABELS: Record<string, string> = {
  LIVE_START: "라이브 방송시작 알림",
  ORDER_PLACED: "주문접수 알림(셀러)",
  SHIPPING_START: "배송 시작 안내",
  SIGNUP_WELCOME: "회원가입 환영",
  SHOP_ORDER_FORM: "주문서 발송",
  DEPOSIT_REQUEST: "입금 요청 안내",
  DEPOSIT_CONFIRMED: "입금 확인 안내",
  FREE_SEND: "자유 발송(관리자)",
  PASSWORD_RESET: "임시 비밀번호 문자",
  MANUAL_SETTLEMENT_OTP: "수기정산 인증번호 문자",
};

const INSP_LABELS: Record<string, { label: string; cls: string }> = {
  APR: { label: "승인완료", cls: "bg-green-100 text-green-700" },
  REQ: { label: "검수중", cls: "bg-blue-100 text-blue-700" },
  REG: { label: "등록(검수 미요청)", cls: "bg-gray-100 text-gray-600" },
  REJ: { label: "반려", cls: "bg-red-100 text-red-700" },
};

const ALIMTALK_TABS = [
  { key: "overview", label: "발송 현황", icon: <BarChart3 size={16} /> },
  { key: "logs", label: "발송 내역", icon: <History size={16} /> },
  { key: "templates", label: "템플릿 관리", icon: <Files size={16} /> },
  { key: "send", label: "자유 발송", icon: <Send size={16} /> },
  { key: "charges", label: "충전 결제 내역", icon: <CreditCard size={16} /> },
  { key: "price", label: "단가 설정", icon: <Coins size={16} /> },
] as const;

const TEMPLATE_TABS = [
  { key: "list", label: "등록 목록" },
  { key: "mapping", label: "용도별 연결" },
  { key: "register", label: "신규 신청" },
] as const;

type PeriodPreset = "ALL" | "TODAY" | "7D" | "30D" | "MONTH" | "CUSTOM";

const PERIOD_PRESETS: { key: PeriodPreset; label: string }[] = [
  { key: "ALL", label: "전체" },
  { key: "TODAY", label: "오늘" },
  { key: "7D", label: "최근 7일" },
  { key: "30D", label: "최근 30일" },
  { key: "MONTH", label: "이번 달" },
  { key: "CUSTOM", label: "직접 지정" },
];

// 브라우저 로컬(KST) 기준으로 기간의 시작·끝 시각을 계산해 ISO로 넘긴다
function resolveRange(preset: PeriodPreset, fromDate: string, toDate: string): { from?: string; to?: string } {
  if (preset === "ALL") return {};
  if (preset === "CUSTOM") {
    const r: { from?: string; to?: string } = {};
    if (fromDate) r.from = new Date(`${fromDate}T00:00:00`).toISOString();
    if (toDate) r.to = new Date(`${toDate}T23:59:59.999`).toISOString();
    return r;
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  const start =
    preset === "TODAY" ? new Date(y, m, d)
    : preset === "7D" ? new Date(y, m, d - 6)
    : preset === "30D" ? new Date(y, m, d - 29)
    : new Date(y, m, 1); // MONTH
  return { from: start.toISOString(), to: new Date(y, m, d, 23, 59, 59, 999).toISOString() };
}

export default function AdminAlimtalkClient({ isSuperAdmin = false }: { isSuperAdmin?: boolean }) {
  const tabs = isSuperAdmin ? ALIMTALK_TABS : ALIMTALK_TABS.filter((t) => t.key === "overview" || t.key === "logs" || t.key === "templates");
  const [tab, setTab] = useAdminTab(tabs);
  const [templateTab, setTemplateTab] = useState<(typeof TEMPLATE_TABS)[number]["key"]>("list");
  const tabsRef = useRef<HTMLDivElement>(null);
  const [sellers, setSellers] = useState<SellerUsage[]>([]);
  const [logs, setLogs] = useState<SendLog[]>([]);
  const [purposeBreakdown, setPurposeBreakdown] = useState<PurposeUsage[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, pageSize: 20, total: 0, totalPages: 1 });
  const [totals, setTotals] = useState<Totals>({ recipientCount: 0, acceptedCount: 0, failCount: 0, cost: 0 });
  const [loading, setLoading] = useState(true);

  // 기간 · 셀러 필터
  const [preset, setPreset] = useState<PeriodPreset>("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedSeller, setSelectedSeller] = useState<SellerUsage | null>(null);
  const [sellerQuery, setSellerQuery] = useState("");
  const [logPage, setLogPage] = useState(1);

  // 발송 단가(원/건) — 최고관리자만 수정 가능
  const [priceDraft, setPriceDraft] = useState<string | null>(null);
  const [priceLoading, setPriceLoading] = useState(true);
  const [savedPrice, setSavedPrice] = useState<number | null>(null);
  const [savingPrice, setSavingPrice] = useState(false);
  const [priceMsg, setPriceMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [purposes, setPurposes] = useState<PurposeSetting[]>([]);
  const [templates, setTemplates] = useState<TemplateInfo[]>([]);
  const [tplLoading, setTplLoading] = useState(true);
  const [savingPurpose, setSavingPurpose] = useState<string | null>(null);
  const [testingPurpose, setTestingPurpose] = useState<string | null>(null);
  const [purposeMsg, setPurposeMsg] = useState<Partial<Record<string, { ok: boolean; text: string }>>>({});
  // 편집 중인 선택값 (저장 전)
  const [draft, setDraft] = useState<Record<string, { tplCode: string; enabled: boolean }>>({});

  const [usageVersion, setUsageVersion] = useState(0);
  const [usageError, setUsageError] = useState(false);
  const refreshUsage = () => setUsageVersion((v) => v + 1);

  useEffect(() => {
    const controller = new AbortController();
    async function fetchUsage() {
      setLoading(true);
      setUsageError(false);
      try {
        const { from, to } = resolveRange(preset, fromDate, toDate);
        const qs = new URLSearchParams({ page: String(logPage) });
        if (from) qs.set("from", from);
        if (to) qs.set("to", to);
        if (selectedSeller) qs.set("sellerId", selectedSeller.sellerKey);
        const res = await fetch(`/api/admin/alimtalk?${qs}`, { signal: controller.signal });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (controller.signal.aborted) return;
        setSellers(data.sellers);
        setLogs(data.logs);
        setPurposeBreakdown(data.purposeBreakdown);
        setPagination(data.pagination);
        setTotals(data.totals);
      } catch {
        if (!controller.signal.aborted) setUsageError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    fetchUsage();
    return () => controller.abort();
  }, [preset, fromDate, toDate, selectedSeller, logPage, usageVersion]);

  // 필터를 바꾸면 발송 내역은 항상 첫 페이지부터
  const changePreset = (next: PeriodPreset) => {
    setPreset(next);
    setLogPage(1);
  };
  const selectSeller = (seller: SellerUsage | null) => {
    setSelectedSeller(seller);
    if (seller) {
      setTab("logs");
      requestAnimationFrame(() => {
        tabsRef.current?.querySelector<HTMLButtonElement>('[data-tab-key="logs"]')?.focus({ preventScroll: true });
        tabsRef.current?.scrollIntoView({ block: "start" });
      });
    }
    setLogPage(1);
  };

  const templateRequest = useRef(0);
  const [templateError, setTemplateError] = useState(false);
  const fetchTemplates = async () => {
    const request = ++templateRequest.current;
    setTemplateError(false);
    setTplLoading(true);
    try {
      const res = await fetch("/api/admin/alimtalk/templates");
      const data = await res.json();
      if (!res.ok) throw new Error();
      if (request !== templateRequest.current) return;
      setPurposes(data.purposes ?? []);
      setTemplates(data.templates ?? []);
    } catch {
      if (request === templateRequest.current) setTemplateError(true);
    } finally {
      if (request === templateRequest.current) setTplLoading(false);
    }
  };

  useEffect(() => {
    fetchTemplates();
  }, []);

  const fetchPrice = async () => {
    setPriceLoading(true);
    setPriceMsg(null);
    try {
      const res = await fetch("/api/admin/alimtalk/price");
      const data = await res.json();
      if (!res.ok || typeof data.pricePerMsg !== "number") throw new Error();
      setSavedPrice(data.pricePerMsg);
    } catch {
      setPriceMsg({ ok: false, text: "단가를 불러오지 못했습니다. 새로고침해 주세요." });
    } finally {
      setPriceLoading(false);
    }
  };

  useEffect(() => {
    fetchPrice();
  }, []);

  const handleSavePrice = async () => {
    const price = Number(priceDraft);
    if (!Number.isInteger(price) || price < 1 || price > 1000) {
      setPriceMsg({ ok: false, text: "1원 이상 1,000원 이하의 정수를 입력해주세요." });
      return;
    }
    setSavingPrice(true);
    setPriceMsg(null);
    try {
      const res = await fetch("/api/admin/alimtalk/price", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pricePerMsg: price }),
      });
      const data = await res.json();
      if (res.ok) {
        setSavedPrice(data.pricePerMsg);
        setPriceDraft(null);
        setPriceMsg({ ok: true, text: "저장되었습니다. 이후 충전부터 새 단가로 환산됩니다." });
      } else {
        setPriceMsg({ ok: false, text: data.error || "저장 실패" });
      }
    } catch {
      setPriceMsg({ ok: false, text: "단가를 저장하지 못했습니다." });
    } finally {
      setSavingPrice(false);
    }
  };

  // 셀러 검색은 이미 받아온 집계 위에서 필터링 (기간 내 발송이 있는 셀러만 집계에 포함됨)
  const visibleSellers = useMemo(() => {
    const q = sellerQuery.trim().toLowerCase();
    if (!q) return sellers;
    return sellers.filter(
      (s) => s.shopName.toLowerCase().includes(q) || (s.sellerName ?? "").toLowerCase().includes(q),
    );
  }, [sellers, sellerQuery]);

  const handleSave = async (setting: PurposeSetting) => {
    const { purpose } = setting;
    const d = draft[purpose] ?? setting;
    if (!d?.tplCode) {
      setPurposeMsg((m) => ({ ...m, [purpose]: { ok: false, text: "템플릿을 선택해주세요." } }));
      return;
    }
    setSavingPurpose(purpose);
    setPurposeMsg((m) => ({ ...m, [purpose]: undefined }));
    try {
      const res = await fetch("/api/admin/alimtalk/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose, tplCode: d.tplCode, enabled: d.enabled }),
      });
      const data = await res.json();
      if (res.ok) {
        setPurposeMsg((m) => ({ ...m, [purpose]: { ok: true, text: data.warning ? `저장됨 — ${data.warning}` : "저장되었습니다." } }));
        setDraft((prev) => {
          const next = { ...prev };
          delete next[purpose];
          return next;
        });
        await fetchTemplates();
      } else {
        setPurposeMsg((m) => ({ ...m, [purpose]: { ok: false, text: data.error || "저장 실패" } }));
      }
    } catch {
      setPurposeMsg((m) => ({ ...m, [purpose]: { ok: false, text: "연결 설정을 저장하지 못했습니다." } }));
    } finally {
      setSavingPurpose(null);
    }
  };

  const handleTest = async (purpose: string) => {
    setTestingPurpose(purpose);
    setPurposeMsg((m) => ({ ...m, [purpose]: { ok: true, text: "테스트 발송 중... (전달 확인까지 최대 20초)" } }));
    try {
      const res = await fetch("/api/admin/alimtalk/templates/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose }),
      });
      const data = await res.json();
      setPurposeMsg((m) => ({ ...m, [purpose]: { ok: Boolean(data.success), text: data.message || data.error || "결과 없음" } }));
      refreshUsage();
    } catch {
      setPurposeMsg((m) => ({ ...m, [purpose]: { ok: false, text: "테스트 발송 요청 실패" } }));
    } finally {
      setTestingPurpose(null);
    }
  };

  const refreshing = loading || tplLoading || priceLoading;

  return (
    <div className="animate-fade-in min-w-0 [overflow-wrap:anywhere]">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-gray-900">알림톡 관리</h1>
        {tab !== "charges" && (
          <button
            onClick={() => { refreshUsage(); fetchTemplates(); fetchPrice(); }}
            disabled={refreshing || savingPrice || !!savingPurpose}
            className="hover:bg-gray-50 flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm disabled:opacity-50"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
            새로고침
          </button>
        )}
      </div>
      <div ref={tabsRef} className="mb-5 scroll-mt-20">
        <Tabs
          ariaLabel="알림톡 관리"
          mobileGrid
          items={tabs}
          value={tab}
          onChange={setTab}
          className="max-md:[&_[role=tablist]]:grid-cols-3 md:[&_button]:px-3"
        />
      </div>

      {isSuperAdmin && (
        <div hidden={tab !== "charges"}>
          <h2 className="mb-1 font-bold text-gray-900">알림톡 충전 결제 내역</h2>
          <p className="mb-4 text-xs text-gray-500">셀러의 카드 충전 기록입니다. 결제가 완료되면 종 알림으로도 알려 드립니다.</p>
          <AlimtalkChargeHistory active={tab === "charges"} />
        </div>
      )}

      {tab === "templates" && (
        <Tabs
          ariaLabel="템플릿 관리"
          items={isSuperAdmin ? TEMPLATE_TABS : TEMPLATE_TABS.filter((t) => t.key !== "register")}
          value={templateTab}
          onChange={setTemplateTab}
          className="mb-4 [&_button]:justify-center max-md:[&_button]:flex-1 max-md:[&_button]:px-1 max-md:[&_button]:text-xs"
        />
      )}
      {(tab === "templates" || tab === "send") && templateError && (
        <p role="alert" className="mb-4 text-sm text-red-600">템플릿을 불러오지 못했습니다. 새로고침해 주세요.</p>
      )}

      {/* ── 발송 단가 설정 (최고관리자 전용) ── */}
      {isSuperAdmin && tab === "price" && (
        <div className="bg-white rounded-lg shadow-sm overflow-hidden mb-6">
          <div className="px-5 py-4 border-b border-gray-100">
            <h2 className="font-semibold text-gray-800">발송 단가 설정</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              셀러가 크레딧을 충전할 때 <b>충전 금액 ÷ 단가 = 충전 건수</b>로 환산됩니다.
              이미 결제된 충전 건에는 소급 적용되지 않습니다.
            </p>
          </div>
          <div className="p-5 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-700">알림톡 1건당</span>
              <input
                type="number"
                aria-label="알림톡 1건당 단가"
                min={1}
                max={1000}
                disabled={priceLoading || savingPrice}
                value={priceDraft ?? savedPrice ?? ""}
                onChange={(e) => { setPriceDraft(e.target.value); setPriceMsg(null); }}
                className="border border-gray-300 rounded-lg px-3 py-2 text-sm w-24 text-right focus:outline-none focus:ring-2 focus:ring-brand-400"
              />
              <span className="text-sm text-gray-700">원</span>
            </div>
            <button
              onClick={handleSavePrice}
              disabled={priceLoading || savingPrice || priceDraft === null || priceDraft === String(savedPrice)}
              className="px-3 py-2 bg-brand-500 text-white rounded-lg text-xs font-semibold hover:bg-brand-600 disabled:opacity-50"
            >
              {savingPrice ? "저장 중..." : "저장"}
            </button>
            {savedPrice !== null && (
              <span className="text-xs text-gray-400">현재 적용 단가: {savedPrice.toLocaleString()}원/건</span>
            )}
            {priceMsg && (
              <span className={`text-xs ${priceMsg.ok ? "text-green-600" : "text-red-500"}`}>{priceMsg.text}</span>
            )}
          </div>
        </div>
      )}

      {/* ── 템플릿 연결 설정 ── */}
      <div hidden={tab !== "templates" || templateTab !== "mapping"} className="bg-white rounded-lg shadow-sm overflow-hidden mb-6">
        <div className="px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-800">템플릿 연결 설정</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            발송 용도별로 사용할 알리고 템플릿을 연결합니다. 본문은 발송 시점에 알리고 등록 원문을 그대로 사용하므로,
            템플릿을 수정하면 재승인 후 자동 반영됩니다. 저장 후 반드시 <b>테스트 발송</b>으로 실제 전달까지 확인하세요.
          </p>
        </div>
        {tplLoading ? (
          <div className="p-10 flex justify-center"><Icon name="Reorder" className="w-5 h-5 animate-spin text-gray-400" /></div>
        ) : (
          <div className="divide-y divide-gray-100">
            {purposes.map((p) => {
              const d = draft[p.purpose] ?? { tplCode: p.tplCode ?? "", enabled: p.enabled };
              const insp = p.inspStatus ? INSP_LABELS[p.inspStatus] : null;
              const msg = purposeMsg[p.purpose];
              return (
                <div key={p.purpose} className="p-4 md:p-5">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1 basis-56">
                      <p className="font-medium text-gray-900 text-sm">{p.label}</p>
                      <p className="text-xs text-gray-500 mt-0.5">{p.description}</p>
                    </div>
                    <AlimtalkTemplatePreviewButton purposes={[p.purpose]} />
                    <select
                      aria-label={`${p.label} 템플릿`}
                      disabled={savingPurpose === p.purpose}
                      value={d.tplCode}
                      onChange={(e) => setDraft((prev) => ({ ...prev, [p.purpose]: { ...d, tplCode: e.target.value } }))}
                      className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 min-w-0 w-full md:w-64"
                    >
                      <option value="">템플릿 선택</option>
                      {templates.map((t) => (
                        <option key={t.code} value={t.code}>
                          {t.name} ({t.code}{t.inspStatus !== "APR" ? ` · ${INSP_LABELS[t.inspStatus]?.label ?? t.inspStatus}` : ""})
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1.5 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={savingPurpose === p.purpose}
                        checked={d.enabled}
                        onChange={(e) => setDraft((prev) => ({ ...prev, [p.purpose]: { ...d, enabled: e.target.checked } }))}
                        className="accent-brand-500"
                      />
                      활성
                    </label>
                    <button
                      onClick={() => handleSave(p)}
                      disabled={savingPurpose !== null || templateError}
                      className="px-3 py-2 bg-brand-500 text-white rounded-lg text-xs font-semibold hover:bg-brand-600 disabled:opacity-50"
                    >
                      {savingPurpose === p.purpose ? "저장 중..." : "저장"}
                    </button>
                    <button
                      onClick={() => handleTest(p.purpose)}
                      disabled={templateError || testingPurpose !== null || !p.tplCode || d.tplCode !== p.tplCode || d.enabled !== p.enabled}
                      className="flex items-center gap-1 px-3 py-2 border border-gray-300 rounded-lg text-xs font-medium hover:bg-gray-50 disabled:opacity-50"
                      title="관리자(발신) 번호로 예시 값을 넣어 실제 발송하고 전달 결과까지 확인합니다"
                    >
                      {testingPurpose === p.purpose ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                      테스트 발송
                    </button>
                    {(d.tplCode !== (p.tplCode ?? "") || d.enabled !== p.enabled) && (
                      <span className="text-xs text-amber-700">저장 후 테스트할 수 있습니다.</span>
                    )}
                    {insp && (
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${insp.cls}`}>{insp.label}</span>
                    )}
                    {p.tplCode && !p.templateFound && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">알리고에 없음</span>
                    )}
                    {p.compatible === false && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">
                        변수 불일치: {p.unknownVariables.join(", ")}
                      </span>
                    )}
                  </div>
                  {msg && (
                    <p className={`mt-2 text-xs ${msg.ok ? "text-green-600" : "text-red-500"}`}>{msg.text}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 탭을 이동해도 신청서와 자유 발송의 작성 내용을 유지한다. */}
      {isSuperAdmin && (
        <div hidden={tab !== "templates" || templateTab !== "register"}>
          <AlimtalkTemplateRegister
            purposes={purposes.map((p) => ({ purpose: p.purpose, label: p.label, variables: p.variables }))}
            onRegistered={fetchTemplates}
          />
        </div>
      )}

      {/* ── 알리고 템플릿 목록 ── */}
      <div hidden={tab !== "templates" || templateTab !== "list"} className="bg-white rounded-lg shadow-sm overflow-hidden mb-6">
        <div className="px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-800">알리고 등록 템플릿</h2>
          <p className="text-xs text-gray-500 mt-0.5">새 템플릿은 ‘신규 신청’ 탭에서 등록하세요. 수정·삭제는 알리고 관리자 페이지에서 하며 수정 시 카카오 재검수가 필요합니다.</p>
        </div>
        {tplLoading ? (
          <div className="p-10 flex justify-center"><Icon name="Reorder" className="w-5 h-5 animate-spin text-gray-400" /></div>
        ) : templates.length === 0 ? (
          <div className="p-10 text-center text-gray-400 text-sm">알리고에서 템플릿을 불러오지 못했습니다.</div>
        ) : (
          <>
          {/* 모바일(md 미만): 카드 리스트 */}
          <div className="md:hidden divide-y divide-gray-100">
            {templates.map((t) => {
              const insp = INSP_LABELS[t.inspStatus] ?? { label: t.inspStatus, cls: "bg-gray-100 text-gray-600" };
              return (
                <div key={t.code} className="px-4 py-3.5">
                  <div className="flex items-start justify-between gap-2 mb-1">
                    <p className="text-[13px] font-bold text-gray-900 min-w-0 break-words">{t.name}</p>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium flex-shrink-0 ${insp.cls}`}>{insp.label}</span>
                  </div>
                  <p className="font-mono text-[11px] text-gray-400 mb-2 break-all">{t.code}</p>
                  <p className="text-[12px] text-gray-600 whitespace-pre-line line-clamp-3 mb-1.5">{t.content}</p>
                  {t.buttons.length > 0 && (
                    <p className="text-[11px] text-gray-400">버튼: {t.buttons.map((b) => b.name).join(", ")}</p>
                  )}
                </div>
              );
            })}
          </div>

          {/* PC(md 이상): 표 */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50">
                <tr className="text-left text-gray-500">
                  <th className="px-5 py-3 font-medium">코드</th>
                  <th className="px-5 py-3 font-medium">템플릿명</th>
                  <th className="px-5 py-3 font-medium">검수 상태</th>
                  <th className="px-5 py-3 font-medium">버튼</th>
                  <th className="px-5 py-3 font-medium">본문</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {templates.map((t) => {
                  const insp = INSP_LABELS[t.inspStatus] ?? { label: t.inspStatus, cls: "bg-gray-100 text-gray-600" };
                  return (
                    <tr key={t.code} className="hover:bg-gray-50 transition-colors align-top">
                      <td className="px-5 py-3 font-mono text-xs text-gray-600 whitespace-nowrap">{t.code}</td>
                      <td className="px-5 py-3 font-medium text-gray-900 whitespace-nowrap">{t.name}</td>
                      <td className="px-5 py-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${insp.cls}`}>{insp.label}</span>
                      </td>
                      <td className="px-5 py-3 text-xs text-gray-600 whitespace-nowrap">
                        {t.buttons.length > 0 ? t.buttons.map((b) => b.name).join(", ") : "-"}
                      </td>
                      <td className="px-5 py-3 text-xs text-gray-600 max-w-[360px]">
                        <p className="whitespace-pre-line line-clamp-3">{t.content}</p>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      {isSuperAdmin && (
        <div hidden={tab !== "send"}>
          <AlimtalkFreeSend
            templates={templates.filter((t) => t.inspStatus === "APR")}
            loading={tplLoading || templateError}
            onSent={refreshUsage}
          />
        </div>
      )}

      {/* ── 발송 현황 필터 ── */}
      <div hidden={tab !== "overview" && tab !== "logs"} className="bg-white rounded-xl border border-gray-100 p-3 md:p-4 mb-4">
        <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-2">
          <span className="sr-only sm:not-sr-only sm:mr-1 sm:text-sm sm:font-semibold">기간</span>
          {PERIOD_PRESETS.map((p) => (
            <button
              key={p.key}
              onClick={() => changePreset(p.key)}
              aria-pressed={preset === p.key}
              className={`px-1 sm:px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                preset === p.key
                  ? "bg-brand-500 border-brand-500 text-white tone-on"
                  : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"
              }`}
            >
              {p.label}
            </button>
          ))}
          {preset === "CUSTOM" && (
            <span className="col-span-3 grid grid-cols-[1fr_auto_1fr] items-center gap-1">
              <input
                type="date"
                aria-label="조회 시작일"
                value={fromDate}
                onChange={(e) => { setFromDate(e.target.value); setLogPage(1); }}
                className="min-w-0 w-full border border-gray-300 rounded-lg px-1 sm:px-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-brand-400"
              />
              <span className="text-gray-400 text-sm">~</span>
              <input
                type="date"
                aria-label="조회 종료일"
                value={toDate}
                onChange={(e) => { setToDate(e.target.value); setLogPage(1); }}
                className="min-w-0 w-full border border-gray-300 rounded-lg px-1 sm:px-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-brand-400"
              />
            </span>
          )}
        </div>
        {tab === "logs" && selectedSeller && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm text-gray-500">선택한 셀러</span>
            <span className="px-2.5 py-1 rounded-full bg-brand-50 text-brand-800 text-xs font-semibold">
              {selectedSeller.shopName}
              {selectedSeller.sellerName ? ` · ${selectedSeller.sellerName}` : ""}
            </span>
            <button
              onClick={() => selectSeller(null)}
              className="text-xs text-gray-500 underline hover:text-gray-700"
            >
              선택 해제
            </button>
          </div>
        )}
      </div>

      {(tab === "overview" || tab === "logs") && (
        loading ? (
          <div className="flex items-center justify-center h-40">
            <Icon name="Reorder" className="w-6 h-6 animate-spin text-gray-400" />
          </div>
        ) : usageError ? (
          <p role="alert" className="text-sm text-red-600">발송 기록을 불러오지 못했습니다. 새로고침해 주세요.</p>
        ) : tab === "overview" ? (
          <>
            {/* 요약 통계 — 선택 기간 전체 (셀러 선택과 무관) */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-4 mb-4">
              <div className="bg-white rounded-xl border border-gray-100 p-3 md:p-5">
                <p className="text-sm text-gray-500">총 발송 대상</p>
                <p className="text-lg md:text-2xl font-bold text-gray-900 mt-1">
                  {totals.recipientCount.toLocaleString()}<span className="text-base font-normal text-gray-400 ml-1">건</span>
                </p>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 p-3 md:p-5">
                <p className="text-sm text-gray-500">접수 성공</p>
                <p className="text-lg md:text-2xl font-bold text-gray-900 mt-1">
                  {totals.acceptedCount.toLocaleString()}<span className="text-base font-normal text-gray-400 ml-1">건</span>
                </p>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 p-3 md:p-5">
                <p className="text-sm text-gray-500">접수 실패</p>
                <p className={`text-lg md:text-2xl font-bold mt-1 ${totals.failCount > 0 ? "text-red-600" : "text-gray-900"}`}>
                  {totals.failCount.toLocaleString()}<span className="text-base font-normal text-gray-400 ml-1">건</span>
                </p>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 p-3 md:p-5">
                <p className="text-sm text-gray-500">발송 비용<span className="max-sm:sr-only"> (알리고 차감)</span></p>
                <p className="text-lg md:text-2xl font-bold text-gray-900 mt-1">
                  {totals.cost.toLocaleString()}<span className="text-base font-normal text-gray-400 ml-1">원</span>
                </p>
              </div>
            </div>

            {/* 셀러별 사용량 */}
            <div className="bg-white rounded-lg shadow-sm overflow-hidden mb-6">
              <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-gray-800">셀러별 발송 현황</h2>
                  <p className="text-xs text-gray-500 mt-0.5">
                    셀러를 선택하면 발송 내역을 볼 수 있습니다. 비밀번호 문자 등은 ‘시스템 발송’에 포함됩니다.
                  </p>
                </div>
                <input
                  type="search"
                  value={sellerQuery}
                  onChange={(e) => setSellerQuery(e.target.value)}
                  placeholder="셀러명 · 샵명 검색"
                  className="border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 min-w-0 w-full sm:w-60"
                />
              </div>
              {visibleSellers.length === 0 ? (
                <div className="p-10 text-center text-gray-400 text-sm">
                  {sellers.length === 0 ? "선택한 기간에 발송 기록이 없습니다." : "검색 결과가 없습니다."}
                </div>
              ) : (
                <>
                {/* 모바일(md 미만): 카드 리스트 */}
                <div className="md:hidden divide-y divide-gray-100">
                  {visibleSellers.map((s2) => {
                    const active = selectedSeller?.sellerKey === s2.sellerKey;
                    return (
                      <button
                        key={s2.sellerKey}
                        type="button"
                        onClick={() => selectSeller(s2)}
                        className={`w-full text-left px-4 py-3.5 transition-colors ${active ? "bg-brand-50" : "hover:bg-gray-50"}`}
                      >
                        <div className="flex items-start justify-between gap-2 mb-1">
                          <div className="min-w-0">
                            <p className="text-[13px] font-bold text-gray-900 truncate">{s2.shopName}</p>
                            <p className="text-[11px] text-gray-400 truncate">{s2.sellerName ?? "-"}</p>
                          </div>
                          <p className="text-[11px] text-gray-400 flex-shrink-0 whitespace-nowrap">
                            {s2.lastSentAt ? new Date(s2.lastSentAt).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" }) : "-"}
                          </p>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5 text-center mb-1.5">
                          <div className="bg-gray-50 rounded-lg py-1.5 px-1">
                            <p className="text-[11px] text-gray-600 mb-0.5">알림톡</p>
                            <p className="text-[12px] font-semibold text-gray-800">{s2.alimtalkCount.toLocaleString()}</p>
                          </div>
                          <div className="bg-gray-50 rounded-lg py-1.5 px-1">
                            <p className="text-[11px] text-gray-600 mb-0.5">문자</p>
                            <p className="text-[12px] font-semibold text-gray-800">{s2.smsCount.toLocaleString()}</p>
                          </div>
                          <div className="bg-green-50 rounded-lg py-1.5 px-1">
                            <p className="text-[11px] text-green-700 mb-0.5">접수</p>
                            <p className="text-[12px] font-semibold text-green-700">{s2.acceptedCount.toLocaleString()}</p>
                          </div>
                          <div className={`rounded-lg py-1.5 px-1 ${s2.failCount > 0 ? "bg-red-50" : "bg-gray-50"}`}>
                            <p className={`text-[11px] mb-0.5 ${s2.failCount > 0 ? "text-red-600" : "text-gray-400"}`}>실패</p>
                            <p className={`text-[12px] font-semibold ${s2.failCount > 0 ? "text-red-600" : "text-gray-400"}`}>{s2.failCount.toLocaleString()}</p>
                          </div>
                        </div>
                        <div className="flex justify-between text-[12px]">
                          <span className="text-gray-400">발송 {s2.sendCount.toLocaleString()}회</span>
                          <span className="font-semibold text-gray-700">{s2.cost.toLocaleString()}원</span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* PC(md 이상): 표 */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr className="text-left text-gray-500">
                        <th className="px-5 py-3 font-medium">셀러명</th>
                        <th className="px-5 py-3 font-medium">샵명</th>
                        <th className="px-5 py-3 font-medium">알림톡</th>
                        <th className="px-5 py-3 font-medium">문자</th>
                        <th className="px-5 py-3 font-medium">발송 횟수</th>
                        <th className="px-5 py-3 font-medium">접수 성공</th>
                        <th className="px-5 py-3 font-medium">실패</th>
                        <th className="px-5 py-3 font-medium">비용</th>
                        <th className="px-5 py-3 font-medium">최근 발송</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {visibleSellers.map((s) => {
                        const active = selectedSeller?.sellerKey === s.sellerKey;
                        return (
                          <tr
                            key={s.sellerKey}
                            onClick={() => selectSeller(s)}
                            className={`cursor-pointer transition-colors ${active ? "bg-brand-50" : "hover:bg-gray-50"}`}
                          >
                            <td className="px-5 py-3 font-medium text-gray-900"><button type="button" className="text-left text-brand-700 hover:underline" aria-label={`${s.shopName} 발송 내역`}>{s.sellerName ?? "-"}</button></td>
                            <td className="px-5 py-3 text-gray-600">{s.shopName}</td>
                            <td className="px-5 py-3 text-gray-700">{s.alimtalkCount.toLocaleString()}건</td>
                            <td className="px-5 py-3 text-gray-700">{s.smsCount.toLocaleString()}건</td>
                            <td className="px-5 py-3 text-gray-500">{s.sendCount.toLocaleString()}회</td>
                            <td className="px-5 py-3">
                              <span className={`font-semibold ${s.acceptedCount > 0 ? "text-green-700" : "text-gray-400"}`}>
                                {s.acceptedCount.toLocaleString()}건
                              </span>
                            </td>
                            <td className={`px-5 py-3 ${s.failCount > 0 ? "text-red-600 font-semibold" : "text-gray-400"}`}>
                              {s.failCount.toLocaleString()}건
                            </td>
                            <td className="px-5 py-3 text-gray-600">{s.cost.toLocaleString()}원</td>
                            <td className="px-5 py-3 text-gray-400 text-xs">
                              {s.lastSentAt
                                ? new Date(s.lastSentAt).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" })
                                : "-"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            {/* 선택한 셀러의 발송 사유별 내역 */}
            {selectedSeller && purposeBreakdown.length > 0 && (
              <div className="bg-white rounded-lg shadow-sm overflow-hidden mb-6">
                <div className="px-5 py-4 border-b border-gray-100">
                  <h2 className="font-semibold text-gray-800">
                    {selectedSeller.shopName} — 발송 사유별 집계
                  </h2>
                  <p className="text-xs text-gray-500 mt-0.5">선택한 기간 내 이 셀러의 발송을 사유별로 나눈 값입니다</p>
                </div>
                {/* 모바일(md 미만): 카드 리스트 */}
                <div className="md:hidden divide-y divide-gray-100">
                  {purposeBreakdown.map((p2) => (
                    <div key={p2.purpose} className="px-4 py-3.5">
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <p className="text-[13px] font-bold text-gray-800 min-w-0 break-words">{PURPOSE_LABELS[p2.purpose] ?? p2.purpose}</p>
                        <p className="text-[11px] text-gray-400 flex-shrink-0 whitespace-nowrap">
                          {p2.lastSentAt ? new Date(p2.lastSentAt).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" }) : "-"}
                        </p>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 text-center mb-1.5">
                        <div className="bg-gray-50 rounded-lg py-1.5 px-1">
                          <p className="text-[11px] text-gray-600 mb-0.5">알림톡</p>
                          <p className="text-[12px] font-semibold text-gray-800">{p2.alimtalkCount.toLocaleString()}</p>
                        </div>
                        <div className="bg-gray-50 rounded-lg py-1.5 px-1">
                          <p className="text-[11px] text-gray-600 mb-0.5">문자</p>
                          <p className="text-[12px] font-semibold text-gray-800">{p2.smsCount.toLocaleString()}</p>
                        </div>
                        <div className="bg-green-50 rounded-lg py-1.5 px-1">
                          <p className="text-[11px] text-green-700 mb-0.5">접수</p>
                          <p className="text-[12px] font-semibold text-green-700">{p2.acceptedCount.toLocaleString()}</p>
                        </div>
                        <div className={`rounded-lg py-1.5 px-1 ${p2.failCount > 0 ? "bg-red-50" : "bg-gray-50"}`}>
                          <p className={`text-[11px] mb-0.5 ${p2.failCount > 0 ? "text-red-600" : "text-gray-400"}`}>실패</p>
                          <p className={`text-[12px] font-semibold ${p2.failCount > 0 ? "text-red-600" : "text-gray-400"}`}>{p2.failCount.toLocaleString()}</p>
                        </div>
                      </div>
                      <div className="flex justify-between text-[12px]">
                        <span className="text-gray-400">발송 {p2.sendCount.toLocaleString()}회</span>
                        <span className="font-semibold text-gray-700">{p2.cost.toLocaleString()}원</span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* PC(md 이상): 표 */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr className="text-left text-gray-500">
                        <th className="px-5 py-3 font-medium">발송 사유</th>
                        <th className="px-5 py-3 font-medium">알림톡</th>
                        <th className="px-5 py-3 font-medium">문자</th>
                        <th className="px-5 py-3 font-medium">발송 횟수</th>
                        <th className="px-5 py-3 font-medium">접수 성공</th>
                        <th className="px-5 py-3 font-medium">실패</th>
                        <th className="px-5 py-3 font-medium">비용</th>
                        <th className="px-5 py-3 font-medium">최근 발송</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {purposeBreakdown.map((p) => (
                        <tr key={p.purpose} className="hover:bg-gray-50 transition-colors">
                          <td className="px-5 py-3 text-gray-800">{PURPOSE_LABELS[p.purpose] ?? p.purpose}</td>
                          <td className="px-5 py-3 text-gray-700">{p.alimtalkCount.toLocaleString()}건</td>
                          <td className="px-5 py-3 text-gray-700">{p.smsCount.toLocaleString()}건</td>
                          <td className="px-5 py-3 text-gray-500">{p.sendCount.toLocaleString()}회</td>
                          <td className="px-5 py-3">
                            <span className={`font-semibold ${p.acceptedCount > 0 ? "text-green-700" : "text-gray-400"}`}>
                              {p.acceptedCount.toLocaleString()}건
                            </span>
                          </td>
                          <td className={`px-5 py-3 ${p.failCount > 0 ? "text-red-600 font-semibold" : "text-gray-400"}`}>
                            {p.failCount.toLocaleString()}건
                          </td>
                          <td className="px-5 py-3 text-gray-600">{p.cost.toLocaleString()}원</td>
                          <td className="px-5 py-3 text-gray-400 text-xs">
                            {p.lastSentAt
                              ? new Date(p.lastSentAt).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" })
                              : "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 발송 내역 */}
            <div className="bg-white rounded-lg shadow-sm overflow-hidden mb-6">
              <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold text-gray-800">
                  발송 내역
                  {selectedSeller && <span className="text-gray-500 font-normal"> — {selectedSeller.shopName}</span>}
                </h2>
                <span className="text-xs text-gray-500">총 {pagination.total.toLocaleString()}건</span>
              </div>
              {logs.length === 0 ? (
                <div className="p-10 text-center text-gray-400 text-sm">발송 내역이 없습니다.</div>
              ) : (
                <>
                {/* 모바일(md 미만): 카드 리스트 */}
                <div className="md:hidden divide-y divide-gray-100">
                  {logs.map((l) => (
                    <div key={l.id} className="px-4 py-3.5">
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <p className="text-[13px] font-bold text-gray-800 min-w-0 break-words">
                          {PURPOSE_LABELS[l.purpose] ?? l.purpose}
                        </p>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium flex-shrink-0 ${
                          l.kind === "ALIMTALK" ? "bg-brand-100 text-brand-700" : "bg-blue-100 text-blue-700"
                        }`}>
                          {l.kind === "ALIMTALK" ? "알림톡" : "문자"}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-400 mb-2 truncate">
                        {l.shopName} · {new Date(l.createdAt).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" })}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                        <span className="text-gray-500">대상 {l.recipientCount.toLocaleString()}명</span>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              l.acceptedCount > 0 ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"
                            }`}
                            title={l.errorMessage ?? undefined}
                          >
                            {l.acceptedCount > 0 ? `${l.acceptedCount}건 접수` : "실패"}
                          </span>
                          <span className="font-semibold text-gray-700">{l.cost != null ? `${l.cost.toLocaleString()}원` : "-"}</span>
                        </div>
                      </div>
                      {l.errorMessage && <p className="mt-2 text-xs text-red-600">{l.errorMessage}</p>}
                    </div>
                  ))}
                </div>

                {/* PC(md 이상): 표 */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr className="text-left text-gray-500">
                        <th className="px-5 py-3 font-medium">일시</th>
                        <th className="px-5 py-3 font-medium">셀러/샵</th>
                        <th className="px-5 py-3 font-medium">발송 사유</th>
                        <th className="px-5 py-3 font-medium">유형</th>
                        <th className="px-5 py-3 font-medium">대상</th>
                        <th className="px-5 py-3 font-medium">접수</th>
                        <th className="px-5 py-3 font-medium">비용</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {logs.map((l) => (
                        <tr key={l.id} className="hover:bg-gray-50 transition-colors">
                          <td className="px-5 py-3 text-gray-400 text-xs whitespace-nowrap">
                            {new Date(l.createdAt).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" })}
                          </td>
                          <td className="px-5 py-3 text-gray-700">{l.shopName}</td>
                          <td className="px-5 py-3 text-gray-800">{PURPOSE_LABELS[l.purpose] ?? l.purpose}</td>
                          <td className="px-5 py-3">
                            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                              l.kind === "ALIMTALK" ? "bg-brand-100 text-brand-700" : "bg-blue-100 text-blue-700"
                            }`}>
                              {l.kind === "ALIMTALK" ? "알림톡" : "문자"}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-gray-700">{l.recipientCount.toLocaleString()}명</td>
                          <td className="px-5 py-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                                l.acceptedCount > 0 ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"
                              }`}
                              title={l.errorMessage ?? undefined}
                            >
                              {l.acceptedCount > 0 ? `${l.acceptedCount}건 접수` : "실패"}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-gray-600">{l.cost != null ? `${l.cost.toLocaleString()}원` : "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
              )}
              {pagination.totalPages > 1 && (
                <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between">
                  <button
                    onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                    disabled={pagination.page <= 1}
                    className="px-3 py-1.5 text-xs border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40 disabled:hover:bg-white"
                  >
                    이전
                  </button>
                  <span className="text-xs text-gray-500">
                    {pagination.page} / {pagination.totalPages} 페이지
                  </span>
                  <button
                    onClick={() => setLogPage((p) => Math.min(pagination.totalPages, p + 1))}
                    disabled={pagination.page >= pagination.totalPages}
                    className="px-3 py-1.5 text-xs border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-40 disabled:hover:bg-white"
                  >
                    다음
                  </button>
                </div>
              )}
            </div>
          </>
        )
      )}
    </div>
  );
}
