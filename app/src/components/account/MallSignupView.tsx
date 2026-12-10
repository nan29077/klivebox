"use client";

// 몰 이메일 회원가입 (2026-11-22 확정) — 소셜 가입 없음
//  - 구매자: 쿠폰·추천 코드가 있어야 가입(코드 확인 → 정보 입력 → 가입 → 휴대폰 확인 후 몰 회원 등록)
//  - 인플루언서·바이어(브랜드사): 유형 선택 (총판·파트너는 최고관리자가 직접 생성)(한 줄 설명) → 정보 입력 → 가입과 함께 신청 → 최고관리자 승인 대기
import { markMallContext } from "@/lib/mallContext";
import { useEffect, useState } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { Loader2 } from "lucide-react";
import { AGENCY_MODE, BRAND_ACCOUNTS_ENABLED, BRAND_LABEL, SELLER_UNIFIED } from "@/lib/accountLabels";
import { accountTypes, ApplicationFields, TypePicker, type AccountTypeKey } from "@/components/account/ApplicationFields";

const input = "h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900";
type Mode = "buyer" | "account";
type CodeState = { status: "idle" | "checking" | "ok" | "bad"; shopName?: string; discountRate?: number; error?: string };

export default function MallSignupView({
  initialMode,
  initialCode,
  mallName,
  middleLabel,
  inviteOnlyMessage,
}: {
  initialMode: Mode;
  initialCode: string;
  mallName: string;
  middleLabel: string;
  inviteOnlyMessage: string;
}) {
  const TYPES = accountTypes(mallName, middleLabel);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [code, setCode] = useState(initialCode);
  const [codeSt, setCodeSt] = useState<CodeState>({ status: "idle" });
  const [type, setType] = useState<AccountTypeKey | null>(() => (accountTypes(mallName, middleLabel).length === 1 ? "INFLUENCER" : null));
  // 계정 가입: ?mode=account&code=XXX 로 들어오면 소속 코드(총판·파트너 코드)를 미리 채움
  // 2026-11-24 에이전시 방식: ?mode=account&code=XXX 는 에이전시 코드로 채운다
  const [f, setF] = useState<Record<string, string>>(initialMode === "account" && initialCode ? (AGENCY_MODE ? { agencyCode: initialCode } : { partnerCode: initialCode }) : {});
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));

  const checkCode = async (raw = code) => {
    const c = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    if (!c) return setCodeSt({ status: "bad", error: inviteOnlyMessage });
    setCodeSt({ status: "checking" });
    const r = await fetch(`/api/mall/join?code=${encodeURIComponent(c)}`, { cache: "no-store" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.kind === "INVALID") return setCodeSt({ status: "bad", error: `${d.error || "확인할 수 없는 코드예요."} ${inviteOnlyMessage}` });
    setCode(c);
    setCodeSt({ status: "ok", shopName: d.shopName, discountRate: d.discountRate });
  };
  useEffect(() => {
    if (initialMode === "buyer" && initialCode) checkCode(initialCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (mode === "buyer" && codeSt.status !== "ok") return setErr(inviteOnlyMessage);
    if (mode === "account" && !type) return setErr("가입할 계정 유형을 골라 주세요.");
    if (mode === "account" && SELLER_UNIFIED && type === "INFLUENCER" && !f.occupation) return setErr("하는 일을 골라 주세요.");
    if ((f.password ?? "") !== (f.password2 ?? "")) return setErr("비밀번호가 서로 달라요.");
    setBusy(true);
    const { email, password, password2: _p2, name, phone, partnerCode, ...rest } = f;
    const r = await fetch("/api/mall/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, email, password, name, phone, agree, code: mode === "buyer" ? code : undefined, type, partnerCode, data: rest }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      setBusy(false);
      return setErr(d.error || "가입하지 못했어요.");
    }
    // 가입한 계정으로 바로 로그인 → 다음 단계(구매자: 휴대폰 확인·몰 등록 / 계정: 승인 대기 화면)
    const s = await signIn("credentials", { email: email.trim(), password, redirect: false });
    markMallContext();
    window.location.href = s && !s.error ? d.next : `/mall/login?callbackUrl=${encodeURIComponent(d.next)}`;
  };

  const tab = (m: Mode, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      onClick={() => {
        setMode(m);
        setErr("");
      }}
      className={`h-11 flex-1 rounded-lg text-sm font-bold ${mode === m ? "bg-white text-[#0050c8] shadow-sm" : "text-gray-500"}`}
      data-testid={`mode-${m}`}
    >
      {label}
    </button>
  );

  const showForm = mode === "account" ? !!type : codeSt.status === "ok";

  return (
    <div className="mx-auto max-w-xl">
      <div className="text-center">
        <p className="text-xs font-bold tracking-[0.2em] text-[#0050c8]">SIGN UP</p>
        <h1 className="mt-1 text-2xl font-extrabold text-gray-900">{mallName} 회원가입</h1>
        <p className="mt-1 text-sm text-gray-600">이메일로 가입해요.</p>
      </div>

      <div className="mt-5 flex gap-1 rounded-xl bg-gray-100 p-1" role="tablist">
        {tab("buyer", "구매자 (코드로 가입)")}
        {tab("account", BRAND_ACCOUNTS_ENABLED ? `${SELLER_UNIFIED ? "셀러" : "인플루언서"}·${BRAND_LABEL} 가입 신청` : "셀러 가입 신청")}
      </div>

      <form onSubmit={submit} className="mt-4 space-y-5 rounded-2xl border border-gray-200 bg-white p-5 md:p-6">
        {mode === "buyer" ? (
          <div>
            <label htmlFor="su-code" className="text-sm font-bold text-gray-900">쿠폰·추천 코드 *</label>
            <div className="mt-2 flex gap-2">
              <input
                id="su-code"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  setCodeSt({ status: "idle" });
                }}
                placeholder="예) GLOW2026"
                className={`${input} uppercase`}
              />
              <button type="button" onClick={() => checkCode()} className="h-11 shrink-0 rounded-lg bg-gray-900 px-4 text-sm font-bold text-white" data-testid="check-code">
                {codeSt.status === "checking" ? <Loader2 className="h-4 w-4 animate-spin" /> : "확인"}
              </button>
            </div>
            {codeSt.status === "ok" && (
              <p className="mt-2 rounded-lg bg-[#eef4ff] px-3 py-2 text-sm text-[#0050c8]" data-testid="code-ok">
                <b>{codeSt.shopName}</b> 초대 코드예요 · 가입하면 회원가 {codeSt.discountRate}% 할인
              </p>
            )}
            {codeSt.status === "bad" && (
              <p className="mt-2 rounded-lg bg-[#fff0f2] px-3 py-2 text-sm text-[#c2185b]" role="alert" data-testid="invite-only">
                {codeSt.error}
              </p>
            )}
            {codeSt.status === "idle" && <p className="mt-2 text-xs text-gray-500">{inviteOnlyMessage}</p>}
          </div>
        ) : (
          <TypePicker types={TYPES} value={type} onChange={setType} />
        )}

        {showForm && (
          <>
            <fieldset className="grid gap-3 md:grid-cols-2">
              <legend className="mb-2 text-sm font-bold text-gray-900">로그인 정보</legend>
              <label className="text-xs text-gray-600 md:col-span-2">이메일 (로그인 아이디) *<input className={input} type="email" autoComplete="email" value={f.email ?? ""} onChange={(e) => set("email", e.target.value)} name="email" /></label>
              <label className="text-xs text-gray-600">비밀번호 * (영문·숫자 8자 이상)<input className={input} type="password" autoComplete="new-password" value={f.password ?? ""} onChange={(e) => set("password", e.target.value)} name="password" /></label>
              <label className="text-xs text-gray-600">비밀번호 확인 *<input className={input} type="password" autoComplete="new-password" value={f.password2 ?? ""} onChange={(e) => set("password2", e.target.value)} name="password2" /></label>
              <label className="text-xs text-gray-600">이름 *<input className={input} autoComplete="name" value={f.name ?? ""} onChange={(e) => set("name", e.target.value)} name="name" /></label>
              <label className="text-xs text-gray-600">휴대폰 *<input className={input} inputMode="numeric" autoComplete="tel" placeholder="01012345678" value={f.phone ?? ""} onChange={(e) => set("phone", e.target.value)} name="phone" /></label>
            </fieldset>
            {mode === "account" && type && <ApplicationFields type={type} title={TYPES.find((t) => t.key === type)?.title ?? ""} f={f} set={set} />}
            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#0050c8]" checked={agree} onChange={(e) => setAgree(e.target.checked)} name="agree" />
              <span>
                이용약관과 개인정보(이름·연락처) 수집·이용에 동의해요.
                {mode === "account" ? " 입력한 정보는 가입 심사와 수익 정산에만 써요." : ""}
              </span>
            </label>
            {mode === "buyer" && <p className="text-xs text-gray-500">가입 후 휴대폰 번호를 한 번 확인하면 {mallName} 회원으로 등록돼요. (한 사람당 한 계정)</p>}
            {mode === "account" && <p className="text-xs text-gray-500">가입과 함께 신청이 접수되고, 최고관리자가 승인하면 같은 이메일로 로그인해서 이용할 수 있어요.</p>}
          </>
        )}

        {err && <p className="text-sm font-medium text-[#c2185b]" role="alert">{err}</p>}
        {showForm && (
          <button type="submit" disabled={busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0050c8] text-[15px] font-bold text-white disabled:opacity-60" data-testid="submit-signup">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "buyer" ? "가입하기" : "가입하고 신청하기"}
          </button>
        )}
      </form>

      <p className="mt-4 text-center text-sm text-gray-600">
        이미 회원이에요 · <Link href="/mall/login" className="font-semibold text-[#0050c8]">로그인</Link>
      </p>
    </div>
  );
}
