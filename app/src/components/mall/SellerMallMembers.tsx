"use client";
// 셀러 → 내가 데려온 몰 회원 목록 · 회원가 해제/복구
// 초대 링크·쿠폰이 원치 않는 사람에게 퍼져 가입했다면 그 회원의 회원가를 해제할 수 있다(언제든 복구).
import { useCallback, useEffect, useState } from "react";
import { Loader2, UserX } from "lucide-react";

type Member = {
  userId: string;
  name: string;
  phone: string | null;
  code: { code: string; name: string } | null;
  joinedAt: string;
  benefitRevokedAt: string | null;
  revokedByOther?: boolean;
  benefitRevokeReason: string | null;
};
type Data = { demo?: boolean; total: number; page: number; take: number; members: Member[] };

const day = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", year: "2-digit", month: "numeric", day: "numeric" });

export default function SellerMallMembers({ ready }: { ready: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/seller/mall/members?page=${page}`, { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "불러오지 못했어요.");
      setData(d);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [page]);
  useEffect(() => {
    if (ready) load();
  }, [ready, load]);
  if (!ready) return null;

  const act = async (m: Member, action: "revoke" | "restore") => {
    let reason = "";
    if (action === "revoke") {
      const v = window.prompt(`${m.name}님의 회원가를 해제할까요?\n해제하면 정상가로 구매하고 내 적립도 생기지 않아요. (언제든 복구 가능)\n\n사유(선택):`, "");
      if (v === null) return;
      reason = v;
    } else if (!window.confirm(`${m.name}님의 회원가를 다시 적용할까요?`)) return;
    setBusy(m.userId);
    try {
      const r = await fetch("/api/seller/mall/members", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: m.userId, action, reason }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "바꾸지 못했어요.");
      await load();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-base font-bold text-gray-900">
          <UserX className="h-4 w-4 text-gray-500" /> 내가 데려온 회원 {data ? `${data.total.toLocaleString("ko-KR")}명` : ""}
        </h2>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-gray-500">
        내 쿠폰·코드나 1인 전용 초대로 등록한 회원이에요. 모르는 사람이 링크를 받아 등록했다면 &lsquo;회원가 해제&rsquo;를 눌러 주세요. 해제한 회원은 정상가로 구매하고 내 적립도 생기지 않아요.
      </p>
      {error && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
      {!data && !error && (
        <p className="mt-4 flex items-center gap-2 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" /> 불러오는 중…
        </p>
      )}
      {data && data.members.length === 0 && <p className="mt-4 rounded-xl bg-gray-50 p-6 text-center text-sm text-gray-500">{data.demo ? "미리보기에서는 회원 목록이 비어 있어요." : "아직 등록한 회원이 없어요."}</p>}
      {data && data.members.length > 0 && (
        <ul className="mt-3 divide-y divide-gray-100">
          {data.members.map((m) => (
            <li key={m.userId} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-gray-900">
                  {m.name}
                  {m.benefitRevokedAt && <span className="ml-1.5 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-600">회원가 해제</span>}
                </p>
                <p className="text-[11px] text-gray-500">
                  {[m.phone, m.code ? `${m.code.name}(${m.code.code})` : "1인 초대", `${day(m.joinedAt)} 등록`].filter(Boolean).join(" · ")}
                  {m.benefitRevokedAt && m.benefitRevokeReason ? ` · 사유: ${m.benefitRevokeReason}` : ""}
                </p>
              </div>
              {m.revokedByOther ? (
                <span className="shrink-0 rounded-lg bg-gray-50 px-2.5 py-1.5 text-[11px] font-semibold text-gray-500">관리자 해제</span>
              ) : (
              <button
                type="button"
                disabled={busy === m.userId}
                onClick={() => act(m, m.benefitRevokedAt ? "restore" : "revoke")}
                className={"shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50 " + (m.benefitRevokedAt ? "border-gray-200 text-gray-700" : "border-rose-200 text-rose-600")}
              >
                {m.benefitRevokedAt ? "회원가 복구" : "회원가 해제"}
              </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {data && data.total > data.take && (
        <div className="mt-3 flex justify-center gap-2 text-xs">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-gray-200 px-3 py-1.5 disabled:opacity-40">
            이전
          </button>
          <span className="py-1.5 text-gray-500">
            {page} / {Math.ceil(data.total / data.take)}
          </span>
          <button type="button" disabled={page >= Math.ceil(data.total / data.take)} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-gray-200 px-3 py-1.5 disabled:opacity-40">
            다음
          </button>
        </div>
      )}
    </section>
  );
}
