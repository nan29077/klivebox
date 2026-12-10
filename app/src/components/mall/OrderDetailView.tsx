"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { won } from "@/lib/mall/format";
import type { MallOrderView } from "@/lib/mall/orderView";
import { StatusChip } from "./MyView";

const STEPS = ["PAID", "PREPARING", "SHIPPING", "DELIVERED", "CONFIRMED"];
const STEP_LABEL = ["결제 완료", "상품 준비", "배송중", "배송 완료", "구매 확정"];

export default function OrderDetailView({ productHref, groupOrderPath, initial, justPaid, payFail }: { productHref?: string; groupOrderPath?:string; initial: MallOrderView; justPaid: boolean; payFail: string | null }) {
  const router = useRouter();
  const [o, setO] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [cs, setCs] = useState<{ type: string; content: string } | null>(null);
  const [csDone, setCsDone] = useState(false);
  const step = STEPS.indexOf(o.status);

  const act = async (action: "cancel" | "confirm" | "test-pay") => {
    if (action === "cancel" && !confirm("주문을 취소할까요? 사용한 포인트는 돌려드려요.")) return;
    if (action === "confirm" && !confirm("구매를 확정할까요? 확정 후에는 고객센터로 반품을 요청해야 해요.")) return;
    setBusy(true);
    setMsg("");
    const r = await fetch(groupOrderPath || `/api/mall/orders/${o.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, reason: "고객 요청" }) });
    const d = await r.json();
    setBusy(false);
    if (!r.ok) return setMsg(d.error || "처리하지 못했어요.");
    setO(d.order);
    router.refresh();
  };
  const sendCs = async () => {
    if (!cs) return;
    setBusy(true);
    const r = await fetch(groupOrderPath || `/api/mall/orders/${o.id}/cs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: cs.type, content: cs.content }) });
    const d = await r.json();
    setBusy(false);
    if (!r.ok) return setMsg(d.error || "요청하지 못했어요.");
    setCs(null);
    setCsDone(true);
  };

  return (
    <div className="mx-auto max-w-2xl">
      {justPaid && step >= 0 && (
        <div className="mb-5 flex items-center gap-3 rounded-2xl bg-[#eff5ff] p-4">
          <CheckCircle2 className="h-6 w-6 shrink-0 text-[#0050c8]" />
          <div>
            <p className="font-bold text-gray-900">주문이 완료됐어요</p>
            <p className="text-sm text-gray-600">본사에서 상품을 준비해 보내 드려요.</p>
          </div>
        </div>
      )}
      {payFail && <p className="mb-4 rounded-xl bg-[#fff0f2] px-4 py-3 text-sm font-semibold text-[#c2185b]">결제가 완료되지 않았어요: {payFail}</p>}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs text-gray-500">{new Date(o.createdAt).toLocaleString("ko-KR")}</p>
          <p className="text-sm font-semibold text-gray-900">주문번호 {o.orderNumber}</p>
        </div>
        <StatusChip status={o.status} label={o.statusLabel} />
      </div>

      {step >= 0 && (
        <ol className="mt-5 grid grid-cols-5 gap-1 text-center text-[11px]">
          {STEP_LABEL.map((l, i) => (
            <li key={l}>
              <div className={`h-1.5 rounded-full ${i <= step ? "bg-[#0050c8]" : "bg-gray-200"}`} />
              <p className={`mt-1.5 ${i <= step ? "font-semibold text-[#0050c8]" : "text-gray-400"}`}>{l}</p>
            </li>
          ))}
        </ol>
      )}
      {o.trackingNo && (
        <p className="mt-4 rounded-xl bg-gray-50 px-4 py-3 text-sm">택배 {o.courier ?? ""} · 송장 <b>{o.trackingNo}</b></p>
      )}

      <section className="mt-6">
        <h2 className="mb-2 text-sm font-bold">주문 상품</h2>
        <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-100">
          {o.items.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <Link href={productHref ? productHref + "?product=" + encodeURIComponent(i.productId) : `/mall/products/${i.productId}`} className="min-w-0">
                <p className="truncate">{i.productName}</p>
                <p className="text-xs text-gray-500">{i.optionLabel ? `${i.optionLabel} · ` : ""}{i.quantity}개 · {won(i.unitPrice)}</p>
              </Link>
              <span className="font-semibold">{won(i.lineAmount)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-6 rounded-2xl bg-gray-50 p-5 text-sm">
        <Line label="상품 정상가" value={won(o.listAmount)} />
        {o.discountAmount > 0 && <Line label={`회원 할인 (${o.discountRate}%)`} value={`-${won(o.discountAmount)}`} accent />}
        <Line label="배송비" value={o.shippingFee ? won(o.shippingFee) : "무료"} />
        {o.pointUsed > 0 && <Line label="포인트 사용" value={`-${o.pointUsed.toLocaleString()}P`} accent />}
        <div className="mt-2 flex justify-between border-t border-gray-200 pt-3 font-bold">
          <span>결제 금액</span>
          <span className="text-[#0050c8]">{won(o.finalAmount)}</span>
        </div>
      </section>

      <section className="mt-6 text-sm">
        <h2 className="mb-2 font-bold">배송지</h2>
        <p>{o.receiverName} · {o.receiverPhone}</p>
        <p className="text-gray-600">{o.zipCode ? `(${o.zipCode}) ` : ""}{o.address1} {o.address2}</p>
        {o.memo && <p className="mt-1 whitespace-pre-line text-xs text-gray-500">{o.memo}</p>}
      </section>

      {msg && <p className="mt-5 text-sm font-semibold text-[#c2185b]">{msg}</p>}
      <div className="mt-6 grid gap-2 sm:grid-cols-2">
        {o.approvalPending && <p role="status">결제 결과를 확인하고 있습니다. 잠시 후 새로고침해 주세요. 계속 확인 중이면 고객센터에 문의해 주세요.</p>}
        {!o.approvalPending && (o.status === "PENDING" || o.status === "PAID") && (
          <button onClick={() => act("cancel")} disabled={busy} className="h-12 rounded-xl border border-gray-200 text-sm font-semibold text-gray-700">주문 취소</button>
        )}
        {o.status === "PENDING" && !o.approvalPending && process.env.NODE_ENV === "development" && <button className="kg-primary" disabled={busy} onClick={() => act("test-pay")}>테스트 결제하기</button>}
        {o.status === "PENDING" && !o.approvalPending && process.env.NODE_ENV !== "development" && (
          <a href={groupOrderPath || `/api/mall/pay/launch?orderId=${o.id}&full=1`} className="h-12 rounded-xl bg-[#0050c8] text-center text-sm font-bold leading-[48px] text-white">결제하기</a>
        )}
        {(o.status === "SHIPPING" || o.status === "DELIVERED") && (
          <button onClick={() => act("confirm")} disabled={busy} className="h-12 rounded-xl bg-[#0050c8] text-sm font-bold text-white">구매 확정</button>
        )}
        {["PREPARING", "SHIPPING", "DELIVERED", "CONFIRMED"].includes(o.status) && (
          <button onClick={() => setCs({ type: o.status === "PREPARING" ? "CANCEL" : "RETURN", content: "" })} className="h-12 rounded-xl border border-gray-200 text-sm font-semibold text-gray-700">취소·반품·교환 요청</button>
        )}
        <button onClick={() => setCs({ type: "INQUIRY", content: "" })} className="h-12 rounded-xl border border-gray-200 text-sm font-semibold text-gray-700">이 주문 문의하기</button>
      </div>
      {csDone && <p className="mt-3 rounded-xl bg-[#eff5ff] px-4 py-3 text-sm text-gray-800">요청을 접수했어요. 처리 결과는 마이페이지 &gt; 문의·요청에서 볼 수 있어요.</p>}

      {cs && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 sm:rounded-3xl">
            <p className="text-base font-bold">요청하기</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[["CANCEL", "취소"], ["RETURN", "반품"], ["EXCHANGE", "교환"], ["INQUIRY", "문의"]].map(([k, l]) => (
                <button key={k} onClick={() => setCs({ ...cs, type: k })} className={`rounded-full px-3 py-1.5 text-sm ${cs.type === k ? "bg-[#0050c8] font-bold text-white" : "bg-gray-100 text-gray-700"}`}>{l}</button>
              ))}
            </div>
            <textarea value={cs.content} onChange={(e) => setCs({ ...cs, content: e.target.value })} rows={5} maxLength={2000} placeholder="사유와 상품 상태를 적어 주세요. K 라이브 박스가 접수해 본사에 전달해요." className="mt-3 w-full rounded-xl border border-gray-200 p-3 text-sm outline-none focus:border-[#0050c8]" />
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button onClick={() => setCs(null)} className="h-11 rounded-xl border border-gray-200 text-sm font-semibold">닫기</button>
              <button onClick={sendCs} disabled={busy || cs.content.trim().length < 5} className="h-11 rounded-xl bg-[#0050c8] text-sm font-bold text-white disabled:bg-gray-300">접수하기</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Line({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="mb-1.5 flex justify-between">
      <span className="text-gray-600">{label}</span>
      <span className={accent ? "font-semibold text-[#c2185b]" : ""}>{value}</span>
    </div>
  );
}
