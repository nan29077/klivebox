"use client";
// 파트너 발주 보드 (2026-12-04, K 라이브 박스 / 12-05 '벌크 출고' → '파트너 발주' 이름 변경) — 파트너 화면·최고관리자 화면 공용
//  파트너별로 자기 소속 셀러가 판 본사 상품을 발주하는 흐름(1개만 팔려도 발주 대상)
//  ① 본사 발주 대기 → ② 발주 완료(파트너, 발주번호) → ③ 본사 출고(최고관리자, B2B 송장) → ④ 입고 완료(파트너) → ⑤ 배송중(파트너가 송장 등록) → ⑥ 배송완료
//  구매자에게는 ①~④가 모두 '상품 준비 중'으로 보인다.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAppDialog } from "@/components/shared/AppDialog";

type View = "WAIT_ORDER" | "ORDERED" | "IZBEAU_SHIPPED" | "RECEIVED" | "SHIPPING" | "DELIVERED";
type Item = {
  orderItemId: string;
  orderNumber: string;
  paidAt: string | null;
  middleAdminId: string;
  partnerName?: string;
  sellerName: string;
  productName: string;
  option: string | null;
  quantity: number;
  view: View;
  poNumber: string | null;
  b2bCourier: string | null;
  b2bTracking: string | null;
};
type Sheet = { productId: string; productName: string; option: string | null; quantity: number; orders: number };
type Data = {
  startAt: string;
  labels: Record<View, string>;
  counts: Record<View, number>;
  sheet?: Sheet[];
  groups?: { middleAdminId: string; partnerName: string; counts: Record<View, number>; sheet: Sheet[] }[];
  items: Item[];
};
const VIEWS: View[] = ["WAIT_ORDER", "ORDERED", "IZBEAU_SHIPPED", "RECEIVED", "SHIPPING", "DELIVERED"];
const SOFT = "rounded-lg bg-[#e8f1ff] px-3 py-1.5 text-[13px] font-semibold text-[#0050c8] ring-1 ring-inset ring-[#c9dcfb] hover:bg-[#d9e8ff] disabled:opacity-50";

export default function BulkShipBoard({ mode }: { mode: "PARTNER" | "ADMIN" }) {
  const { appAlert, appConfirm, appPrompt } = useAppDialog();
  const api = mode === "ADMIN" ? "/api/admin/bulk-ship" : "/api/middle/bulk";
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<View>("WAIT_ORDER");
  const [partner, setPartner] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await fetch(`${api}?days=120`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "불러오지 못했어요.");
      setD(j);
      setSel(new Set());
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [api]);
  useEffect(() => {
    load();
  }, [load]);

  // 최고관리자: 파트너를 골라도 파트너 버튼이 사라지지 않게 전체를 받아 화면에서 거른다 (2026-12-05)
  const items = useMemo(() => (d?.items ?? []).filter((x) => mode !== "ADMIN" || !partner || x.middleAdminId === partner), [d, mode, partner]);
  const counts = useMemo(() => {
    const c = {} as Record<View, number>;
    for (const v of VIEWS) c[v] = 0;
    for (const x of items) c[x.view] = (c[x.view] ?? 0) + 1;
    return c;
  }, [items]);
  const rows = useMemo(() => items.filter((x) => x.view === tab), [items, tab]);
  const sheet = mode === "ADMIN" ? null : d?.sheet ?? [];
  // 최고관리자: 파트너별 발주 필요 합계(고른 파트너만, 전체면 발주할 게 있는 파트너 모두)
  const adminSheets = mode === "ADMIN" ? (d?.groups ?? []).filter((g) => (partner ? g.middleAdminId === partner : g.sheet.length > 0)) : [];
  const toggle = (id: string) => setSel((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  // revert=true: 되돌리기 — 발주번호·송장을 다시 묻지 않고 확인만 받는다 (2026-12-05)
  const move = async (stage: "WAIT_ORDER" | "ORDERED" | "IZBEAU_SHIPPED" | "RECEIVED", revert = false) => {
    const ids = rows.filter((r) => sel.has(r.orderItemId)).map((r) => r.orderItemId);
    if (!ids.length) return appAlert("상품을 먼저 골라 주세요.");
    const extra: Record<string, string> = {};
    if (stage === "ORDERED" && !revert) {
      const po = await appPrompt({ title: "본사 발주 완료", message: `${ids.length}개 상품을 본사닷컴에 발주했나요? 발주번호가 있으면 적어 주세요(없으면 비워도 돼요).`, placeholder: "발주번호(선택)", confirmText: "발주 완료" });
      if (po === null) return;
      if (po.trim()) extra.poNumber = po.trim();
    } else if (stage === "IZBEAU_SHIPPED" && !revert) {
      const courier = await appPrompt({ title: "본사 출고", message: "파트너에게 보낸 택배사를 적어 주세요.", placeholder: "예: CJ대한통운", confirmText: "다음", required: true });
      if (courier === null) return;
      const tracking = await appPrompt({ title: "본사 출고", message: "파트너에게 보낸 택배의 송장번호를 적어 주세요.", placeholder: "송장번호", confirmText: "본사 출고로 표시", required: true });
      if (tracking === null) return;
      extra.b2bCourier = courier.trim();
      extra.b2bTracking = tracking.trim();
    } else if (!(await appConfirm({ title: d?.labels[stage] ?? "단계 바꾸기", message: `${ids.length}개 상품을 '${d?.labels[stage]}'(으)로 바꿀까요?`, confirmText: "바꾸기" }))) return;
    setBusy(true);
    try {
      const r = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderItemIds: ids, stage, ...extra }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "바꾸지 못했어요.");
      await load();
    } catch (e) {
      await appAlert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (err) return <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{err}</p>;
  if (!d) return <p className="py-10 text-center text-sm text-gray-500">불러오는 중…</p>;
  const notReady = new Date(d.startAt).getUTCFullYear() >= 9000; // 파트너 발주 표가 아직 DB 에 없음(SQL 실행 전)
  const startLabel = new Date(d.startAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });

  return (
    <div className="mx-auto max-w-5xl space-y-5" data-testid={`bulk-${mode.toLowerCase()}`}>
      <div>
        <h1 className="text-xl font-bold text-gray-900">{mode === "ADMIN" ? "파트너 발주" : "본사 발주·입고"}</h1>
        <p className="mt-1 text-sm leading-relaxed text-gray-600">
          {mode === "ADMIN"
            ? "파트너마다 자기 소속 셀러가 판 본사 상품을 본사닷컴에 발주해요(1개만 팔려도 발주 대상). 본사가 발주한 수량을 파트너에게 보내면(택배 송장), 파트너가 입고 후 자기 상품과 함께 소비자에게 배송해요."
            : "우리 소속 셀러가 판 본사 상품은 우리가 소비자에게 보내요. 아래 '발주 필요' 수량대로 본사닷컴에 발주하고, 받으면 '입고 완료'를 눌러 주세요. 입고 완료 뒤에 송장관리에서 소비자 송장을 등록할 수 있어요. 배송비는 우리가 받아요."}
        </p>
        {notReady ? (
          <p className="mt-2 rounded-xl bg-amber-50 px-4 py-2 text-[12px] text-amber-800" data-testid="bulk-not-ready">아직 준비 중이에요(서버 DB 작업 전). 준비되기 전까지는 예전처럼 본사(본사)가 직접 출고해요.</p>
        ) : (
          <p className="mt-1 text-[12px] text-gray-500">{startLabel} 이후 결제된 주문부터 적용돼요. 구매자에게는 ①~④ 단계가 모두 ‘상품 준비 중’으로 보여요.</p>
        )}
      </div>

      {mode === "ADMIN" && (d.groups?.length ?? 0) > 0 && (
        <div className="rounded-2xl border border-gray-200 bg-white p-4">
          <p className="text-sm font-bold text-gray-900">파트너별</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button className={`${SOFT} ${partner === "" ? "ring-2" : ""}`} onClick={() => { setPartner(""); setSel(new Set()); }}>전체</button>
            {d.groups!.map((g) => (
              <button key={g.middleAdminId} className={`${SOFT} ${partner === g.middleAdminId ? "ring-2" : ""}`} onClick={() => { setPartner(g.middleAdminId); setSel(new Set()); }}>
                {g.partnerName} · 발주 대기 {g.counts.WAIT_ORDER} · 입고 대기 {g.counts.IZBEAU_SHIPPED}
              </button>
            ))}
          </div>
        </div>
      )}

      {mode === "ADMIN" && (
        <div className="rounded-2xl border border-gray-200 bg-white p-5" data-testid="admin-order-sheets">
          <p className="text-sm font-bold text-gray-900">파트너별 발주 필요(상품·옵션별 합계)</p>
          {adminSheets.length === 0 || adminSheets.every((g) => g.sheet.length === 0) ? (
            <p className="py-4 text-center text-[13px] text-gray-500">지금 발주 대기 중인 본사 상품이 없어요.</p>
          ) : (
            adminSheets.filter((g) => g.sheet.length > 0).map((g) => (
              <div key={g.middleAdminId} className="mt-3">
                <p className="text-[13px] font-semibold text-[#0050c8]">{g.partnerName}</p>
                <table className="mt-1 w-full text-sm">
                  <thead><tr className="text-left text-[11px] text-gray-500"><th className="py-1">상품</th><th className="whitespace-nowrap px-2">옵션</th><th className="whitespace-nowrap text-right">수량</th><th className="whitespace-nowrap pl-2 text-right">주문</th></tr></thead>
                  <tbody>
                    {g.sheet.map((x) => (
                      <tr key={`${x.productId}|${x.option ?? ""}`} className="border-t border-gray-50"><td className="py-1.5">{x.productName}</td><td className="px-2 text-gray-500">{x.option ?? "-"}</td><td className="text-right font-semibold">{x.quantity}</td><td className="pl-2 text-right text-gray-500">{x.orders}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))
          )}
        </div>
      )}

      {sheet && (
        <div className="rounded-2xl border border-gray-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold text-gray-900">본사 발주 필요(상품·옵션별 합계)</p>
            {sheet.length > 0 && <a className={SOFT} href={`${api}?days=120&format=csv`}>엑셀(CSV) 내려받기</a>}
          </div>
          {sheet.length === 0 ? (
            <p className="py-4 text-center text-[13px] text-gray-500">지금 발주할 본사 상품이 없어요.</p>
          ) : (
            <table className="mt-2 w-full text-sm">
              <thead><tr className="text-left text-[11px] text-gray-500"><th className="py-1">상품</th><th className="whitespace-nowrap px-2">옵션</th><th className="whitespace-nowrap text-right">수량</th><th className="whitespace-nowrap pl-2 text-right">주문</th></tr></thead>
              <tbody>
                {sheet.map((x) => (
                  <tr key={`${x.productId}|${x.option ?? ""}`} className="border-t border-gray-50"><td className="py-1.5">{x.productName}</td><td className="px-2 text-gray-500">{x.option ?? "-"}</td><td className="text-right font-semibold">{x.quantity}</td><td className="pl-2 text-right text-gray-500">{x.orders}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {VIEWS.map((v) => (
          <button key={v} className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ${tab === v ? "bg-[#0050c8] text-white" : "bg-gray-100 text-gray-600"}`} data-strong={tab === v ? "" : undefined} onClick={() => { setTab(v); setSel(new Set()); }}>
            {d.labels[v]} {counts[v] ?? 0}
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-4">
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {tab === "WAIT_ORDER" && mode === "PARTNER" && <button className={SOFT} disabled={busy} onClick={() => move("ORDERED")}>② 발주 완료로</button>}
          {tab === "WAIT_ORDER" && mode === "ADMIN" && <button className={SOFT} disabled={busy} onClick={() => move("ORDERED")}>② 발주 완료로</button>}
          {tab === "ORDERED" && mode === "ADMIN" && <button className={SOFT} disabled={busy} onClick={() => move("IZBEAU_SHIPPED")}>③ 본사 출고로(송장 입력)</button>}
          {tab === "ORDERED" && <button className={SOFT} disabled={busy} onClick={() => move("WAIT_ORDER")}>① 발주 대기로 되돌리기</button>}
          {(tab === "IZBEAU_SHIPPED" || (tab === "ORDERED" && mode === "PARTNER")) && <button className={SOFT} disabled={busy} onClick={() => move("RECEIVED")}>④ 입고 완료로</button>}
          {tab === "IZBEAU_SHIPPED" && mode === "ADMIN" && <button className={SOFT} disabled={busy} onClick={() => move("ORDERED", true)}>② 발주 완료로 되돌리기(송장 다시 입력)</button>}
          {tab === "RECEIVED" && <button className={SOFT} disabled={busy} onClick={() => move(mode === "ADMIN" ? "IZBEAU_SHIPPED" : "ORDERED", true)}>입고 전으로 되돌리기</button>}
          {tab === "RECEIVED" && mode === "PARTNER" && <Link href="/middle/shipping" className={SOFT}>송장관리에서 소비자 송장 등록</Link>}
          {rows.length > 0 && tab !== "SHIPPING" && tab !== "DELIVERED" && (
            <button className="ml-auto text-[12px] text-gray-500 underline" onClick={() => setSel(sel.size === rows.length ? new Set() : new Set(rows.map((r) => r.orderItemId)))}>
              {sel.size === rows.length ? "모두 해제" : "모두 고르기"}
            </button>
          )}
        </div>
        {rows.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-gray-500">이 단계의 상품이 없어요.</p>
        ) : (
          <ul className="divide-y divide-gray-50">
            {rows.map((r) => (
              <li key={r.orderItemId} className="flex items-start gap-2 py-2 text-sm" data-testid="bulk-row">
                {tab !== "SHIPPING" && tab !== "DELIVERED" && <input type="checkbox" className="mt-1" checked={sel.has(r.orderItemId)} onChange={() => toggle(r.orderItemId)} />}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-gray-900">{r.productName}{r.option ? ` · ${r.option}` : ""} <span className="text-gray-500">× {r.quantity}</span></p>
                  <p className="text-[11px] text-gray-500">
                    {r.orderNumber} · {r.paidAt ? new Date(r.paidAt).toLocaleDateString("ko-KR") : "-"} · 판매 {r.sellerName}{mode === "ADMIN" && r.partnerName ? ` · 파트너 ${r.partnerName}` : ""}
                    {r.poNumber ? ` · 발주번호 ${r.poNumber}` : ""}{r.b2bTracking ? ` · 본사 송장 ${r.b2bCourier ?? ""} ${r.b2bTracking}` : ""}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
