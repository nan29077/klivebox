"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAppDialog } from "@/components/shared/AppDialog";
import { formatPrice, fmtDateTime } from "@/lib/format";

export type PaymentReviewRow = {
  id: string; orderNumber: string; buyer: string; seller: string; amount: number;
  provider: string | null; pgTid: string | null; createdAt: string; reason: string | null;
};

const PROVIDER_LABEL: Record<string, string> = { seedpay: "카드(시드페이)", smartropay: "간편결제(스마트로)", ongi: "간편계좌(온기)", aron: "해외결제(아론)" };

/** 결제가 됐는지 확인하지 못한 주문. 없으면 아무것도 보이지 않는다. */
export default function PaymentReviewPanel({ rows }: { rows: PaymentReviewRow[] }) {
  const router = useRouter();
  const { appAlert, appConfirm } = useAppDialog();
  const [busy, setBusy] = useState<string | null>(null);
  if (!rows.length) return null;

  async function resolve(row: PaymentReviewRow, action: "paid" | "cancel") {
    const question = action === "paid"
      ? `결제사 화면에서 ${formatPrice(row.amount)} 결제를 확인하셨나요? 주문 ${row.orderNumber}을 결제 완료로 바꾸고 셀러와 구매자에게 알립니다.`
      : `결제되지 않았거나 이미 환불한 것을 확인하셨나요? 주문 ${row.orderNumber}을 취소하고 재고와 쿠폰을 되돌립니다.`;
    if (busy || !await appConfirm(question)) return;
    setBusy(row.id);
    try {
      const response = await fetch(`/api/admin/payment-review/${row.id}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }),
      });
      if (!response.ok) await appAlert((await response.json().catch(() => ({}))).error || "처리하지 못했어요. 다시 시도해 주세요.");
      router.refresh();
    } catch {
      await appAlert("처리 결과를 확인하지 못했어요. 새로고침해 주세요.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section id="payment-review" data-testid="payment-review" className="mb-5 rounded-2xl border border-red-200 bg-red-50 p-4">
      <h2 className="text-base font-bold text-red-800">결제 확인이 필요한 주문 {rows.length}건</h2>
      <p className="mt-1 text-sm leading-relaxed text-gray-700">
        결제가 됐는지 확인하지 못해 재고를 잡아 둔 주문이에요. 결제사 관리자 화면에서 거래번호로 확인한 뒤 정리해 주세요.
      </p>
      <ul className="mt-3 space-y-2">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-col gap-3 rounded-xl bg-white p-3 text-sm text-gray-800 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0 space-y-0.5">
              <p className="break-all font-semibold">{row.orderNumber} · {formatPrice(row.amount)}</p>
              <p className="break-words">{row.buyer} · {row.seller} · {fmtDateTime(row.createdAt)}</p>
              <p className="break-all text-xs text-gray-600">{PROVIDER_LABEL[row.provider ?? ""] ?? row.provider ?? "결제사"} 거래번호 {row.pgTid}</p>
              {row.reason && <p className="break-words text-xs text-gray-600">{row.reason}</p>}
            </div>
            <div className="flex shrink-0 gap-2">
              <button type="button" disabled={!!busy} onClick={() => resolve(row, "cancel")}
                className="min-h-10 flex-1 rounded-lg border border-gray-300 bg-white px-3 font-semibold text-gray-800 disabled:opacity-50">결제 안 됨 · 취소</button>
              <button type="button" disabled={!!busy} onClick={() => resolve(row, "paid")}
                className="min-h-10 flex-1 rounded-lg bg-brand-700 px-3 font-semibold text-white disabled:opacity-50">결제됨 · 완료 처리</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
