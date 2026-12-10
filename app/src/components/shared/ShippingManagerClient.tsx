"use client";

/**
 * 송장관리 (2026-12-02) — 셀러·브랜드사·파트너·최고관리자 공용 화면.
 *  ① 송장 출력: 출고할 주문 → 계약 택배사·양식 고르기 → 택배사/3PL 엑셀 내려받기
 *  ② 송장번호 올리기: 택배사·3PL 이 돌려준 엑셀 → 미리보기 → 주문에 송장 반영(배송중·알림 규칙은 기존과 같음)
 *  ③ 계약 택배사: 계정마다 직접 고르는 택배사·고객코드·보내는 사람
 *  ④ 양식 관리: 택배사 기본 양식 보기, 택배사·3PL 양식 엑셀 올려 저장
 * 송장 스티커 바로 출력은 택배사 연동 승인 뒤에 붙인다(지금은 안내만).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Truck,
  Download,
  Upload,
  FileSpreadsheet,
  Settings2,
  Plus,
  Trash2,
  Pencil,
  RefreshCw,
  Printer,
  Search,
  CheckCircle2,
  AlertTriangle,
  X,
  Star,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { COURIERS, COURIER_OTHER, courierLabel } from "@/lib/courier";
import { fmtPhone } from "@/lib/format";
import { FREIGHT_TYPES, SHIP_FIELDS, SHIP_SOURCE_LABEL, type ShipColumn, type ShipFieldKey } from "@/lib/shipping/fields";

type Kind = "ADMIN" | "SELLER" | "BRAND" | "MIDDLE";

interface Row {
  ref: string;
  source: "ORDER" | "SHOP" | "MALL" | "PACKAGE";
  orderNo: string;
  orderedAt: string | null;
  receiverName: string;
  receiverPhone: string;
  receiverZip: string;
  receiverAddress: string;
  memo: string;
  items: { name: string; option: string | null; qty: number }[];
  amount: number;
  sellerName: string;
  courier: string | null;
  tracking: string | null;
  statusLabel: string;
  shipper: string;
  shipperName: string;
  mixed: boolean;
  canApply: boolean;
  blockReason: string | null;
  exportedAt: string | null;
}

interface Contract {
  id: string;
  courierCode: string;
  courierName: string | null;
  nickname: string | null;
  customerCode: string | null;
  senderName: string | null;
  senderPhone: string | null;
  senderZip: string | null;
  senderAddress: string | null;
  freightType: string;
  boxQty: number;
  templateKey: string | null;
  isDefault: boolean;
  memo: string | null;
}

interface Tpl {
  key: string;
  id?: string;
  kind: "COURIER" | "THREE_PL";
  courierCode: string | null;
  name: string;
  program?: string | null;
  columns: ShipColumn[];
  sourceFileName?: string | null;
}

type Tab = "export" | "upload" | "contracts" | "templates";

const contractName = (c: Contract) =>
  `${c.courierCode === COURIER_OTHER ? c.courierName || "기타" : courierLabel(c.courierCode)}${c.nickname ? ` · ${c.nickname}` : ""}`;

const kstYmd = (offsetDays = 0) => {
  const d = new Date(Date.now() + 9 * 3600 * 1000 + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
};

const fmtDt = (iso: string | null) => {
  if (!iso) return "-";
  const d = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  return `${d.toISOString().slice(2, 10).replace(/-/g, ".")} ${d.toISOString().slice(11, 16)}`;
};

const itemText = (r: Row) =>
  r.items.map((it) => `${it.name}${it.option ? ` (${it.option})` : ""}${it.qty > 1 ? ` x${it.qty}` : ""}`).join(", ");

async function jsonOrThrow(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || "요청을 처리하지 못했어요.");
  return data;
}

const INPUT = "h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm focus:border-brand-400 focus:outline-none";

const SOURCE_TONE: Record<string, string> = {
  ORDER: "bg-blue-50 text-blue-700 border-blue-100",
  SHOP: "bg-amber-50 text-amber-700 border-amber-100",
  MALL: "bg-violet-50 text-violet-700 border-violet-100",
  PACKAGE: "bg-emerald-50 text-emerald-700 border-emerald-100",
};

export default function ShippingManagerClient({ kind }: { kind: Kind }) {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("export");
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [builtin, setBuiltin] = useState<Tpl[]>([]);
  const [mine, setMine] = useState<Tpl[]>([]);
  const [setupError, setSetupError] = useState<string | null>(null);

  const loadSetup = useCallback(async () => {
    try {
      const [c, t] = await Promise.all([
        fetch("/api/shipping/contracts", { cache: "no-store" }).then(jsonOrThrow),
        fetch("/api/shipping/templates", { cache: "no-store" }).then(jsonOrThrow),
      ]);
      setContracts(c.contracts ?? []);
      setBuiltin(t.builtin ?? []);
      setMine(t.mine ?? []);
      setSetupError(null);
    } catch (e) {
      setSetupError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    loadSetup();
  }, [loadSetup]);

  const tabs: { key: Tab; label: string; icon: typeof Truck }[] = [
    { key: "export", label: "송장 출력", icon: Download },
    { key: "upload", label: "송장번호 올리기", icon: Upload },
    { key: "contracts", label: "계약 택배사", icon: Truck },
    { key: "templates", label: "양식 관리", icon: FileSpreadsheet },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-gray-100 p-1 sm:flex">
        {tabs.map((t) => {
          const Icon = t.icon;
          const on = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition sm:px-4 sm:text-sm ${
                on ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"
              }`}
            >
              <Icon size={15} />
              {t.label}
            </button>
          );
        })}
      </div>

      {setupError && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>{setupError}</span>
        </div>
      )}

      {tab === "export" && <ExportTab kind={kind} contracts={contracts} builtin={builtin} mine={mine} goContracts={() => setTab("contracts")} toast={toast} />}
      {tab === "upload" && <UploadTab contracts={contracts} toast={toast} goContracts={() => setTab("contracts")} />}
      {tab === "contracts" && <ContractsTab contracts={contracts} builtin={builtin} mine={mine} reload={loadSetup} toast={toast} />}
      {tab === "templates" && <TemplatesTab builtin={builtin} mine={mine} reload={loadSetup} toast={toast} />}
    </div>
  );
}

type ToastApi = ReturnType<typeof useToast>;

// ───────────────────────── ① 송장 출력 ─────────────────────────

function ExportTab({
  kind,
  contracts,
  builtin,
  mine,
  goContracts,
  toast,
}: {
  kind: Kind;
  contracts: Contract[];
  builtin: Tpl[];
  mine: Tpl[];
  goContracts: () => void;
  toast: ToastApi;
}) {
  const [from, setFrom] = useState(kstYmd(-30));
  const [to, setTo] = useState(kstYmd(0));
  const [status, setStatus] = useState<"todo" | "done" | "blocked" | "all">("todo");
  const [source, setSource] = useState("");
  const [shipper, setShipper] = useState("");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [counts, setCounts] = useState<{ todo: number; done: number; blocked: number; all: number }>({ todo: 0, done: 0, blocked: 0, all: 0 });
  const [hqLabel, setHqLabel] = useState("본사");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [contractId, setContractId] = useState("");
  const [templateKey, setTemplateKey] = useState("");
  const [downloading, setDownloading] = useState(false);

  const [page, setPage] = useState(1);
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams({ from, to, status });
      if (source) sp.set("source", source);
      if (shipper) sp.set("shipper", shipper);
      const data = await fetch(`/api/shipping/orders?${sp}`, { cache: "no-store", signal: controller.signal }).then(jsonOrThrow);
      if (controller.signal.aborted) return;
      setPage(1);
      setRows(data.rows ?? []);
      setCounts(data.counts ?? { todo: 0, done: 0, blocked: 0, all: 0 });
      if (data.hqLabel) setHqLabel(data.hqLabel);
      setSelected(new Set());
    } catch (e) {
      if (controller.signal.aborted) return;
      setError((e as Error).message);
      setRows([]);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [from, to, status, source, shipper]);

  useEffect(() => {
    load();
    return () => request.current?.abort();
  }, [load]);

  // 계약 택배사 기본값
  useEffect(() => {
    if (!contractId && contracts.length) {
      const def = contracts.find((c) => c.isDefault) ?? contracts[0];
      setContractId(def.id);
    }
    if (contractId && !contracts.some((c) => c.id === contractId)) setContractId(contracts[0]?.id ?? "");
  }, [contracts, contractId]);

  const contract = contracts.find((c) => c.id === contractId) ?? null;

  // 고를 수 있는 양식: 계약 택배사의 기본 양식 + 그 택배사 내 양식 + 3PL 양식 (계약이 없으면 전체 기본 양식)
  const templateOptions = useMemo(() => {
    const list: Tpl[] = [];
    if (contract) {
      const b = builtin.find((t) => t.courierCode === contract.courierCode) ?? builtin.find((t) => t.key === "builtin:OTHER");
      if (b) list.push(b);
      for (const t of mine) if (t.kind === "COURIER" && t.courierCode === contract.courierCode) list.push(t);
    } else {
      list.push(...builtin);
      list.push(...mine.filter((t) => t.kind === "COURIER"));
    }
    list.push(...mine.filter((t) => t.kind === "THREE_PL"));
    return list;
  }, [contract, builtin, mine]);

  useEffect(() => {
    const preferred = contract?.templateKey && templateOptions.some((t) => t.key === contract.templateKey) ? contract.templateKey : templateOptions[0]?.key ?? "";
    if (!templateKey || !templateOptions.some((t) => t.key === templateKey)) setTemplateKey(preferred);
  }, [templateOptions, contract, templateKey]);

  // 계약 택배사를 바꾸면 그 계약의 양식으로
  const onContract = (id: string) => {
    setContractId(id);
    const c = contracts.find((x) => x.id === id);
    if (c?.templateKey) setTemplateKey(c.templateKey);
    else setTemplateKey("");
  };

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return rows;
    const d = t.replace(/\D/g, "");
    return rows.filter((r) => {
      const hay = `${r.orderNo} ${r.receiverName} ${r.receiverAddress} ${r.sellerName} ${itemText(r)} ${r.tracking ?? ""}`.toLowerCase();
      return hay.includes(t) || (d.length >= 4 && r.receiverPhone.replace(/\D/g, "").includes(d));
    });
  }, [rows, q]);

  const pageCount = Math.ceil(filtered.length / 100);
  const visibleRows = filtered.slice((page - 1) * 100, page * 100);
  const selectable = filtered.filter((r) => r.canApply || r.tracking);
  const allOn = selectable.length > 0 && selectable.every((r) => selected.has(r.ref));
  const toggleAll = () => {
    const next = new Set(selected);
    if (allOn) selectable.forEach((r) => next.delete(r.ref));
    else selectable.forEach((r) => next.add(r.ref));
    setSelected(next);
  };
  const toggle = (ref: string) => {
    const next = new Set(selected);
    if (next.has(ref)) next.delete(ref);
    else next.add(ref);
    setSelected(next);
  };
  const selectNotExported = () => setSelected(new Set(selectable.filter((r) => !r.exportedAt).map((r) => r.ref)));

  const download = async () => {
    const refs = filtered.filter((r) => selected.has(r.ref)).map((r) => r.ref);
    if (!refs.length) {
      toast.error("엑셀로 받을 주문을 골라 주세요.");
      return;
    }
    if (!templateKey) {
      toast.error("양식을 골라 주세요.");
      return;
    }
    setDownloading(true);
    try {
      const res = await fetch("/api/shipping/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refs, templateKey, contractId: contract?.id ?? null }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d?.error || "엑셀을 만들지 못했어요.");
      }
      const blob = await res.blob();
      const cd = res.headers.get("Content-Disposition") || "";
      const m = cd.match(/filename\*=UTF-8''([^;]+)/);
      const name = m ? decodeURIComponent(m[1]) : `송장_${kstYmd(0)}.xlsx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast.success(`${res.headers.get("X-Ship-Count") || refs.length}건을 엑셀로 받았어요.`);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDownloading(false);
    }
  };

  const selCount = filtered.filter((r) => selected.has(r.ref)).length;
  const statusTabs: { key: typeof status; label: string; n: number }[] = [
    { key: "todo", label: "송장 미입력", n: counts.todo },
    { key: "done", label: "송장 입력됨", n: counts.done },
    { key: "blocked", label: "처리 불가", n: counts.blocked },
    { key: "all", label: "전체", n: counts.all },
  ];

  return (
    <div className="space-y-3">
      {/* 출력 설정 */}
      <div className="rounded-2xl border border-gray-200 bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <label className="flex-1">
            <span className="mb-1 block text-xs font-semibold text-gray-600">계약 택배사</span>
            {contracts.length ? (
              <select value={contractId} onChange={(e) => onContract(e.target.value)} className="h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm">
                {contracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {contractName(c)}
                    {c.isDefault ? " (기본)" : ""}
                  </option>
                ))}
              </select>
            ) : (
              <button type="button" onClick={goContracts} className="flex h-10 w-full items-center gap-2 rounded-xl border border-dashed border-brand-300 bg-brand-50 px-3 text-left text-sm text-brand-700">
                <Plus size={15} /> 계약 택배사를 먼저 등록해 주세요 (보내는 분·고객코드 자동 입력)
              </button>
            )}
          </label>
          <label className="flex-1">
            <span className="mb-1 block text-xs font-semibold text-gray-600">엑셀 양식</span>
            <select value={templateKey} onChange={(e) => setTemplateKey(e.target.value)} className="h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm">
              {templateOptions.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.kind === "THREE_PL" ? `[3PL] ${t.name}` : t.key.startsWith("db:") ? `[올린 양식] ${t.name}` : t.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-2">
            <Button onClick={download} loading={downloading} disabled={!selCount} icon={<Download size={16} />}>
              엑셀 내려받기{selCount ? ` (${selCount}건)` : ""}
            </Button>
            <Button
              variant="secondary"
              disabled
              title="택배사 연동 승인 후 제공돼요"
              icon={<Printer size={16} />}
              className="hidden sm:inline-flex"
            >
              스티커 바로 출력
            </Button>
          </div>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-gray-500">
          내려받은 엑셀을 택배사 프로그램(또는 3PL)에 올려 송장 스티커를 출력하세요. 엑셀의 <b>관리번호</b> 칸이 택배사 결과 파일에 그대로 남아 있으면,
          [송장번호 올리기]에서 송장이 주문에 자동으로 붙어요. 송장 스티커 바로 출력은 택배사 연동 승인 뒤에 열려요.
        </p>
      </div>

      {/* 필터 */}
      <div className="rounded-2xl border border-gray-200 bg-white p-3 sm:p-4">
        <div className="flex flex-wrap gap-1.5">
          {statusTabs.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setStatus(s.key)}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${
                status === s.key ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
              }`}
            >
              {s.label} <span className="opacity-70">{s.n}</span>
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 rounded-lg border border-gray-200 px-2 text-xs" />
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 rounded-lg border border-gray-200 px-2 text-xs" />
          <select value={source} onChange={(e) => setSource(e.target.value)} className="h-9 rounded-lg border border-gray-200 bg-white px-2 text-xs">
            <option value="">주문 종류 전체</option>
            {(kind === "ADMIN" || kind === "SELLER") && <option value="SHOP">셀러샵 주문서</option>}
            <option value="ORDER">상품 주문</option>
            {(kind === "ADMIN" || kind === "BRAND") && <option value="MALL">폐쇄몰 주문</option>}
            <option value="PACKAGE">패키지 발주서</option>
          </select>
          {kind === "ADMIN" && (
            <select value={shipper} onChange={(e) => setShipper(e.target.value)} className="h-9 rounded-lg border border-gray-200 bg-white px-2 text-xs">
              <option value="">출고처 전체</option>
              <option value="ADMIN">{hqLabel} 출고</option>
              <option value="SELLER">셀러 출고</option>
              <option value="BRAND">브랜드사 출고</option>
              <option value="MIDDLE">파트너 출고</option>
              <option value="MIXED">여러 출고처</option>
            </select>
          )}
          <div className="col-span-2 flex flex-1 items-center gap-2 sm:min-w-[14rem]">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={q}
                onChange={(e) => { setQ(e.target.value); setPage(1); }}
                placeholder="주문번호·받는 분·연락처·상품 검색"
                className="h-9 w-full rounded-lg border border-gray-200 pl-8 pr-2 text-xs"
              />
            </div>
            <Button variant="secondary" size="sm" onClick={load} icon={<RefreshCw size={14} />}>
              새로고침
            </Button>
          </div>
        </div>
      </div>

      {/* 목록 */}
      <div className="rounded-2xl border border-gray-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-3 py-2.5 sm:px-4">
          <label className="flex items-center gap-2 text-xs font-semibold text-gray-700">
            <input type="checkbox" checked={allOn} onChange={toggleAll} className="h-4 w-4" />
            전체 선택 ({selCount}/{selectable.length})
          </label>
          <button type="button" onClick={selectNotExported} className="text-xs font-semibold text-brand-700 hover:underline">
            아직 엑셀로 안 받은 주문만 선택
          </button>
        </div>

        {loading ? (
          <div className="py-16 text-center text-sm text-gray-400">불러오는 중…</div>
        ) : error ? (
          <div className="py-12 text-center text-sm text-red-600">{error}</div>
        ) : !filtered.length ? (
          <div className="py-16 text-center">
            <Truck size={28} className="mx-auto text-gray-300" />
            <p className="mt-2 text-sm font-semibold text-gray-600">
              {status === "todo" ? "송장을 넣을 주문이 없어요" : "조건에 맞는 주문이 없어요"}
            </p>
            <p className="mt-1 text-xs text-gray-400">기간·주문 종류를 바꿔 보세요.</p>
          </div>
        ) : (
          <>
            {pageCount > 1 && (
              <nav aria-label="송장 목록 페이지" className="flex items-center justify-center gap-4 p-2 text-sm">
                <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</button>
                <span>{page} / {pageCount}쪽</span>
                <button type="button" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>다음</button>
              </nav>
            )}
            {/* PC 표 */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 text-[11px] text-gray-500">
                  <tr>
                    <th className="w-8 px-3 py-2" />
                    <th className="px-2 py-2">주문</th>
                    <th className="px-2 py-2">받는 분</th>
                    <th className="px-2 py-2">배송지</th>
                    <th className="px-2 py-2">상품</th>
                    {kind === "ADMIN" && <th className="px-2 py-2">출고처</th>}
                    <th className="px-2 py-2">송장</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {visibleRows.map((r) => {
                    const can = r.canApply || !!r.tracking;
                    return (
                      <tr key={r.ref} className={`${selected.has(r.ref) ? "bg-brand-50/50" : ""} ${!can ? "opacity-60" : ""}`}>
                        <td className="px-3 py-2.5 align-top">
                          <input type="checkbox" disabled={!can} checked={selected.has(r.ref)} onChange={() => toggle(r.ref)} className="h-4 w-4" />
                        </td>
                        <td className="px-2 py-2.5 align-top">
                          <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${SOURCE_TONE[r.source]}`}>{SHIP_SOURCE_LABEL[r.source]}</span>
                          <div className="mt-1 font-semibold text-gray-900 break-all">{r.orderNo}</div>
                          <div className="text-[11px] text-gray-400">{fmtDt(r.orderedAt)} · {r.statusLabel}</div>
                          {r.sellerName && kind === "ADMIN" && <div className="text-[11px] text-gray-400">판매 {r.sellerName}</div>}
                        </td>
                        <td className="px-2 py-2.5 align-top">
                          <div className="font-semibold text-gray-900">{r.receiverName || "-"}</div>
                          <div className="text-gray-500">{r.receiverPhone ? fmtPhone(r.receiverPhone) : "-"}</div>
                        </td>
                        <td className="max-w-[16rem] px-2 py-2.5 align-top text-gray-600">
                          {r.receiverZip && <span className="mr-1 text-gray-400">({r.receiverZip})</span>}
                          {r.receiverAddress || "-"}
                          {r.memo && <div className="mt-0.5 text-[11px] text-gray-400">메모: {r.memo}</div>}
                        </td>
                        <td className="max-w-[16rem] px-2 py-2.5 align-top text-gray-700">
                          {itemText(r)}
                          {r.mixed && <div className="mt-0.5 text-[11px] text-orange-600">다른 출고처 상품 함께 있음</div>}
                        </td>
                        {kind === "ADMIN" && <td className="px-2 py-2.5 align-top text-gray-600">{r.shipperName}</td>}
                        <td className="px-2 py-2.5 align-top">
                          {r.tracking ? (
                            <div>
                              <div className="text-gray-500">{r.courier}</div>
                              <div className="font-mono font-semibold text-gray-900">{r.tracking}</div>
                            </div>
                          ) : r.canApply ? (
                            <span className="text-gray-400">미입력</span>
                          ) : (
                            <span className="text-orange-600">{r.blockReason}</span>
                          )}
                          {r.exportedAt && (
                            <div className="mt-0.5 flex items-center gap-1 text-[10px] text-emerald-600">
                              <CheckCircle2 size={11} /> 엑셀 받음 {fmtDt(r.exportedAt)}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {/* 모바일 카드 */}
            <ul className="divide-y divide-gray-100 md:hidden">
              {visibleRows.map((r) => {
                const can = r.canApply || !!r.tracking;
                return (
                  <li key={r.ref} className={`flex gap-3 px-3 py-3 ${!can ? "opacity-60" : ""}`}>
                    <input type="checkbox" disabled={!can} checked={selected.has(r.ref)} onChange={() => toggle(r.ref)} className="mt-1 h-4 w-4 shrink-0" />
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${SOURCE_TONE[r.source]}`}>{SHIP_SOURCE_LABEL[r.source]}</span>
                        <span className="text-[11px] text-gray-400">{fmtDt(r.orderedAt)}</span>
                      </div>
                      <div className="mt-1 font-semibold text-gray-900 break-all">{r.orderNo}</div>
                      <div className="mt-1 text-gray-800">
                        {r.receiverName} · {r.receiverPhone ? fmtPhone(r.receiverPhone) : "-"}
                      </div>
                      <div className="text-gray-500">{r.receiverAddress}</div>
                      <div className="mt-1 text-gray-700">{itemText(r)}</div>
                      {kind === "ADMIN" && <div className="mt-0.5 text-[11px] text-gray-400">출고 {r.shipperName}</div>}
                      <div className="mt-1">
                        {r.tracking ? (
                          <span className="font-mono text-gray-900">
                            {r.courier} {r.tracking}
                          </span>
                        ) : r.canApply ? (
                          <span className="text-gray-400">송장 미입력</span>
                        ) : (
                          <span className="text-orange-600">{r.blockReason}</span>
                        )}
                        {r.exportedAt && <span className="ml-2 text-[10px] text-emerald-600">엑셀 받음</span>}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

// ───────────────────────── ② 송장번호 올리기 ─────────────────────────

interface PreviewLine {
  rowNo: number;
  ref: string | null;
  orderNo: string | null;
  receiverName: string | null;
  courier: string | null;
  tracking: string | null;
  prevTracking: string | null;
  action: "new" | "update" | "same" | "skip";
  reason: string | null;
}

const ACTION_LABEL: Record<PreviewLine["action"], { label: string; tone: string }> = {
  new: { label: "새로 입력", tone: "bg-emerald-50 text-emerald-700" },
  update: { label: "송장 변경", tone: "bg-blue-50 text-blue-700" },
  same: { label: "이미 같음", tone: "bg-gray-100 text-gray-500" },
  skip: { label: "건너뜀", tone: "bg-orange-50 text-orange-700" },
};

function UploadTab({ contracts, toast, goContracts }: { contracts: Contract[]; toast: ToastApi; goContracts: () => void }) {
  const [contractId, setContractId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<"" | "preview" | "apply">("");
  const [result, setResult] = useState<{
    mode: string;
    counts: { total: number; new: number; update: number; same: number; skip: number };
    lines: PreviewLine[];
    columns: Record<string, string | null>;
    fallbackCourier: string | null;
  } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!contractId && contracts.length) setContractId((contracts.find((c) => c.isDefault) ?? contracts[0]).id);
  }, [contracts, contractId]);

  const send = async (mode: "preview" | "apply") => {
    if (!file) {
      toast.error("엑셀 파일을 골라 주세요.");
      return;
    }
    setBusy(mode);
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("mode", mode);
      if (contractId) fd.set("contractId", contractId);
      const data = await fetch("/api/shipping/tracking", { method: "POST", body: fd }).then(jsonOrThrow);
      setResult(data);
      if (mode === "apply") {
        const done = data.counts.new + data.counts.update;
        toast.success(`${done}건에 송장을 반영했어요.`);
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const applicable = result ? result.counts.new + result.counts.update : 0;

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-gray-200 bg-white p-4">
        <ol className="mb-3 space-y-1 text-xs text-gray-600">
          <li>1. 택배사 프로그램(또는 3PL)에서 송장번호가 들어간 결과 엑셀을 받으세요.</li>
          <li>2. 파일을 올리고 [미리보기]로 어떤 주문에 들어가는지 확인하세요.</li>
          <li>3. [반영하기]를 누르면 송장이 저장되고 주문이 배송중으로 바뀌어요(배송 알림은 기존 설정 그대로).</li>
        </ol>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <label className="flex-1">
            <span className="mb-1 block text-xs font-semibold text-gray-600">택배사 (엑셀에 택배사 칸이 없을 때 사용)</span>
            {contracts.length ? (
              <select disabled={!!busy} value={contractId} onChange={(e) => { setContractId(e.target.value); setResult(null); }} className="h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm">
                {contracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {contractName(c)}
                  </option>
                ))}
              </select>
            ) : (
              <button type="button" onClick={goContracts} className="flex h-10 w-full items-center gap-2 rounded-xl border border-dashed border-brand-300 bg-brand-50 px-3 text-left text-sm text-brand-700">
                <Plus size={15} /> 계약 택배사를 먼저 등록해 주세요
              </button>
            )}
          </label>
          <div className="flex-1">
            <span className="mb-1 block text-xs font-semibold text-gray-600">송장번호 엑셀</span>
            <div className="flex items-center gap-2">
              <input
                ref={inputRef}
                disabled={!!busy}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setResult(null);
                }}
                className="hidden"
              />
              <Button variant="secondary" disabled={!!busy} onClick={() => inputRef.current?.click()} icon={<FileSpreadsheet size={16} />}>
                파일 고르기
              </Button>
              <span className="min-w-0 flex-1 truncate text-xs text-gray-500">{file ? file.name : "선택한 파일 없음"}</span>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => send("preview")} loading={busy === "preview"} disabled={!file || !!busy}>
              미리보기
            </Button>
            <Button onClick={() => send("apply")} loading={busy === "apply"} disabled={!result || result.mode !== "preview" || !applicable || !!busy}>
              반영하기{result && result.mode === "preview" && applicable ? ` (${applicable}건)` : ""}
            </Button>
          </div>
        </div>
      </div>

      {result && (
        <div className="rounded-2xl border border-gray-200 bg-white">
          <div className="space-y-1 border-b border-gray-100 p-4">
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="font-semibold text-gray-900">{result.mode === "apply" ? "반영 결과" : "미리보기"}</span>
              <span className="text-emerald-700">새로 입력 {result.counts.new}</span>
              <span className="text-blue-700">송장 변경 {result.counts.update}</span>
              <span className="text-gray-500">이미 같음 {result.counts.same}</span>
              <span className="text-orange-700">건너뜀 {result.counts.skip}</span>
            </div>
            <p className="text-[11px] text-gray-400">
              읽은 칸: 송장 「{result.columns.tracking ?? "-"}」 · 주문 찾기 「{result.columns.ref ?? (result.columns.phone ? `${result.columns.name ?? ""} + ${result.columns.phone}` : "없음")}」
              {result.columns.courier ? ` · 택배사 「${result.columns.courier}」` : result.fallbackCourier ? ` · 택배사 ${result.fallbackCourier}` : ""}
            </p>
            {result.mode === "preview" && result.counts.update > 0 && (
              <p className="text-[11px] text-blue-700">이미 송장이 있는 주문 {result.counts.update}건은 새 송장으로 바뀌어요. 배송 시작 알림은 다시 보내지 않아요.</p>
            )}
          </div>
          <div className="max-h-[28rem] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-gray-50 text-[11px] text-gray-500">
                <tr>
                  <th className="px-3 py-2">줄</th>
                  <th className="px-2 py-2">주문</th>
                  <th className="px-2 py-2">받는 분</th>
                  <th className="px-2 py-2">송장</th>
                  <th className="px-2 py-2">결과</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {result.lines.map((l) => (
                  <tr key={`${l.rowNo}-${l.ref ?? ""}`}>
                    <td className="px-3 py-2 text-gray-400">{l.rowNo}</td>
                    <td className="px-2 py-2 break-all text-gray-800">{l.orderNo ?? l.ref ?? "-"}</td>
                    <td className="px-2 py-2 text-gray-700">{l.receiverName ?? "-"}</td>
                    <td className="px-2 py-2">
                      <span className="text-gray-500">{l.courier ?? ""}</span> <span className="font-mono text-gray-900">{l.tracking ?? "-"}</span>
                      {l.prevTracking && l.action === "update" && <div className="text-[10px] text-gray-400">이전 {l.prevTracking}</div>}
                    </td>
                    <td className="px-2 py-2">
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${ACTION_LABEL[l.action].tone}`}>{ACTION_LABEL[l.action].label}</span>
                      {l.reason && <div className="mt-0.5 text-[11px] text-orange-700">{l.reason}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ───────────────────────── ③ 계약 택배사 ─────────────────────────

const EMPTY_CONTRACT: Omit<Contract, "id"> & { id?: string } = {
  courierCode: "CJ",
  courierName: null,
  nickname: null,
  customerCode: null,
  senderName: null,
  senderPhone: null,
  senderZip: null,
  senderAddress: null,
  freightType: "CREDIT",
  boxQty: 1,
  templateKey: null,
  isDefault: false,
  memo: null,
};

function ContractsTab({ contracts, builtin, mine, reload, toast }: { contracts: Contract[]; builtin: Tpl[]; mine: Tpl[]; reload: () => Promise<void>; toast: ToastApi }) {
  const [form, setForm] = useState<(Omit<Contract, "id"> & { id?: string }) | null>(null);
  const [saving, setSaving] = useState(false);

  const tplChoices = (code: string) => {
    const list: Tpl[] = [];
    const b = builtin.find((t) => t.courierCode === code) ?? builtin.find((t) => t.key === "builtin:OTHER");
    if (b) list.push(b);
    list.push(...mine.filter((t) => (t.kind === "COURIER" && t.courierCode === code) || t.kind === "THREE_PL"));
    return list;
  };

  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      await fetch("/api/shipping/contracts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      }).then(jsonOrThrow);
      toast.success("계약 택배사를 저장했어요.");
      setForm(null);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (c: Contract) => {
    if (!window.confirm(`${contractName(c)} 계약 정보를 지울까요? 이미 넣은 송장에는 영향이 없어요.`)) return;
    try {
      await fetch(`/api/shipping/contracts?id=${encodeURIComponent(c.id)}`, { method: "DELETE" }).then(jsonOrThrow);
      toast.success("지웠어요.");
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const makeDefault = async (c: Contract) => {
    try {
      await fetch("/api/shipping/contracts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...c, isDefault: true }),
      }).then(jsonOrThrow);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const set = (patch: Partial<Contract>) => setForm((f) => (f ? { ...f, ...patch } : f));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-gray-500">택배사와 맺은 계약 정보를 등록해 두면 송장 엑셀에 보내는 분·고객코드가 자동으로 들어가요. 여러 택배사를 등록할 수 있어요.</p>
        {!form && (
          <Button size="sm" onClick={() => setForm({ ...EMPTY_CONTRACT })} icon={<Plus size={14} />}>
            계약 택배사 추가
          </Button>
        )}
      </div>

      {form && (
        <div className="rounded-2xl border border-brand-200 bg-white p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-gray-900">{form.id ? "계약 택배사 수정" : "계약 택배사 추가"}</h3>
            <button type="button" onClick={() => setForm(null)} className="text-gray-400 hover:text-gray-700" aria-label="닫기">
              <X size={18} />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="택배사 *">
              <select value={form.courierCode} onChange={(e) => set({ courierCode: e.target.value, templateKey: null })} className={INPUT}>
                {COURIERS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Field>
            {form.courierCode === COURIER_OTHER && (
              <Field label="택배사 이름 *">
                <input value={form.courierName ?? ""} onChange={(e) => set({ courierName: e.target.value })} className={INPUT} placeholder="예: 합동택배" />
              </Field>
            )}
            <Field label="구분 이름" hint="같은 택배사를 여러 지점과 계약했을 때">
              <input value={form.nickname ?? ""} onChange={(e) => set({ nickname: e.target.value })} className={INPUT} placeholder="예: 성수 대리점" />
            </Field>
            <Field label="계약 고객코드" hint="택배사에서 받은 고객(거래처) 코드">
              <input value={form.customerCode ?? ""} onChange={(e) => set({ customerCode: e.target.value })} className={INPUT} />
            </Field>
            <Field label="보내는 분 이름">
              <input value={form.senderName ?? ""} onChange={(e) => set({ senderName: e.target.value })} className={INPUT} />
            </Field>
            <Field label="보내는 분 전화">
              <input value={form.senderPhone ?? ""} onChange={(e) => set({ senderPhone: e.target.value })} className={INPUT} inputMode="tel" />
            </Field>
            <Field label="보내는 분 우편번호">
              <input value={form.senderZip ?? ""} onChange={(e) => set({ senderZip: e.target.value.replace(/\D/g, "").slice(0, 5) })} className={INPUT} inputMode="numeric" />
            </Field>
            <Field label="보내는 분 주소(출고지)" wide>
              <input value={form.senderAddress ?? ""} onChange={(e) => set({ senderAddress: e.target.value })} className={INPUT} />
            </Field>
            <Field label="운임 구분">
              <select value={form.freightType} onChange={(e) => set({ freightType: e.target.value })} className={INPUT}>
                {FREIGHT_TYPES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="주문 1건당 박스 수">
              <input type="number" min={1} max={99} value={form.boxQty} onChange={(e) => set({ boxQty: Number(e.target.value) || 1 })} className={INPUT} />
            </Field>
            <Field label="송장 엑셀 양식" wide>
              <select value={form.templateKey ?? ""} onChange={(e) => set({ templateKey: e.target.value || null })} className={INPUT}>
                <option value="">택배사 기본 양식</option>
                {tplChoices(form.courierCode)
                  .filter((t) => t.key.startsWith("db:"))
                  .map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.kind === "THREE_PL" ? `[3PL] ${t.name}` : `[올린 양식] ${t.name}`}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="메모" wide>
              <input value={form.memo ?? ""} onChange={(e) => set({ memo: e.target.value })} className={INPUT} />
            </Field>
          </div>
          <label className="mt-3 flex items-center gap-2 text-xs text-gray-700">
            <input type="checkbox" checked={form.isDefault} onChange={(e) => set({ isDefault: e.target.checked })} /> 기본 택배사로 쓰기
          </label>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setForm(null)}>
              취소
            </Button>
            <Button onClick={save} loading={saving}>
              저장
            </Button>
          </div>
        </div>
      )}

      {!contracts.length && !form ? (
        <div className="rounded-2xl border border-dashed border-gray-200 bg-white py-12 text-center">
          <Truck size={28} className="mx-auto text-gray-300" />
          <p className="mt-2 text-sm font-semibold text-gray-600">등록한 계약 택배사가 없어요</p>
          <p className="mt-1 text-xs text-gray-400">[계약 택배사 추가]로 택배사를 골라 주세요.</p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {contracts.map((c) => (
            <li key={c.id} className="rounded-2xl border border-gray-200 bg-white p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-gray-900">
                    {contractName(c)}
                    {c.isDefault && <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-semibold text-brand-700">기본</span>}
                  </div>
                  <div className="mt-1 space-y-0.5 text-xs text-gray-500">
                    <div>고객코드 {c.customerCode || "-"} · {FREIGHT_TYPES.find((f) => f.value === c.freightType)?.label ?? "신용"} · 박스 {c.boxQty}</div>
                    <div>
                      보내는 분 {c.senderName || "-"} {c.senderPhone ? `· ${fmtPhone(c.senderPhone)}` : ""}
                    </div>
                    <div className="truncate">{c.senderAddress || "출고지 주소 미입력"}</div>
                    <div>
                      양식 {c.templateKey ? mine.find((t) => t.key === c.templateKey)?.name ?? "올린 양식" : "택배사 기본 양식"}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  {!c.isDefault && (
                    <button type="button" onClick={() => makeDefault(c)} title="기본으로" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-brand-600">
                      <Star size={15} />
                    </button>
                  )}
                  <button type="button" onClick={() => setForm({ ...c })} title="수정" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
                    <Pencil size={15} />
                  </button>
                  <button type="button" onClick={() => remove(c)} title="삭제" className="rounded-lg p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Field({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <label className={`block ${wide ? "sm:col-span-2" : ""}`}>
      <span className="mb-1 block text-xs font-semibold text-gray-600">
        {label}
        {hint && <span className="ml-1 font-normal text-gray-400">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

// ───────────────────────── ④ 양식 관리 ─────────────────────────

interface Draft {
  id?: string;
  kind: "COURIER" | "THREE_PL";
  courierCode: string;
  name: string;
  columns: ShipColumn[];
  sample: string[];
  sourceFileName: string | null;
}

function TemplatesTab({ builtin, mine, reload, toast }: { builtin: Tpl[]; mine: Tpl[]; reload: () => Promise<void>; toast: ToastApi }) {
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const startNew = (kind: Draft["kind"]) =>
    setDraft({ kind, courierCode: "CJ", name: "", columns: [], sample: [], sourceFileName: null });

  const onFile = async (f: File | null) => {
    if (!f || !draft) return;
    setParsing(true);
    try {
      const fd = new FormData();
      fd.set("file", f);
      const data = await fetch("/api/shipping/templates/parse", { method: "POST", body: fd }).then(jsonOrThrow);
      setDraft((d) =>
        d
          ? {
              ...d,
              columns: data.columns,
              sample: data.sample ?? [],
              sourceFileName: data.fileName || f.name,
              name: d.name || String(data.fileName || f.name).replace(/\.(xlsx|xls|csv)$/i, ""),
            }
          : d,
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setParsing(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const setCol = (i: number, patch: Partial<ShipColumn>) =>
    setDraft((d) => (d ? { ...d, columns: d.columns.map((c, j) => (j === i ? { ...c, ...patch } : c)) } : d));
  const moveCol = (i: number, dir: -1 | 1) =>
    setDraft((d) => {
      if (!d) return d;
      const j = i + dir;
      if (j < 0 || j >= d.columns.length) return d;
      const cols = [...d.columns];
      [cols[i], cols[j]] = [cols[j], cols[i]];
      return { ...d, columns: cols };
    });
  const removeCol = (i: number) => setDraft((d) => (d ? { ...d, columns: d.columns.filter((_, j) => j !== i) } : d));
  const addCol = () => setDraft((d) => (d ? { ...d, columns: [...d.columns, { header: "새 칸", field: "blank" as ShipFieldKey }] } : d));

  const save = async () => {
    if (!draft) return;
    if (!draft.columns.some((c) => c.field === "orderRef")) {
      if (!window.confirm("'관리번호' 칸이 없으면 송장번호를 다시 올릴 때 주문을 자동으로 찾기 어려워요(이름+연락처로만 찾음). 그래도 저장할까요?")) return;
    }
    setSaving(true);
    try {
      await fetch("/api/shipping/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: draft.id,
          kind: draft.kind,
          courierCode: draft.kind === "COURIER" ? draft.courierCode : null,
          name: draft.name,
          columns: draft.columns,
          sourceFileName: draft.sourceFileName,
        }),
      }).then(jsonOrThrow);
      toast.success("양식을 저장했어요.");
      setDraft(null);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (t: Tpl) => {
    if (!t.id || !window.confirm(`'${t.name}' 양식을 지울까요? 이 양식을 쓰던 계약 택배사는 기본 양식으로 돌아가요.`)) return;
    try {
      await fetch(`/api/shipping/templates?id=${encodeURIComponent(t.id)}`, { method: "DELETE" }).then(jsonOrThrow);
      toast.success("지웠어요.");
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const fieldLabel = (k: string) => SHIP_FIELDS.find((f) => f.key === k)?.label ?? k;

  return (
    <div className="space-y-4">
      {draft ? (
        <div className="rounded-2xl border border-brand-200 bg-white p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-gray-900">
              {draft.id ? "양식 수정" : draft.kind === "THREE_PL" ? "3PL 양식 올리기" : "택배사 양식 올리기"}
            </h3>
            <button type="button" onClick={() => setDraft(null)} className="text-gray-400 hover:text-gray-700" aria-label="닫기">
              <X size={18} />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="종류">
              <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as Draft["kind"] })} className={INPUT}>
                <option value="COURIER">택배사 양식</option>
                <option value="THREE_PL">3PL 양식</option>
              </select>
            </Field>
            {draft.kind === "COURIER" && (
              <Field label="택배사">
                <select value={draft.courierCode} onChange={(e) => setDraft({ ...draft, courierCode: e.target.value })} className={INPUT}>
                  {COURIERS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="양식 이름">
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={INPUT} placeholder="예: OO풀필먼트 출고 양식" />
            </Field>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
            <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()} loading={parsing} icon={<Upload size={14} />}>
              {draft.columns.length ? "양식 파일 다시 올리기" : "양식 엑셀 파일 올리기"}
            </Button>
            <span className="text-xs text-gray-500">
              {draft.sourceFileName ? `파일: ${draft.sourceFileName}` : "택배사·3PL 에서 받은 빈 양식(제목 줄이 있는 엑셀)을 올리면 칸을 자동으로 맞춰요."}
            </span>
          </div>

          {draft.columns.length > 0 && (
            <div className="mt-4">
              <p className="mb-2 text-xs text-gray-500">칸마다 어떤 값을 넣을지 확인하세요. 잘못 맞춰진 칸은 바꿀 수 있어요. 순서는 엑셀 칸 순서 그대로예요.</p>
              <div className="overflow-x-auto rounded-xl border border-gray-100">
                <table className="w-full text-left text-xs">
                  <thead className="bg-gray-50 text-[11px] text-gray-500">
                    <tr>
                      <th className="px-2 py-2">#</th>
                      <th className="px-2 py-2">엑셀 칸 제목</th>
                      <th className="px-2 py-2">넣을 값</th>
                      <th className="px-2 py-2">양식 예시</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {draft.columns.map((c, i) => (
                      <tr key={i} className={c.field === "blank" ? "bg-gray-50/60" : ""}>
                        <td className="px-2 py-1.5 text-gray-400">{i + 1}</td>
                        <td className="px-2 py-1.5">
                          <input value={c.header} onChange={(e) => setCol(i, { header: e.target.value })} className="h-8 w-full min-w-[8rem] rounded-lg border border-gray-200 px-2" />
                        </td>
                        <td className="px-2 py-1.5">
                          <div className="flex gap-1">
                            <select value={c.field} onChange={(e) => setCol(i, { field: e.target.value as ShipFieldKey })} className="h-8 min-w-[10rem] rounded-lg border border-gray-200 bg-white px-1">
                              {SHIP_FIELDS.map((f) => (
                                <option key={f.key} value={f.key}>
                                  {f.label}
                                </option>
                              ))}
                            </select>
                            {c.field === "fixed" && (
                              <input value={c.fixed ?? ""} onChange={(e) => setCol(i, { fixed: e.target.value })} placeholder="넣을 글자" className="h-8 w-28 rounded-lg border border-gray-200 px-2" />
                            )}
                          </div>
                        </td>
                        <td className="max-w-[10rem] truncate px-2 py-1.5 text-gray-400">{draft.sample[i] ?? ""}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">
                          <button type="button" onClick={() => moveCol(i, -1)} className="p-1 text-gray-400 hover:text-gray-700" aria-label="위로">
                            <ChevronUp size={14} />
                          </button>
                          <button type="button" onClick={() => moveCol(i, 1)} className="p-1 text-gray-400 hover:text-gray-700" aria-label="아래로">
                            <ChevronDown size={14} />
                          </button>
                          <button type="button" onClick={() => removeCol(i)} className="p-1 text-gray-400 hover:text-red-600" aria-label="빼기">
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" onClick={addCol} className="mt-2 text-xs font-semibold text-brand-700 hover:underline">
                + 칸 추가
              </button>
              {!draft.columns.some((c) => c.field === "orderRef") && (
                <p className="mt-2 flex items-start gap-1 text-[11px] text-orange-700">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                  &apos;관리번호&apos; 칸이 없어요. 양식의 주문번호(고객주문번호) 칸을 &apos;관리번호&apos;로 지정하면 송장번호를 다시 올릴 때 주문을 정확히 찾아요.
                </p>
              )}
            </div>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDraft(null)}>
              취소
            </Button>
            <Button onClick={save} loading={saving} disabled={!draft.columns.length || !draft.name.trim()}>
              양식 저장
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => startNew("COURIER")} icon={<Upload size={14} />}>
            택배사 양식 올리기
          </Button>
          <Button size="sm" variant="secondary" onClick={() => startNew("THREE_PL")} icon={<Settings2 size={14} />}>
            3PL 양식 올리기
          </Button>
        </div>
      )}

      <section>
        <h3 className="mb-2 text-sm font-bold text-gray-900">내가 올린 양식</h3>
        {!mine.length ? (
          <p className="rounded-xl border border-dashed border-gray-200 bg-white p-4 text-xs text-gray-400">
            아직 없어요. 계약 택배사나 3PL 에서 받은 양식 파일을 올리면 그 양식 그대로 주문이 정리돼요.
          </p>
        ) : (
          <ul className="space-y-2">
            {mine.map((t) => (
              <li key={t.key} className="rounded-xl border border-gray-200 bg-white p-3">
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={() => setOpen(open === t.key ? null : t.key)} className="min-w-0 flex-1 text-left">
                    <div className="truncate text-sm font-semibold text-gray-900">
                      {t.kind === "THREE_PL" ? "[3PL] " : `[${courierLabel(t.courierCode)}] `}
                      {t.name}
                    </div>
                    <div className="text-[11px] text-gray-400">
                      {t.columns.length}칸{t.sourceFileName ? ` · ${t.sourceFileName}` : ""}
                    </div>
                  </button>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          id: t.id,
                          kind: t.kind,
                          courierCode: t.courierCode ?? "CJ",
                          name: t.name,
                          columns: t.columns,
                          sample: [],
                          sourceFileName: t.sourceFileName ?? null,
                        })
                      }
                      className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                      title="수정"
                    >
                      <Pencil size={15} />
                    </button>
                    <button type="button" onClick={() => remove(t)} className="rounded-lg p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600" title="삭제">
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
                {open === t.key && <ColumnList cols={t.columns} fieldLabel={fieldLabel} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3 className="mb-1 text-sm font-bold text-gray-900">택배사 기본 양식</h3>
        <p className="mb-2 text-[11px] text-gray-400">택배사 엑셀 일괄 등록에 맞춘 기본 열 구성이에요. 계약 지점 양식과 다르면 그 양식 파일을 올려 주세요.</p>
        <ul className="space-y-2">
          {builtin.map((t) => (
            <li key={t.key} className="rounded-xl border border-gray-200 bg-white p-3">
              <button type="button" onClick={() => setOpen(open === t.key ? null : t.key)} className="flex w-full items-center justify-between text-left">
                <div>
                  <div className="text-sm font-semibold text-gray-900">{t.name}</div>
                  <div className="text-[11px] text-gray-400">
                    {t.columns.length}칸{t.program ? ` · ${t.program}` : ""}
                  </div>
                </div>
                {open === t.key ? <ChevronUp size={16} className="text-gray-400" /> : <ChevronDown size={16} className="text-gray-400" />}
              </button>
              {open === t.key && <ColumnList cols={t.columns} fieldLabel={fieldLabel} />}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function ColumnList({ cols, fieldLabel }: { cols: ShipColumn[]; fieldLabel: (k: string) => string }) {
  return (
    <ol className="mt-2 grid grid-cols-1 gap-1 border-t border-gray-100 pt-2 text-[11px] sm:grid-cols-2">
      {cols.map((c, i) => (
        <li key={i} className="flex gap-1.5">
          <span className="w-5 shrink-0 text-right text-gray-300">{i + 1}</span>
          <span className="font-semibold text-gray-700">{/^\(빈 제목 \d+\)$/.test(c.header) ? "(빈 칸)" : c.header}</span>
          <span className="text-gray-400">← {c.field === "fixed" ? `고정 "${c.fixed ?? ""}"` : fieldLabel(c.field)}</span>
        </li>
      ))}
    </ol>
  );
}
