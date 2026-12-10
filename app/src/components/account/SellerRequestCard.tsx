"use client";

// 인플루언서 → 셀러 신청 카드 (2026-11-23). 인플루언서 계정에만 보인다.
import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";

type St = { influencer: boolean; status: "NONE" | "PENDING" | "APPROVED"; requestedAt?: string | null };

export default function SellerRequestCard({ serviceName }: { serviceName: string }) {
  const { update } = useSession();
  const [st, setSt] = useState<St | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/account/seller-request", { cache: "no-store" });
    if (r.ok) setSt(await r.json());
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (!st?.influencer) return null;

  const request = async () => {
    setBusy(true);
    setMsg("");
    const r = await fetch("/api/account/seller-request", { method: "POST" });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg(d.error || "신청하지 못했어요.");
    await load();
  };
  const openSeller = async () => {
    await update({ refreshRole: true });
    window.location.href = "/seller";
  };

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-5" data-testid="seller-request-card">
      <h2 className="text-base font-bold text-gray-900">{serviceName} 셀러 신청</h2>
      {st.status === "NONE" && (
        <>
          <p className="mt-1 text-sm text-gray-600">셀러로 승인되면 같은 아이디로 라이브 방송·셀러샵 운영을 함께 할 수 있어요. 쿠폰·추천 코드와 지금까지의 구매자·수익은 그대로 이어져요.</p>
          <button onClick={request} disabled={busy} className="mt-3 h-11 rounded-xl bg-[#0050c8] px-5 text-sm font-bold text-white disabled:opacity-60" data-testid="seller-request-submit">
            셀러 신청하기
          </button>
        </>
      )}
      {st.status === "PENDING" && (
        <p className="mt-1 text-sm text-gray-600" data-testid="seller-request-pending">
          셀러 신청이 접수됐어요 · 승인 대기 중{st.requestedAt ? ` (${new Date(st.requestedAt).toLocaleDateString("ko-KR")})` : ""}
        </p>
      )}
      {st.status === "APPROVED" && (
        <>
          <p className="mt-1 text-sm text-gray-600">셀러로 승인됐어요. 셀러 메뉴를 쓸 수 있어요.</p>
          <button onClick={openSeller} className="mt-3 h-11 rounded-xl border border-gray-300 px-5 text-sm font-bold text-gray-800" data-testid="seller-request-open">
            셀러 화면 열기
          </button>
        </>
      )}
      {msg && <p className="mt-2 text-sm text-[#c2185b]" role="alert">{msg}</p>}
    </section>
  );
}
