"use client";

import BrandLogo from "@/components/shared/BrandLogo";
import { roleHome, signedInHome } from "@/lib/roleHome";
import { markMainContext } from "@/lib/mallContext";
import { BrandMark } from "@/components/hq/HqShell";
import "./klivebox-login.css";

import { Icon } from "@/components/shared/Icon";
import { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn, signOut, getSession, getProviders } from "next-auth/react";
import { BUSINESS_GROUP_LABEL, BUYER_LABEL, MALL_NAME, SELLER_SERVICE_NAME } from "@/lib/accountLabels";
import AuthScopeTabs, { AuthAudienceTabs, authScopeHref, initialAudience, parseAuthScope, type AuthScope } from "@/components/auth/AuthScopeTabs";
import { ACCOUNT_SCOPE_ERROR } from "@/lib/authScope";
import { useAppDialog } from "@/components/shared/AppDialog";
import { useSupportEmail } from "@/components/shared/useSupportEmail";

import { parseShopCookie, KLB_SHOP_COOKIE } from "@/lib/shopContext";
import AlreadyLoggedInPanel, {
  useLoggedInOnArrival,
} from "@/components/shared/AlreadyLoggedInPanel";

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

function normalizeInternalCallbackUrl(value: string | null): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

function readShopCallbackUrl(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(`${KLB_SHOP_COOKIE}=`));
  const shop = parseShopCookie(match?.slice(KLB_SHOP_COOKIE.length + 1));
  return shop ? `/shop/${encodeURIComponent(shop.slug)}` : null;
}

function accountScopeMessage(scope: AuthScope | null) {
  return scope === "business"
    ? "구매자 계정은 구매자 로그인에서 이용해 주세요."
    : "셀러·파트너·에이전시·관리자 계정은 사업자·관리자 로그인에서 이용해 주세요.";
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { appAlert } = useAppDialog();
  const rawCallbackUrl = searchParams?.get("callbackUrl") ?? null;
  // 2026-11-28 K 라이브 박스: ?for=buyer(구매자 전용) / ?for=business(셀러·파트너·에이전시). 없으면 기존 공통 화면
  const fixedScope: AuthScope | null = SELLER_SERVICE_NAME === "K 라이브 박스" ? parseAuthScope(searchParams?.get("for")) : null;
  // 2026-12-01 K 라이브 박스: ?for 없이 들어온 로그인(오른쪽 메뉴의 로그인 등)은 [구매자 로그인]·[셀러·파트너·에이전시 로그인] 탭으로 고른다
  const audienceMode = SELLER_SERVICE_NAME === "K 라이브 박스" && !fixedScope;
  const [audience, setAudience] = useState<AuthScope>(() => initialAudience(searchParams?.get("tab"), rawCallbackUrl));
  const scope: AuthScope | null = fixedScope ?? (audienceMode ? audience : null);
  const [shopFallbackUrl, setShopFallbackUrl] = useState<string | null>(null);
  const callbackUrl =
    normalizeInternalCallbackUrl(rawCallbackUrl) ?? shopFallbackUrl;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [sellerPending, setSellerPending] = useState(false);
  const [rejection, setRejection] = useState<{id:string;reason:string}|null>(null);
  async function reapplySeller(){
    if (!rejection || loading) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/check-seller-status", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({email,password,reapplyId:rejection.id}),
      });
      const data = await res.json();
      if (data.reapplied) setRejection(null);
      else setError(data.message || data.error || "계정 정보와 신청 상태를 다시 확인해 주세요.");
    } catch { setError("재신청에 실패했습니다. 잠시 후 다시 시도해 주세요."); }
    finally { setLoading(false); }
  }
  const [loading, setLoading] = useState(false);
  const [findIdOpen, setFindIdOpen] = useState(false);
  const [forgotPwOpen, setForgotPwOpen] = useState(false);
  // 최고관리자 Google OTP 단계
  const [otpStep, setOtpStep] = useState(false);
  const [otpEnrolled, setOtpEnrolled] = useState(true);
  const [otpQr, setOtpQr] = useState<string | null>(null);
  const [otpManualKey, setOtpManualKey] = useState("");
  const [otpCode, setOtpCode] = useState("");

  useEffect(() => {
    setShopFallbackUrl(readShopCallbackUrl());
  }, []);

  const redirectAfterLogin = async () => {
    // 정상 로그인이면 이 탭의 '임시 로그인' 표시를 지운다(2026-11-28)
    try {
      sessionStorage.removeItem("klb-impersonating");
      sessionStorage.removeItem("klb-onb-ok");
    } catch {
      /* ignore */
    }
    const session = await getSession();
    // 임시 비밀번호로 로그인한 경우 강제 재설정 페이지로 우선 이동
    if (session?.user?.mustResetPassword) {
      router.push("/auth/reset-password");
      router.refresh();
      return;
    }
    const role = session?.user?.role || "BUYER";
    if (role === "BUYER" && !normalizeInternalCallbackUrl(rawCallbackUrl)) {
      const home = await signedInHome(role);
      router.push(home === "/agency" ? home : callbackUrl || home);
    } else {
      router.push(callbackUrl || roleHome(role).href);
    }
    router.refresh();
  };

  // 비밀번호는 맞지만 최고관리자라 OTP 가 필요한 경우인지 확인 (미등록이면 QR 수신)
  const probeOtp = async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/auth/otp-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, scope }),
      });
      const data = await res.json();
      if (!data?.otpRequired) return false;
      setOtpEnrolled(Boolean(data.enrolled));
      setOtpQr(data.qrDataUrl || null);
      setOtpManualKey(data.manualKey || "");
      setOtpCode("");
      setOtpStep(true);
      return true;
    } catch {
      return false;
    }
  };

  const resetOtpStep = () => {
    setOtpStep(false);
    setOtpQr(null);
    setOtpManualKey("");
    setOtpCode("");
    setError("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (otpStep && otpCode.replace(/\D/g, "").length !== 6) {
      setError("Google OTP 앱의 6자리 인증번호를 입력해주세요.");
      return;
    }
    setLoading(true);
    try {
      const result = await signIn("credentials", {
        email,
        password,
        otp: otpStep ? otpCode.replace(/\D/g, "") : "",
        ...(scope ? { scope } : {}),
        redirect: false,
      });
      if (result?.error) {
        if (result.code === ACCOUNT_SCOPE_ERROR) {
          resetOtpStep();
          setError(accountScopeMessage(scope));
          return;
        }
        if (otpStep) {
          setError(
            "인증번호가 올바르지 않습니다. OTP 앱의 최신 번호를 다시 입력해주세요.",
          );
          setOtpCode("");
          return;
        }
        // 2026-11-28 승인 전 셀러는 서버가 "Configuration" 오류로 돌려준다(next-auth v5) → 그때도 승인 대기 여부를 확인해 안내
        if (result.error === "CredentialsSignin" || result.error === "Configuration") {
          if (scope !== "buyer" && result.error === "CredentialsSignin" && (await probeOtp())) return;
          try {
            const checkRes = await fetch("/api/auth/check-seller-status", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ email, password }),
            });
            const checkData = await checkRes.json();
            if (checkData.locked) {
              setError(checkData.message || "로그인에 여러 번 실패해 잠시 로그인할 수 없어요. 10분 뒤에 다시 시도해 주세요.");
              return;
            }
            if (scope !== "buyer" && checkData.sellerNotApproved) {
              setRejection(checkData.rejection ?? null);
              setSellerPending(true);
              return;
            }
          } catch {}
          setError("이메일 또는 비밀번호가 올바르지 않습니다.");
        } else {
          setError("이메일 또는 비밀번호가 올바르지 않습니다.");
        }
      } else {
        // 몰에서 가입한 셀러(본 사이트 셀러 승인 전)는 본 사이트에 로그인하지 않는다 (2026-11-24)
        try {
          const ck = await fetch("/api/auth/main-login-check", { cache: "no-store" }).then((r) => r.json());
          if (ck?.allowed === false && ck?.unused) {
            await signOut({ redirect: false });
            setError(`${SELLER_SERVICE_NAME}에서는 사용하지 않는 계정 유형이에요(총판·파트너). 셀러 계정으로 로그인하거나 관리자에게 문의해 주세요.`);
            return;
          }
          if (ck?.allowed === false && ck?.mallOnly) {
            await signOut({ redirect: false });
            setError(`${MALL_NAME}에서 가입한 셀러 계정이에요. ${SELLER_SERVICE_NAME} 셀러 승인 전에는 ${MALL_NAME}에서 로그인해 주세요. (${MALL_NAME} 셀러 대시보드 › 내 정보에서 ${SELLER_SERVICE_NAME} 셀러 승인을 신청할 수 있어요)`);
            return;
          }
        } catch {
          /* 확인 실패 시 로그인은 그대로 진행(관리 화면에서 다시 막힌다) */
        }
        markMainContext(); // 본 사이트에서 로그인 — 관리 화면의 메인으로·로그아웃이 본 사이트로 (2026-11-24)
        await redirectAfterLogin();
      }
    } catch {
      setError("로그인 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  const [enabledOAuth, setEnabledOAuth] = useState<Set<string>>(new Set());
  useEffect(() => {
    getProviders()
      .then((p) => {
        if (!p) return;
        const s = new Set<string>();
        for (const id of Object.keys(p)) {
          if (id !== "credentials") s.add(id);
        }
        setEnabledOAuth(s);
      })
      .catch(() => {});
  }, []);

  const errorParam = searchParams?.get("error");
  const methodParam = searchParams?.get("method");
  useEffect(() => {
    if (errorParam === "AccountScope") {
      setError(accountScopeMessage("buyer"));
    } else if (errorParam === "PreviewExistingOnly") {
      appAlert(
        "개발 미리보기에서는 기존 계정으로 로그인해 주세요. 신규 가입은 운영 사이트에서 이용할 수 있습니다.",
      );
    } else if (errorParam === "MfaRequired") {
      appAlert(
        "보안 강화를 위해 최고관리자는 Google OTP 인증 후 다시 로그인해야 합니다.",
      );
    } else if (errorParam === "EmailExists") {
      appAlert("이미 일반 가입된 이메일입니다. 비밀번호로 로그인해주세요.");
    } else if (errorParam === "OAuthAccountNotLinked") {
      const LABEL: Record<string, string> = {
        credentials: "이메일·비밀번호",
        kakao: "카카오",
        naver: "네이버",
        google: "구글",
      };
      const methods = (methodParam ?? "")
        .split(",")
        .map((m) => LABEL[m.trim()])
        .filter(Boolean);
      if (methods.length) {
        appAlert(
          `이미 ${methods.join(" / ")}(으)로 가입된 이메일입니다. ${methods.join(" / ")} 로그인을 이용해주세요.`,
        );
      } else {
        appAlert(
          "다른 방식으로 가입된 이메일입니다. 기존 가입 방식으로 로그인해주세요.",
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorParam, methodParam]);

  const handleSocialLogin = (provider: "kakao" | "naver" | "google") => {
    if (!enabledOAuth.has(provider)) {
      appAlert(
        `${provider} 로그인이 아직 설정되지 않았습니다. 관리자에게 문의해주세요.`,
      );
      return;
    }
    // 셀러 샵 등에서 ?callbackUrl=/shop/slug 로 진입했으면 로그인 후 그 페이지로 복귀.
    markMainContext();
    signIn(provider, { callbackUrl: callbackUrl || "/" });
  };

  // 이미 로그인한 채로 이 화면에 들어오면 로그인 창 대신 "로그인되어 있어요" 안내
  const [arrival, setArrival] = useLoggedInOnArrival(Boolean(errorParam));
  if (arrival === "in") {
    return (
      <AlreadyLoggedInPanel
        onContinue={redirectAfterLogin}
        continueLabel={callbackUrl ? "계속하기" : undefined}
        onSwitched={() => setArrival("out")}
        // 2026-12-13 개발 서버에서는 로그인된 채로도 테스트 계정을 바로 바꿀 수 있게 버튼을 그대로 둔다(실서버엔 버튼 자체가 없다)
        extra={process.env.NODE_ENV !== "production" ? <DevTestLogin scope={fixedScope} switching /> : undefined}
      />
    );
  }

  return (
    <div className="hq-login-layout">
      <aside className="klb-login-art"><BrandLogo variant="dark" className="h-7 w-auto self-start" /><h1>나의 판매를<br/>시작하는 곳.</h1></aside>
      <section className="hq-login-card">
        <div className="hq-login-heading">
          <BrandMark tone="light" />
          <p className="hq-login-kicker">{scope === "buyer" ? `${BUYER_LABEL} 로그인` : scope === "business" ? "사업자·관리자 로그인" : "WELCOME BACK"}</p>
          <h2>다시 만나서 반가워요.</h2>
          <p>
            {scope === "buyer"
              ? "구독한 셀러의 라이브와 쇼핑을 이어가세요."
              : scope === "business"
                ? `${BUSINESS_GROUP_LABEL}·관리자 계정으로 로그인하세요.`
                : "기존 계정으로 로그인하고 라이브를 이어가세요."}
          </p>
        </div>

        <div className="flex-1 px-5 pb-8 max-w-md mx-auto w-full">
      {/* 2026-12-04 개발 서버 전용 테스트 로그인은 카드 밖 아래 칸으로 — 나중에 없어져도 왼쪽 사진 칸 높이가 회원가입 줄(카드 아래쪽)에 맞게 유지된다 */}
      {process.env.NODE_ENV !== "production" && (
        <div className="hq-login-dev">
          <DevTestLogin scope={fixedScope} />
        </div>
      )}

          {fixedScope && <AuthScopeTabs scope={fixedScope} active="login" keep={{ callbackUrl: rawCallbackUrl }} />}
          {audienceMode && (
            <AuthAudienceTabs
              value={audience}
              disabled={loading}
              onChange={(v) => {
                setAudience(v);
                setSellerPending(false);
                resetOtpStep();
              }}
            />
          )}
          {/* 2026-12-02 K 라이브 박스: 소셜 로그인은 처음 쓰면 구매 회원으로 가입된다 → 셀러·파트너·에이전시 화면에는 두지 않는다 */}
          {scope === "business" ? (
            <p className="mb-5 rounded-xl bg-gray-50 px-3 py-2.5 text-center text-[11px] leading-relaxed text-gray-500" data-testid="login-business-email-only">
              {BUSINESS_GROUP_LABEL} 계정은 이메일로 로그인해요.
            </p>
          ) : (
          <>
          <div className="grid grid-cols-3 gap-2 mb-5">
            <button
              type="button"
              onClick={() => handleSocialLogin("kakao")}
              disabled={!enabledOAuth.has("kakao")}
              title={
                enabledOAuth.has("kakao")
                  ? "카카오로 로그인"
                  : "카카오 로그인 설정 미완료"
              }
              className="flex flex-col items-center gap-1.5 py-3 rounded-xl bg-[#FEE500] hover:bg-[#FDD835] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <path
                  d="M12 3C6.477 3 2 6.477 2 10.5c0 2.592 1.677 4.877 4.2 6.2-.13.47-.84 3.03-.87 3.23 0 0-.017.14.074.193.091.053.199.025.199.025.263-.037 3.047-1.987 3.53-2.313.59.083 1.2.165 1.867.165 5.523 0 10-3.477 10-7.5S17.523 3 12 3z"
                  fill="#3C1E1E"
                />
              </svg>
              <span className="text-[10px] font-medium text-gray-800">
                카카오
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleSocialLogin("naver")}
              disabled={!enabledOAuth.has("naver")}
              title={
                enabledOAuth.has("naver")
                  ? "네이버로 로그인"
                  : "네이버 로그인 설정 미완료"
              }
              className="flex flex-col items-center gap-1.5 py-3 rounded-xl bg-[#03C75A] hover:bg-[#02B550] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <path
                  d="M14.5 12.65L9.3 5H5v14h4.5v-7.65L14.7 19H19V5h-4.5v7.65z"
                  fill="white"
                />
              </svg>
              <span className="text-[10px] font-medium text-white">네이버</span>
            </button>
            <button
              type="button"
              onClick={() => handleSocialLogin("google")}
              disabled={!enabledOAuth.has("google")}
              title={
                enabledOAuth.has("google")
                  ? "Google로 로그인"
                  : "Google 로그인 설정 미완료"
              }
              className="flex flex-col items-center gap-1.5 py-3 rounded-xl bg-white border border-gray-200 hover:bg-gray-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <svg width="20" height="20" viewBox="0 0 24 24">
                <path
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
                  fill="#4285F4"
                />
                <path
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  fill="#34A853"
                />
                <path
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  fill="#FBBC05"
                />
                <path
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  fill="#EA4335"
                />
              </svg>
              <span className="text-[10px] font-medium text-gray-600">
                Google
              </span>
            </button>
          </div>

          <div className="flex items-center gap-3 mb-5">
            <div className="flex-1 h-px bg-gray-200" />
            <span className="text-[11px] text-gray-400 font-medium">
              이메일로 로그인
            </span>
            <div className="flex-1 h-px bg-gray-200" />
          </div>
          </>
          )}

          {sellerPending && (
            <div className="bg-brand-50 border border-brand-200 rounded-xl p-4 mb-5">
              <div className="flex items-start gap-3">
                <Icon
                  name="Clock"
                  size={20}
                  className="text-brand-600 flex-shrink-0 mt-0.5"
                />
                <div>
                  <p className="text-sm font-semibold text-brand-800 mb-1">
                    {rejection ? "셀러 가입 신청 반려" : "셀러 승인 대기 중"}
                  </p>
                  <p className="text-xs text-brand-700 leading-relaxed">
                    {rejection ? rejection.reason : "승인이 완료되면 로그인하여 서비스를 이용하실 수 있습니다."}
                  </p>
                  {rejection && <button type="button" disabled={loading} onClick={reapplySeller} className="mt-3 rounded-lg bg-brand-600 px-4 py-2 text-sm font-bold text-white">다시 신청</button>}
                </div>
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-gray-100 p-5">
            <form onSubmit={handleSubmit} className="space-y-3.5">
              {otpStep && (
                <div className="space-y-3">
                  <div className="flex items-start gap-2.5 bg-brand-50 border border-brand-100 rounded-xl px-3.5 py-3">
                    <Icon
                      name="Lock"
                      size={18}
                      className="flex-shrink-0 mt-0.5"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900">
                        {otpEnrolled
                          ? "Google OTP 인증"
                          : "Google OTP 최초 등록"}
                      </p>
                      <p className="text-[11px] text-gray-500 leading-relaxed mt-0.5">
                        {otpEnrolled
                          ? "최고관리자 계정입니다. Google Authenticator 앱에 표시된 6자리 번호를 입력하세요."
                          : "Google Authenticator 앱으로 아래 QR 코드를 스캔한 뒤, 앱에 표시된 6자리 번호를 입력하면 등록과 로그인이 함께 완료됩니다."}
                      </p>
                    </div>
                  </div>

                  {!otpEnrolled && otpQr && (
                    <div className="flex flex-col items-center gap-2 py-1">
                      <img
                        src={otpQr}
                        alt="Google OTP 등록 QR"
                        className="w-44 h-44 rounded-lg border border-gray-200 bg-white"
                      />
                      {otpManualKey && (
                        <div className="text-center">
                          <p className="text-[10px] text-gray-400">
                            QR 스캔이 어려우면 앱에 직접 입력
                          </p>
                          <p className="text-[11px] font-mono tracking-wider text-gray-700 break-all select-all">
                            {otpManualKey}
                          </p>
                        </div>
                      )}
                      <p className="text-[10px] text-gray-400">
                        QR 코드는 10분간 유효합니다.
                      </p>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                      OTP 인증번호
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      className="input-field text-lg py-2.5 text-center tracking-[0.4em] font-semibold"
                      placeholder="000000"
                      value={otpCode}
                      onChange={(e) =>
                        setOtpCode(
                          e.target.value.replace(/\D/g, "").slice(0, 6),
                        )
                      }
                      autoFocus
                      required
                    />
                  </div>
                </div>
              )}

              <div className={otpStep ? "hidden" : undefined}>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                  아이디(이메일)
                </label>
                {/* 2026-12-07 최고관리자 아이디 'admin'처럼 @ 없는 아이디도 넣을 수 있게 text 칸으로(모바일 키보드는 이메일용 유지) */}
                <input
                  type="text"
                  inputMode="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  name="email"
                  className="input-field text-sm py-2.5"
                  placeholder="email@example.com"
                  value={email}
                  onChange={(e) => {setSellerPending(false);setEmail(e.target.value.trim());}}
                  autoComplete="username"
                  required
                />
              </div>

              <div className={otpStep ? "hidden" : undefined}>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                  비밀번호
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    name="password"
                    className="input-field text-sm py-2.5 pr-10"
                    placeholder="비밀번호를 입력하세요"
                    value={password}
                    onChange={(e) => {setSellerPending(false);setPassword(e.target.value);}}
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 active:text-gray-600"
                    aria-label={showPassword ? "비밀번호 숨기기" : "비밀번호 보기"}
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? (
                      <Icon name="Eye" size={18} />
                    ) : (
                      <Icon name="Eye" size={18} />
                    )}
                  </button>
                </div>
              </div>

              {error && (
                <p className="text-xs text-red-500 bg-red-50 px-3 py-2 rounded-lg">
                  {error}
                </p>
              )}

              <button
                type="submit"
                className="btn-primary w-full py-3 text-sm"
                disabled={loading}
                data-strong // 2026-11-26 핵심 버튼은 버튼 톤(연한 색) 제외 — 로그인 버튼이 묻히지 않게
              >
                {loading ? (
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    로그인 중...
                  </span>
                ) : otpStep ? (
                  otpEnrolled ? (
                    "인증 후 로그인"
                  ) : (
                    "OTP 등록 후 로그인"
                  )
                ) : (
                  "로그인"
                )}
              </button>
              {otpStep && (
                <button
                  type="button"
                  onClick={resetOtpStep}
                  disabled={loading}
                  className="w-full text-xs text-gray-400 hover:text-gray-600 pt-1"
                >
                  다른 계정으로 로그인
                </button>
              )}
            </form>
          </div>

          <div className="mt-4 flex items-center justify-center gap-3 text-xs text-gray-400">
            <button
              type="button"
              onClick={() => setFindIdOpen(true)}
              className="hover:text-brand-600 transition-colors"
            >
              아이디 찾기
            </button>
            <span className="text-gray-200">|</span>
            <button
              type="button"
              onClick={() => setForgotPwOpen(true)}
              className="hover:text-brand-600 transition-colors"
            >
              비밀번호 찾기
            </button>
          </div>

          <div className="mt-4 text-center">
            <p className="text-xs text-gray-400">
              아직 계정이 없으신가요?{" "}
              <Link
                href={scope ? authScopeHref(scope, "join", { callbackUrl: rawCallbackUrl }) : "/auth/register"}
                className="text-brand-600 font-semibold hover:underline"
              >
                {scope === "buyer" ? `${BUYER_LABEL} 회원가입` : scope === "business" ? `${BUSINESS_GROUP_LABEL} 회원가입` : "회원가입"}
              </Link>
            </p>
          </div>

        </div>
      </section>
      {findIdOpen && <FindIdModal onClose={() => setFindIdOpen(false)} />}
      {forgotPwOpen && (
        <ForgotPasswordModal onClose={() => setForgotPwOpen(false)} />
      )}
    </div>
  );
}

// 개발 서버 전용 테스트 로그인 (2026-11-26, K 라이브 박스만) — 테스트 셀러·파트너·구매 회원·에이전시(2026-11-28)
// 실서버에서는 그려지지 않고, 목록 API 도 실서버에서는 빈 목록을 준다. 실제 계정은 나오지 않는다.
type DevTestAccount = { userId: string; label: string; role: string; href?: string };
function DevTestLogin({ scope, switching = false }: { scope?: AuthScope | null; switching?: boolean }) {
  const [accounts, setAccounts] = useState<DevTestAccount[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    fetch("/api/auth/dev-test-accounts", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return;
        setAccounts(Array.isArray(d?.accounts) ? d.accounts : []);
        setNotice(typeof d?.notice === "string" ? d.notice : null);



      })
      .catch(() => { if (alive) { setAccounts([]); setNotice("로컬 테스트 계정을 불러오지 못했습니다."); } });
    return () => {
      alive = false;
    };
  }, []);
  // 2026-11-28 구매자 전용 화면엔 테스트 구매자만, 셀러로 시작하기 화면엔 셀러·파트너·에이전시만
  const shown = accounts === null ? null : accounts.filter((t) => (scope === "buyer" ? t.href === "/my" : scope === "business" ? t.href !== "/my" : true));
  const shownNotice = notice;
  if (shown === null || (shown.length === 0 && !shownNotice)) return null;
  const go = async (t: DevTestAccount) => {
    setErr("");
    setBusy(t.userId);
    try {
      const r = await signIn("test-login", { userId: t.userId, ...(scope ? { scope } : {}), redirect: false });
      if (!r || r.error) {
        setErr("테스트 계정으로 로그인하지 못했어요.");
        setBusy(null);
        return;
      }
      markMainContext();
      // 2026-11-28 구매 회원은 마이페이지, 에이전시는 에이전시 화면으로
      const back = new URLSearchParams(window.location.search).get("callbackUrl");
      if (t.href === "/my" && back?.startsWith("/group/")) { window.location.assign(back); return; }
      window.location.href = t.href && t.href.startsWith("/") && !t.href.startsWith("//") ? t.href : roleHome(t.role).href;
    } catch {
      setErr("테스트 계정으로 로그인하지 못했어요.");
      setBusy(null);
    }
  };
  return (
    <div className="mt-4 rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-4" data-testid="dev-test-login">
      <p className="text-xs font-bold text-amber-800">개발 서버 전용 · 테스트 계정 로그인</p>
      <p className="mt-1 text-[11px] leading-relaxed text-amber-700">
        {switching ? "다른 테스트 계정을 누르면 지금 계정에서 바로 바꿔 로그인합니다." : "역할을 선택하면 해당 계정의 화면이 열립니다."}
        
      </p>
      {shown.length > 0 && (
        <div className={`mt-3 grid gap-2 ${shown.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
          {shown.map((t) => (
            <button
              key={t.userId}
              type="button"
              onClick={() => go(t)}
              disabled={!!busy}
              className="min-h-[44px] rounded-xl border border-amber-300 bg-white px-2 py-2.5 text-[13px] font-semibold leading-tight text-gray-800 break-keep hover:bg-amber-100 disabled:opacity-60"
            >
              {busy === t.userId ? "로그인 중..." : t.label}
            </button>
          ))}
        </div>
      )}
      {shownNotice && <p className="mt-2 text-[11px] text-amber-700">{shownNotice}</p>}
      {err && <p className="mt-2 text-xs text-red-500">{err}</p>}
    </div>
  );
}

// 인증 모달 공통 셸
function AuthModal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl border-2 border-brand-200 bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-1 flex items-center gap-2 text-lg font-bold text-brand-800">
          {title}
        </h3>
        {children}
      </div>
    </div>
  );
}

// 셀러 계정 고객센터 안내 (아이디/비밀번호 공용)
function SellerSupportNotice() {
  const supportEmail = useSupportEmail();
  return (
    <div className="mt-3 rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm leading-relaxed text-brand-800">
      <p className="mb-2">
        셀러 계정은 보안을 위해 고객센터를 통해서만 아이디/비밀번호 찾기가
        가능합니다.
      </p>
      <p className="text-xs text-brand-700">
        고객센터: 카카오톡 채널 <b>@K 라이브 박스</b>
        <br />
        또는 <b>{supportEmail}</b>
      </p>
    </div>
  );
}

// 아이디 찾기 모달 — 이름 + 전화번호
function FindIdModal({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<string[] | null>(null);
  const [isSeller, setIsSeller] = useState(false);
  const [error, setError] = useState("");

  const handleFind = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setResults(null);
    setIsSeller(false);
    try {
      const res = await fetch("/api/auth/find-id", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone }),
      });
      const data = await res.json();
      if (res.ok) {
        setResults(data.emails as string[]);
      } else if (data.isSeller) {
        setIsSeller(true);
      } else {
        setError(data.error || "아이디를 찾을 수 없습니다.");
      }
    } catch {
      setError("아이디 찾기 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthModal title="아이디 찾기" onClose={onClose}>
      {isSeller ? (
        <SellerSupportNotice />
      ) : results ? (
        <div className="mt-3 rounded-xl border border-brand-200 bg-brand-50 p-4 text-center">
          <p className="text-xs text-brand-700">회원님의 아이디는</p>
          {results.map((em) => (
            <p key={em} className="my-1.5 text-lg font-bold text-brand-800">
              {em}
            </p>
          ))}
          <p className="text-xs text-brand-700">입니다.</p>
        </div>
      ) : (
        <form onSubmit={handleFind} className="mt-3 space-y-3">
          <p className="text-xs text-gray-500">
            가입 시 입력한 이름과 전화번호를 입력해주세요.
          </p>
          <input
            type="text"
            className="input-field text-sm py-2.5"
            placeholder="이름"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <input
            type="tel"
            className="input-field text-sm py-2.5"
            placeholder="전화번호 (- 없이 숫자만)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-500">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={loading}
            data-strong
            className="w-full rounded-xl bg-brand-400 py-3 text-sm font-semibold text-brand-900 transition-colors hover:bg-brand-500 disabled:opacity-50"
          >
            {loading ? "찾는 중..." : "아이디 찾기"}
          </button>
        </form>
      )}
      <button
        type="button"
        onClick={onClose}
        className="mt-3 w-full rounded-xl border border-gray-200 py-2.5 text-sm text-gray-500 transition-colors hover:bg-gray-50"
      >
        닫기
      </button>
    </AuthModal>
  );
}

// 비밀번호 초기화 모달 — 아이디(이메일) + 이름 + 전화번호 확인 후 임시 비밀번호 문자 발송
function ForgotPasswordModal({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [sentPhone, setSentPhone] = useState<string | null>(null);
  const [isSeller, setIsSeller] = useState(false);
  const [error, setError] = useState("");

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setSentPhone(null);
    setIsSeller(false);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, name, phone }),
      });
      const data = await res.json();
      if (res.ok) {
        setSentPhone(data.phone || "");
      } else if (data.isSeller) {
        setIsSeller(true);
      } else {
        setError(data.error || "요청 처리에 실패했습니다.");
      }
    } catch {
      setError("비밀번호 초기화 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthModal title="비밀번호 초기화" onClose={onClose}>
      {isSeller ? (
        <SellerSupportNotice />
      ) : sentPhone !== null ? (
        <div className="mt-3 rounded-xl border border-brand-200 bg-brand-50 p-4 text-center text-sm leading-relaxed text-brand-800">
          <p>
            {sentPhone ? `${sentPhone} 번호로` : "등록된 전화번호로"} 임시
            비밀번호를 문자로 발송했습니다.
          </p>
          <p className="mt-1 text-xs text-brand-700">
            임시 비밀번호로 로그인 후 새 비밀번호를 설정해주세요.
          </p>
        </div>
      ) : (
        <form onSubmit={handleReset} className="mt-3 space-y-3">
          <p className="text-xs text-gray-500">
            가입한 아이디(이메일)·이름·전화번호를 확인 후 임시 비밀번호를 문자로
            보내드려요.
          </p>
          <input
            type="email"
            className="input-field text-sm py-2.5"
            placeholder="아이디 (email@example.com)"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <input
            type="text"
            className="input-field text-sm py-2.5"
            placeholder="이름"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <input
            type="tel"
            className="input-field text-sm py-2.5"
            placeholder="전화번호 (- 없이 숫자만)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-500">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={loading}
            data-strong
            className="w-full rounded-xl bg-brand-400 py-3 text-sm font-semibold text-brand-900 transition-colors hover:bg-brand-500 disabled:opacity-50"
          >
            {loading ? "전송 중..." : "임시 비밀번호 문자 받기"}
          </button>
        </form>
      )}
      <button
        type="button"
        onClick={onClose}
        className="mt-3 w-full rounded-xl border border-gray-200 py-2.5 text-sm text-gray-500 transition-colors hover:bg-gray-50"
      >
        닫기
      </button>
    </AuthModal>
  );
}
