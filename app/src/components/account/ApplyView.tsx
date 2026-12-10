"use client";

// 가입 신청 화면: 유형 선택 → 기본정보(자동 채움) → 유형별 정보 → 신청 → 승인 대기 / 반려 시 다시 신청
import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { accountTypes, ApplicationFields, TypePicker } from "@/components/account/ApplicationFields";
import { AGENCY_MODE, BRAND_LABEL, DISTRIBUTOR_LABEL, SELLER_UNIFIED } from "@/lib/accountLabels";

type Type = "INFLUENCER" | "BUYER";
type State = {
  ready: boolean;
  existingRole: string | null;
  prefill: { name: string; email: string; phone: string };
  application: null | { type: Type; status: "PENDING" | "APPROVED" | "REJECTED"; name: string; phone: string; email: string | null; partnerCode: string | null; data: Record<string, string>; rejectReason: string | null; submittedAt: string };
};

const HOME: Record<string, string> = { INFLUENCER: "/seller/mall", SELLER: "/seller", NODE: "/node/mall", MIDDLE_ADMIN: "/middle/mall", SUPER_ADMIN: "/admin", BRAND_ADMIN: "/brand/mall" };
const input = "h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900";

export default function ApplyView({ mallName, middleLabel }: { mallName: string; middleLabel: string }) {
  const { update } = useSession();
  const [st, setSt] = useState<State | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [type, setType] = useState<Type | null>(() => (accountTypes(mallName, middleLabel).length === 1 ? "INFLUENCER" : null));
  const [f, setF] = useState<Record<string, string>>({});
  const [agree, setAgree] = useState(false);

  const TYPES = accountTypes(mallName, middleLabel);

  const load = useCallback(async () => {
    const r = await fetch("/api/account/apply", { cache: "no-store" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setErr(d.error || "불러오지 못했어요.");
    setSt(d);
    const a = d.application;
    setF({ name: a?.name ?? d.prefill.name, phone: a?.phone ?? d.prefill.phone, email: a?.email ?? d.prefill.email, partnerCode: a?.partnerCode ?? "", ...(AGENCY_MODE ? { agencyCode: typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("code") ?? "" : "" } : { partnerCode: a?.partnerCode ?? (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("code") ?? "" : "") }), ...(a?.data ?? {}) });
    if (a) setType(a.type);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  // 승인 후 세션 역할을 다시 읽고 내 화면으로 이동
  const goHome = async (roleKey: string) => {
    await update({ refreshRole: true });
    window.location.href = HOME[roleKey] ?? "/";
  };
  const checkApproval = async () => {
    setBusy(true);
    await load();
    setBusy(false);
  };

  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const submit = async () => {
    if (!type) return setErr("가입 유형을 선택해 주세요.");
    if (SELLER_UNIFIED && type === "INFLUENCER" && !f.occupation) return setErr("하는 일을 골라 주세요.");
    setErr("");
    setBusy(true);
    const { name, phone, email, partnerCode, ...rest } = f;
    const r = await fetch("/api/account/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, name, phone, email, partnerCode, agree, data: rest }),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(d.error || "신청하지 못했어요.");
    setEditing(false);
    await load();
  };

  if (!st) return <p className="py-20 text-center text-sm text-gray-500">{err || "불러오는 중…"}</p>;

  const Card = ({ children }: { children: React.ReactNode }) => <div className="mx-auto max-w-2xl rounded-2xl border border-gray-200 bg-white p-6 md:p-8">{children}</div>;

  if (st.existingRole) {
    const label = st.existingRole === "INFLUENCER" ? (SELLER_UNIFIED ? "셀러" : "인플루언서") : st.existingRole === "NODE" ? DISTRIBUTOR_LABEL : st.existingRole === "MIDDLE_ADMIN" ? middleLabel : st.existingRole === "BRAND_ADMIN" ? BRAND_LABEL : st.existingRole === "SELLER" ? "셀러" : "관리자";
    return (
      <Card>
        <h1 className="text-xl font-bold text-gray-900">이미 {label} 계정이에요</h1>
        <p className="mt-2 text-sm text-gray-600">가입 신청 없이 바로 이용할 수 있어요.</p>
        <button onClick={() => goHome(st.existingRole!)} className="mt-5 h-12 w-full rounded-xl bg-[#0050c8] font-bold text-white" data-testid="go-home">내 화면으로 가기</button>
      </Card>
    );
  }
  if (!st.ready) return <Card><p className="text-sm text-gray-600">가입 신청 기능을 준비하고 있어요. 잠시 후 다시 이용해 주세요.</p></Card>;

  const app = st.application;
  if (app && !editing && app.status === "PENDING")
    return (
      <Card>
        <p className="text-xs font-bold tracking-[0.2em] text-[#0050c8]">APPLICATION RECEIVED</p>
        <h1 className="mt-1 text-xl font-bold text-gray-900">가입 신청이 접수됐어요 · 승인 대기 중</h1>
        <p className="mt-2 text-sm text-gray-600">최고관리자가 확인한 뒤 승인하면 바로 이용할 수 있어요. 승인 전에는 이 화면만 보여요.</p>
        <dl className="mt-5 grid grid-cols-[90px_1fr] gap-y-2 rounded-xl bg-gray-50 p-4 text-sm">
          <dt className="text-gray-500">유형</dt><dd className="font-semibold text-gray-900">{TYPES.find((t) => t.key === app.type)?.title}</dd>
          <dt className="text-gray-500">이름</dt><dd className="text-gray-900">{app.name}</dd>
          <dt className="text-gray-500">신청일</dt><dd className="text-gray-900">{new Date(app.submittedAt).toLocaleString("ko-KR")}</dd>
        </dl>
        <button onClick={checkApproval} disabled={busy} className="mt-5 h-12 w-full rounded-xl border border-gray-300 font-semibold text-gray-800 disabled:opacity-60" data-testid="check-approval">승인됐는지 확인하기</button>
      </Card>
    );
  if (app && !editing && app.status === "APPROVED")
    return (
      <Card>
        <h1 className="text-xl font-bold text-gray-900">승인됐어요 🎉</h1>
        <p className="mt-2 text-sm text-gray-600">{TYPES.find((t) => t.key === app.type)?.title} 계정으로 이용할 수 있어요.</p>
        <button onClick={() => goHome(app.type === "INFLUENCER" ? "INFLUENCER" : "BRAND_ADMIN")} className="mt-5 h-12 w-full rounded-xl bg-[#0050c8] font-bold text-white" data-testid="go-home">내 화면으로 가기</button>
      </Card>
    );

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-gray-900">{mallName} 계정 가입 신청</h1>
        <p className="mt-1 text-sm text-gray-600">유형을 고르고 정보를 입력하면 최고관리자 승인 후 이용할 수 있어요.</p>
      </div>
      {app?.status === "REJECTED" && (
        <div className="rounded-xl border border-[#f5c2cc] bg-[#fff0f2] p-4 text-sm text-[#c2185b]" role="alert" data-testid="reject-reason">
          <b>신청이 반려됐어요.</b> 사유: {app.rejectReason}
          <p className="mt-1 text-xs text-[#c2185b]/80">정보를 고쳐서 다시 신청할 수 있어요.</p>
        </div>
      )}
      <TypePicker types={TYPES} value={type} onChange={setType} />
      {type && (
        <div className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5 md:p-6">
          <fieldset className="grid gap-3 md:grid-cols-3">
            <legend className="mb-2 text-sm font-bold text-gray-900">기본 정보 <span className="font-normal text-gray-500">(로그인 정보로 채웠어요)</span></legend>
            <label className="text-xs text-gray-600">이름 *<input className={input} value={f.name ?? ""} onChange={(e) => set("name", e.target.value)} name="name" /></label>
            <label className="text-xs text-gray-600">휴대폰 *<input className={input} value={f.phone ?? ""} onChange={(e) => set("phone", e.target.value)} inputMode="numeric" name="phone" /></label>
            <label className="text-xs text-gray-600">이메일<input className={input} value={f.email ?? ""} onChange={(e) => set("email", e.target.value)} name="email" /></label>
          </fieldset>
          <ApplicationFields type={type} title={TYPES.find((t) => t.key === type)?.title ?? ""} f={f} set={set} />
          <label className="flex items-start gap-2 text-sm text-gray-700">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#0050c8]" checked={agree} onChange={(e) => setAgree(e.target.checked)} name="agree" />
            <span>이용약관과 개인정보(이름·연락처) 수집·이용에 동의해요. 입력한 정보는 가입 심사와 수익 정산에만 써요.</span>
          </label>
          {err && <p className="text-sm font-medium text-[#c2185b]" role="alert">{err}</p>}
          <button onClick={submit} disabled={busy} className="h-12 w-full rounded-xl bg-[#0050c8] text-[15px] font-bold text-white disabled:opacity-60" data-testid="submit-apply">
            {app?.status === "REJECTED" ? "고쳐서 다시 신청하기" : "가입 신청하기"}
          </button>
        </div>
      )}
      {!type && err && <p className="text-sm font-medium text-[#c2185b]" role="alert">{err}</p>}
    </div>
  );
}
