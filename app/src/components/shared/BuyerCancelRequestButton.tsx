"use client";

// 구매자 주문 상세의 [취소 요청]/[반품 요청] 버튼 (2026-12-07 점검 보완)
// 주문 상태는 바꾸지 않고 셀러·최고관리자에게 알림만 보낸다(api/orders/[id]/buyer-cancel-request).
import { useState } from "react";

export default function BuyerCancelRequestButton({ orderId, kind }: { orderId: string; kind: "취소" | "반품" }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");

  async function submit() {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/buyer-cancel-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "요청을 보내지 못했어요.");
      setDone(true);
    } catch (e: any) {
      setErr(e?.message || "요청을 보내지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="bg-white rounded-xl border border-gray-100 p-4">
        <p className="text-sm font-semibold text-gray-900">{kind} 요청을 보냈어요</p>
        <p className="text-[11px] text-gray-500 mt-1">판매자가 확인한 뒤 결제취소를 진행하면 이 화면에 표시돼요.</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-4">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="w-full text-sm font-medium text-gray-700 border border-gray-200 rounded-lg py-2.5 hover:bg-gray-50">
          {kind} 요청
        </button>
      ) : (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-gray-900">{kind} 요청</p>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value.slice(0, 200))}
            rows={3}
            placeholder="사유를 적어 주세요 (선택, 200자까지)"
            className="w-full text-sm border border-gray-200 rounded-lg p-2.5 focus:outline-none focus:border-gray-400"
          />
          {err && <p className="text-[11px] text-red-500">{err}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => setOpen(false)} className="flex-1 text-sm text-gray-600 border border-gray-200 rounded-lg py-2.5">
              닫기
            </button>
            <button type="button" onClick={submit} disabled={busy} className="flex-1 text-sm font-semibold text-white bg-gray-900 rounded-lg py-2.5 disabled:opacity-50">
              {busy ? "보내는 중…" : "요청 보내기"}
            </button>
          </div>
          <p className="text-[11px] text-gray-400">판매자와 고객센터에 알림이 가고, 확인 후 결제취소가 진행돼요.</p>
        </div>
      )}
    </div>
  );
}
