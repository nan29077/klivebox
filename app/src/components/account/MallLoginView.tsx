"use client";

// 몰 로그인 화면 (2026-11-22 확정)
//  - 소셜(카카오·네이버) 로그인 없음. 이메일·비밀번호로만 로그인한다.
//  - 처음이면: 구매자는 쿠폰·추천 코드로 가입 / 인플루언서·바이어(브랜드사)는 계정 가입 신청
//  - 테스트 계정 버튼: 오픈 전이라 실서버에도 나온다. 클릭하면 그 테스트 계정으로 바로 로그인. 최고관리자 스위치로 끈다.
import { markMallContext } from "@/lib/mallContext";
import { useState } from "react";
import Link from "next/link";
import { signIn, signOut, getSession } from "next-auth/react";
import { Loader2 } from "lucide-react";
import type { TestAccountView } from "@/lib/testLogin";
import { AGENCY_MODE, BRAND_ACCOUNTS_ENABLED, BRAND_LABEL, DISTRIBUTOR_LABEL, SELLER_SERVICE_NAME } from "@/lib/accountLabels";

// K 라이브 박스·K 브랜드몰(2026-11-23): K 브랜드몰에는 캡틴(인플루언서)·크루(구매자)만 로그인. 관리자·총판·파트너는 K 라이브 박스에서
// 2026-11-24: K 브랜드몰 모두 캡틴·크루만 로그인한다
const LIMITED = true;

// 몰에서 로그인하면 몰 안에 머문다(2026-11-24 사이트 분리 — 본 사이트와 몰은 별도 도메인)
//  - 캡틴(셀러) → 관리자 대시보드(/seller/mall) / 크루 → 몰 홈
// 캡틴(SELLER)은 로그인하면 관리자 대시보드로, 크루는 몰로 간다
const mallHomeOf = (role: string) => (role === "SELLER" ? "/seller/mall" : "/mall");
const input = "h-12 w-full rounded-xl border border-gray-300 bg-white px-4 text-[15px] text-gray-900 outline-none focus:border-[#0050c8] focus:ring-2 focus:ring-[#0050c8]/15";

export default function MallLoginView({
  callbackUrl,
  explicitCallback,
  mallName,
  middleLabel,
  tests,
  testNotice = null,
}: {
  callbackUrl: string;
  explicitCallback: boolean;
  mallName: string;
  middleLabel: string;
  tests: (TestAccountView & { roleLabel?: string })[];
  testNotice?: string | null;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");

  // 로그인 뒤 이동: 돌아갈 주소가 있으면 거기로, 없으면 계정 유형별 내 화면(구매자는 몰)
  // 가입 신청(인플루언서·바이어)이 승인 대기·반려 상태면 신청 화면으로
  const applyPending = async () => {
    try {
      const r = await fetch("/api/account/apply", { cache: "no-store" });
      const d = await r.json().catch(() => null);
      return Boolean(r.ok && d?.application && d.application.status !== "APPROVED" && !d.existingRole);
    } catch {
      return false;
    }
  };
  const goAfterLogin = async () => {
    markMallContext(); // 몰에서 로그인한 계정 — 관리 화면에서도 폐쇄몰을 벗어나지 않게
    if (explicitCallback) return void (window.location.href = callbackUrl);
    const s = await getSession();
    const role = (s?.user as { role?: string } | undefined)?.role ?? "BUYER";
    if (role === "BUYER" && (await applyPending())) return void (window.location.href = "/mall/apply");
    window.location.href = mallHomeOf(role);
  };

  /** K 브랜드몰 로그인 대상이 아니면 로그아웃하고 K 라이브 박스 로그인으로 안내 */
  const outOfScope = async () => {
    if (!LIMITED) return false;
    try {
      const r = await fetch("/api/mall/login-check", { cache: "no-store" });
      const d = await r.json();
      if (d?.allowed !== false) return false;
    } catch {
      return false;
    }
    await signOut({ redirect: false });
    setBusy(null);
    setErr(AGENCY_MODE ? `${mallName}에는 셀러·크루(구매자) 계정만 로그인해요. 관리자${BRAND_ACCOUNTS_ENABLED ? `·${BRAND_LABEL}` : ""} 계정은 ${SELLER_SERVICE_NAME}에서 로그인해 주세요.` : `${mallName}에는 셀러·크루(구매자) 계정만 로그인해요. 관리자·${DISTRIBUTOR_LABEL}·${middleLabel}${BRAND_ACCOUNTS_ENABLED ? `·${BRAND_LABEL}` : ""} 계정은 ${SELLER_SERVICE_NAME}에서 로그인해 주세요.`);
    return true;
  };

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (!email.trim() || !password) return setErr("이메일과 비밀번호를 입력해 주세요.");
    setBusy("login");
    const r = await signIn("credentials", { email: email.trim(), password, redirect: false });
    if (!r || r.error) {
      setBusy(null);
      // 로그인 잠금 안내 (2026-11-26)
      const lock = await fetch("/api/auth/check-seller-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      })
        .then((x) => x.json())
        .catch(() => null);
      if (lock?.locked) return setErr(lock.message || "로그인에 여러 번 실패해 잠시 로그인할 수 없어요. 10분 뒤에 다시 시도해 주세요.");
      return setErr(
        r?.error?.includes("SELLER_NOT_APPROVED") ? "승인 대기 중인 계정이에요. 승인 후 로그인할 수 있어요." : "이메일 또는 비밀번호가 맞지 않아요.",
      );
    }
    if (await outOfScope()) return;
    await goAfterLogin();
  };

  const testLogin = async (t: TestAccountView) => {
    setErr("");
    setBusy(t.userId);
    const r = await signIn("test-login", { userId: t.userId, redirect: false });
    if (!r || r.error) {
      setErr("테스트 계정으로 로그인하지 못했어요.");
      return setBusy(null);
    }
    markMallContext();
    if (t.role === "BUYER") return void (window.location.href = (await applyPending()) ? "/mall/apply" : "/mall");
    window.location.href = mallHomeOf(t.role);
  };

  const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");

  return (
    <div className="mx-auto max-w-md">
      <div className="text-center">
        <p className="text-xs font-bold tracking-[0.2em] text-[#0050c8]">MEMBERS ONLY</p>
        <h1 className="mt-1 text-2xl font-extrabold text-gray-900">{mallName} 로그인</h1>
        <p className="mt-1 text-sm text-gray-600">초대받은 회원만 이용하는 폐쇄몰이에요.</p>
      </div>

      <form onSubmit={login} className="mt-6 space-y-3 rounded-2xl border border-gray-200 bg-white p-5 md:p-6" aria-label="이메일 로그인">
        <label className="block text-sm font-semibold text-gray-800">
          이메일
          <input className={`${input} mt-1.5`} type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="example@email.com" name="email" />
        </label>
        <label className="block text-sm font-semibold text-gray-800">
          비밀번호
          <input className={`${input} mt-1.5`} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="비밀번호" name="password" />
        </label>
        {err && <p className="text-sm font-medium text-[#c2185b]" role="alert">{err}</p>}
        <button type="submit" disabled={!!busy} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0050c8] text-[15px] font-bold text-white disabled:opacity-60" data-testid="email-login">
          {busy === "login" && <Loader2 className="h-4 w-4 animate-spin" />}
          로그인
        </button>
        <div className="flex justify-center gap-4 pt-1 text-xs text-gray-500">
          {/* 아이디·비밀번호 찾기, 최고관리자(OTP)·브랜드 로그인은 기본 로그인 화면에서 */}
          <Link href="/auth/login" className="hover:text-gray-800">아이디·비밀번호 찾기</Link>
          <span aria-hidden>·</span>
          <Link href="/auth/login" className="hover:text-gray-800">{LIMITED ? `관리자는 ${SELLER_SERVICE_NAME}에서 로그인` : "관리자 로그인"}</Link>
        </div>
      </form>

      <div className="mt-4 rounded-2xl border border-gray-200 bg-white p-5 md:p-6">
        <h2 className="text-[15px] font-bold text-gray-900">처음이세요?</h2>
        <div className="mt-3 rounded-xl bg-[#eef4ff] p-4">
          <label htmlFor="ml-code" className="text-sm font-semibold text-gray-900">구매자 · 쿠폰·추천 코드로 가입</label>
          <p className="mt-0.5 text-xs text-gray-600">셀러에게 받은 쿠폰·추천 코드가 있어야 가입할 수 있어요.</p>
          <div className="mt-2 flex gap-2">
            <input id="ml-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="예) GLOW2026" className="h-11 min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 text-sm uppercase" />
            <Link href={`/mall/signup?mode=buyer${cleanCode ? `&code=${encodeURIComponent(cleanCode)}` : ""}`} className="flex h-11 items-center rounded-lg bg-[#0050c8] px-4 text-sm font-bold text-white" data-testid="go-buyer-signup">
              가입하기
            </Link>
          </div>
        </div>
        <Link href="/mall/signup?mode=account" className="mt-3 flex h-12 w-full items-center justify-center rounded-xl bg-[#e2457a] text-[15px] font-bold text-white shadow-sm transition-colors hover:bg-[#cc356a]" data-testid="go-account-signup">
          {BRAND_ACCOUNTS_ENABLED ? `셀러 · ${BRAND_LABEL} 가입 신청` : "셀러 가입 신청"}
        </Link>
      </div>

      {tests.length === 0 && testNotice && (
        <section className="mt-4 rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-5" aria-labelledby="ml-test-off" data-testid="test-login-off">
          <h2 id="ml-test-off" className="text-sm font-bold text-gray-900">테스트 계정으로 로그인 해 보기</h2>
          <p className="mt-0.5 text-xs text-gray-600">오픈 전 테스트용이에요</p>
          <div className="mt-3 grid grid-cols-2 gap-2" aria-hidden>
            {(LIMITED ? ["셀러", "크루(구매자)", "승인 대기"] : [DISTRIBUTOR_LABEL, middleLabel, BRAND_LABEL, "인플루언서", "셀러", "구매자 (쿠폰 가입)", "승인 대기"]).map((l) => (
              <span key={l} className="rounded-xl border border-gray-200 bg-white/60 px-3 py-2.5 text-sm font-semibold text-gray-400">테스트 {l}</span>
            ))}
          </div>
          <p className="mt-3 rounded-lg bg-white px-3 py-2 text-xs leading-relaxed text-amber-800" role="status">지금은 쓸 수 없어요 · {testNotice}</p>
        </section>
      )}

      {tests.length > 0 && (
        <section className="mt-4 rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-5" aria-labelledby="ml-test">
          <h2 id="ml-test" className="text-sm font-bold text-gray-900">테스트 계정으로 로그인 해 보기</h2>
          <p className="mt-0.5 text-xs text-gray-600">오픈 전 테스트용 · 누르면 그 계정으로 바로 로그인돼요 · 테스트 계정 주문은 수익·정산이 생기지 않아요</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {tests.map((t) => (
              <button key={t.userId} type="button" onClick={() => testLogin(t)} disabled={!!busy} className="rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-left text-sm font-semibold text-gray-800 hover:border-[#0050c8] disabled:opacity-60" data-testid="test-login">
                <span className="block">{t.label}</span>
                <span className="block text-[11px] font-normal text-gray-500">{t.roleLabel ?? ""}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
