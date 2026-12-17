"use client";

import { useRef, useState } from "react";
import { api, Badge, Btn, Card, dt, ErrorNote, Field, inputCls, Modal, Pager, useResource, won } from "./shared";
import { GROUP_ORDER_LABEL, MALL_ENTRY_LABEL, MALL_ORDER_STATUS_LABEL, type MallOrderView } from "@/lib/mall/orderView";

type Row = MallOrderView & { buyer: { name: string; email: string } | null; pgTid: string | null; pgProvider: string | null; groupShop?: string | null };
const FILTERS = ["", "PENDING", "PAID", "PREPARING", "SHIPPING", "DELIVERED", "CONFIRMED", "CANCELLED", "RETURNED"];
const NEXT: Record<string, { to: string; label: string }> = {
  PAID: { to: "PREPARING", label: "본사 전달" },
  PREPARING: { to: "SHIPPING", label: "송장 입력·배송 시작" },
  SHIPPING: { to: "DELIVERED", label: "배송 완료" },
  DELIVERED: { to: "CONFIRMED", label: "구매 확정" },
};

export default function OrdersTab() {
  const [query, setQuery] = useState({ page: 1, status: "PAID", q: "", from: "", to: "" });
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  // 엑셀 내려받기(지금 보고 있는 조건 그대로) · 송장 일괄 등록 (2026-11-25)
  const exportHref = "/api/admin/mall-orders/export?" + new URLSearchParams(Object.entries({ status: query.status, q: query.q, from: query.from, to: query.to }).filter(([, v]) => v)).toString();
  const fileRef = useRef<HTMLInputElement>(null);
  const [upload, setUpload] = useState<{ busy: boolean; msg: string; skipped: { orderNumber: string; reason: string }[] }>({ busy: false, msg: "", skipped: [] });
  const onUpload = async (file: File | undefined) => {
    if (!file) return;
    setUpload({ busy: true, msg: "", skipped: [] });
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await fetch("/api/admin/mall-orders/tracking", { method: "POST", body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "올리지 못했어요.");
      setUpload({ busy: false, msg: `${d.total}건 중 배송 시작 ${d.shipped}건 · 송장 수정 ${d.corrected}건 · 건너뜀 ${d.skippedCount}건`, skipped: d.skipped ?? [] });
      reload();
    } catch (e) {
      setUpload({ busy: false, msg: (e as Error).message, skipped: [] });
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const { data, error, reload } = useResource<{ total: number; page: number; take: number; counts: Record<string, number>; orders: Row[] }>("orders", query);
  const [open, setOpen] = useState<Row | null>(null);
  return (
    <div className="space-y-4">
      <ErrorNote error={error} />
      <Card title="주문">
        <div className="mb-3 flex flex-wrap gap-1.5">
          {FILTERS.map((s) => (
            <button key={s || "all"} onClick={() => setQuery({ ...query, page: 1, status: s })} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${query.status === s ? "bg-[#0050c8] text-white tone-on" : "bg-gray-100 text-gray-700"}`}>
              {s ? MALL_ORDER_STATUS_LABEL[s] : "전체"} {s && data?.counts[s] ? data.counts[s] : ""}
            </button>
          ))}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); setQuery({ ...query, page: 1, q, from, to }); }} className="mb-3 flex flex-wrap items-center gap-2">
          <input className={`${inputCls} max-w-xs`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="주문번호·받는 분·연락처·상품명·구매자" data-testid="mall-order-q" />
          <input type="date" className={`${inputCls} w-auto`} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="주문일 시작" />
          <span className="text-xs text-gray-500">~</span>
          <input type="date" className={`${inputCls} w-auto`} value={to} onChange={(e) => setTo(e.target.value)} aria-label="주문일 끝" />
          <Btn variant="ghost" type="submit">검색</Btn>
          {(query.q || query.from || query.to) && (
            <button type="button" className="text-xs font-semibold text-gray-500 underline" onClick={() => { setQ(""); setFrom(""); setTo(""); setQuery({ ...query, page: 1, q: "", from: "", to: "" }); }}>조건 지우기</button>
          )}
          <span className="ml-auto flex flex-wrap gap-2">
            <a href={exportHref} className="inline-flex items-center rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-800 hover:bg-gray-50" data-testid="mall-order-export">엑셀 내려받기</a>
            <button type="button" disabled={upload.busy} onClick={() => fileRef.current?.click()} className="inline-flex items-center rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50" data-testid="mall-order-tracking">
              {upload.busy ? "올리는 중…" : "송장 일괄 등록"}
            </button>
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => onUpload(e.target.files?.[0])} />
          </span>
        </form>
        {upload.msg && (
          <div className="mb-3 rounded-xl bg-gray-50 px-4 py-3 text-xs text-gray-700" role="status">
            <p className="font-semibold">{upload.msg}</p>
            {upload.skipped.length > 0 && (
              <ul className="mt-1 max-h-32 list-disc overflow-auto pl-4">
                {upload.skipped.map((s) => <li key={s.orderNumber}>{s.orderNumber} — {s.reason}</li>)}
              </ul>
            )}
          </div>
        )}
        <p className="mb-3 text-[11px] text-gray-500">송장 일괄 등록: 내려받은 엑셀의 &apos;택배사&apos;·&apos;송장번호&apos; 칸을 채워 그대로 올리면 결제 완료·상품 준비중 주문이 배송 시작으로 바뀌고 구매자에게 알림이 가요. 이미 배송중이면 송장만 고쳐요.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead><tr className="border-b border-gray-200 text-left text-xs text-gray-600"><th className="py-2 pr-2">주문</th><th className="pr-2">구매자</th><th className="pr-2">상품</th><th className="pr-2 text-right">결제</th><th className="pr-2">소속</th><th>상태</th></tr></thead>
            <tbody>
              {data?.orders.map((o) => (
                <tr key={o.id} onClick={() => setOpen(o)} className="cursor-pointer border-b border-gray-100 hover:bg-gray-50">
                  <td className="py-2.5 pr-2"><p className="font-medium text-gray-900">{o.orderNumber}</p><p className="text-xs text-gray-500">{dt(o.createdAt)}</p></td>
                  <td className="pr-2 text-gray-800">{o.receiverName}<p className="text-xs text-gray-500">{o.buyer?.email}</p></td>
                  <td className="pr-2 text-gray-800">{o.items[0]?.productName}{o.items.length > 1 ? ` 외 ${o.items.length - 1}` : ""}</td>
                  <td className="pr-2 text-right font-semibold text-gray-900">{won(o.finalAmount)}{o.pointUsed > 0 && <p className="text-xs font-normal text-gray-500">+{o.pointUsed.toLocaleString()}P</p>}</td>
                  <td className="pr-2"><Badge tone={o.isGroup ? "pink" : o.entryType === "SELLER" ? "blue" : o.entryType === "CREW" ? "pink" : "gray"}>{o.isGroup ? GROUP_ORDER_LABEL : MALL_ENTRY_LABEL[o.entryType]}</Badge>{o.groupShop && <p className="mt-0.5 text-xs text-gray-500">{o.groupShop}</p>}</td>
                  <td><Badge tone={o.status === "PAID" ? "pink" : o.status === "CONFIRMED" ? "dark" : "gray"}>{o.statusLabel}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
          {data?.orders.length === 0 && <p className="py-10 text-center text-sm text-gray-500">해당 주문이 없어요.</p>}
        </div>
        {data && <Pager page={data.page} total={data.total} take={data.take} onPage={(page) => setQuery({ ...query, page })} />}
        <p className="mt-3 text-xs text-gray-500">흐름: 결제 완료 → 본사 전달(본사 주문번호 기록) → 송장 입력 → 배송 완료 → 구매 확정(고객 또는 관리자, 배송 완료 7일 뒤 자동 · 결제 대기 30분이면 자동 취소). 구매 확정 때 셀러 적립(데려온 회원 구매분)이 확정돼요.</p>
      </Card>
      {open && <OrderModal o={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} />}
    </div>
  );
}

function OrderModal({ o, onClose, onDone }: { o: Row; onClose: () => void; onDone: () => void }) {
  const [ext, setExt] = useState(o.externalOrderNo ?? "");
  const [courier, setCourier] = useState(o.courier ?? "");
  const [tracking, setTracking] = useState(o.trackingNo ?? "");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const next = NEXT[o.status];
  const run = async (action: string) => {
    if (action === "CANCEL" && !confirm(`${["SHIPPING", "DELIVERED", "CONFIRMED"].includes(o.status) ? "반품" : "취소"} 처리할까요? 카드 결제는 시드페이로 취소되고, 포인트 환급·수익 회수가 함께 처리돼요.`)) return;
    setBusy(true);
    setErr("");
    try {
      await api("orders", { method: "PATCH", body: { id: o.id, action, externalOrderNo: ext, courier, trackingNo: tracking, reason: "관리자 처리" } });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`주문 ${o.orderNumber}`} onClose={onClose} wide>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1 text-sm text-gray-800">
          <p><b>{o.statusLabel}</b> · {o.isGroup ? GROUP_ORDER_LABEL + (o.groupShop ? ` (${o.groupShop})` : "") : MALL_ENTRY_LABEL[o.entryType]} · {o.payMethod ?? "-"}{o.pgTid ? ` · TID ${o.pgTid}` : ""}</p>
          <p>{o.receiverName} · {o.receiverPhone}</p>
          <p className="text-gray-600">({o.zipCode}) {o.address1} {o.address2}</p>
          {o.memo && <p className="whitespace-pre-line text-xs text-gray-500">{o.memo}</p>}
          <ul className="mt-3 space-y-1 rounded-xl bg-gray-50 p-3">
            {o.items.map((i) => <li key={i.id} className="flex justify-between gap-2"><span className="truncate">{i.productName}{i.optionLabel ? ` / ${i.optionLabel}` : ""} × {i.quantity}</span><span>{won(i.lineAmount)}</span></li>)}
          </ul>
          <div className="mt-2 space-y-0.5 text-xs text-gray-600">
            <p>정상가 {won(o.listAmount)} · 할인 {o.discountRate}% -{won(o.discountAmount)}</p>
            <p>상품금액 {won(o.itemAmount)} · 배송비 {won(o.shippingFee)} · 포인트 -{o.pointUsed.toLocaleString()}P</p>
            <p className="text-sm font-bold text-gray-900">결제 {won(o.finalAmount)}</p>
          </div>
        </div>
        <div className="space-y-3">
          <Field label="본사 주문번호"><input className={inputCls} value={ext} onChange={(e) => setExt(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="택배사"><input className={inputCls} value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="CJ대한통운" /></Field>
            <Field label="송장번호"><input className={inputCls} value={tracking} onChange={(e) => setTracking(e.target.value)} /></Field>
          </div>
          <ErrorNote error={err} />
          <div className="flex flex-wrap gap-2">
            {next && <Btn onClick={() => run(next.to)} disabled={busy}>{next.label}</Btn>}
            {o.status === "PAID" && <Btn variant="ghost" onClick={() => run("CONFIRMED")} disabled={busy}>바로 구매 확정</Btn>}
            {!["CANCELLED", "RETURNED"].includes(o.status) && <Btn variant="danger" onClick={() => run("CANCEL")} disabled={busy}>{["SHIPPING", "DELIVERED", "CONFIRMED"].includes(o.status) ? "반품 처리" : "주문 취소"}</Btn>}
          </div>
        </div>
      </div>
    </Modal>
  );
}
