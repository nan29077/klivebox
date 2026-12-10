"use client";

import { AGENCY_LABEL, AGENCY_MAIN_TAG, BUSINESS_GROUP_LABEL, BUYER_LABEL, PARTNER_ENABLED, PARTNER_LABEL, SELLER_SERVICE_NAME } from "@/lib/accountLabels";
import AuthScopeTabs, { parseAuthScope, type AuthScope } from "@/components/auth/AuthScopeTabs";
import { storeDesigns } from "@/lib/klivebox/storefront";
import BrandLogo from "@/components/shared/BrandLogo";


import { Icon } from '@/components/shared/Icon';
import { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn, getProviders } from "next-auth/react";
;
import { useAppDialog } from "@/components/shared/AppDialog";
import AlreadyLoggedInPanel, { useLoggedInOnArrival } from "@/components/shared/AlreadyLoggedInPanel";
import { useFeatureFlags } from "@/components/shared/FeatureFlagsProvider";
import BusinessInfoFooter from "@/components/shared/BusinessInfoFooter";
import PartnerSignupForm from "@/components/partner/PartnerSignupForm";
import AgencySignupForm from "@/components/agency/AgencySignupForm";
import {
  REGISTER_FIELD_DEFAULTS,
  normalizeRegisterFieldSettings,
  type RegisterFieldSettings,
  type RegisterFieldKey,
} from "@/lib/registerFields";

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { appAlert } = useAppDialog();
  const flags = useFeatureFlags();
  const sellerRefFromUrl = searchParams?.get("ref") ?? null;
  const refCode = searchParams?.get("code") ?? null;
  const typeParam = searchParams?.get("type") ?? "";
  // 셀러 소개 페이지(/become-seller)에서 "셀러 신청하기"로 들어오면 ?role=SELLER 로 셀러 가입을 미리 선택.
  // 2026-11-28 ?role=AGENCY → 에이전시 가입 신청, ?type=buyer → 구매 회원
  const roleParam = (searchParams?.get("role") ?? "").toUpperCase();
  const roleFromUrl = roleParam === "SELLER" ? "SELLER" : roleParam === "AGENCY" ? "AGENCY" : roleParam === "PARTNER" && PARTNER_ENABLED ? "PARTNER" : null;
  // 2026-11-28 K 라이브 박스: ?for=buyer(구매자 전용 가입) / ?for=business(셀러·파트너·에이전시 가입). 없으면 기존 공통 화면
  const scope: AuthScope | null = SELLER_SERVICE_NAME === "K 라이브 박스" ? parseAuthScope(searchParams?.get("for")) : null;
  // 셀러 귀속은 URL ?ref= 로 들어온 경우에만 (쿠키 fallback 제거)
  const sellerRef = sellerRefFromUrl;
  // 2026-12-02 가입 후 돌아갈 곳: ?returnUrl=(비회원 구매 창) 또는 ?callbackUrl= — 우리 사이트 안 주소만
  const backAfterJoin = (() => {
    const v = searchParams?.get("returnUrl") ?? searchParams?.get("callbackUrl") ?? null;
    return v && v.startsWith("/") && !v.startsWith("//") ? v.slice(0, 300) : null;
  })();
  const [autoFilledShopName, setAutoFilledShopName] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    passwordConfirm: "",
    gender: "",
    birthday: "",
    phone: "",
    zipCode: "",
    address1: "",
    address2: "",
    role: scope === "buyer" ? "BUYER" : roleFromUrl || (scope === "business" ? "SELLER" : ("BUYER" as string)),
    referralCode: refCode || "",
    sellerReferralCode: "",  // 셀러가입 추천인코드 (멘토-멘티)
    groupDesign: "editorial",
    occupation: searchParams?.get("sellerType") === "group" ? "공동구매 셀러" : "라이브 커머스 셀러",  // 2026-11-24 셀러 직업군(관리자만 봄)
    agencyCode: (searchParams?.get("agency") ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12),  // 2026-11-24 에이전시 코드(선택, ?agency= 로 미리 채움)
    partnerCode: (searchParams?.get("partner") ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16),  // 2026-11-26 파트너 코드(선택, ?partner= 로 미리 채움)
  });
  // 2026-12-04 셀러 본인 가입: 파트너 코드·에이전시 코드는 둘 중 하나만 넣는다(코드 없음 / 파트너 코드 / 에이전시 코드)
  //  - 링크에 두 코드가 함께 붙어 오면 에이전시 코드를 먼저 고르고 안내를 띄운다(파트너 소속 에이전시 코드면 파트너 소속은 자동으로 붙음)
  const bothCodesInLink = !!(searchParams?.get("agency") && searchParams?.get("partner"));
  const [codeKind, setCodeKind] = useState<"none" | "partner" | "agency">(
    searchParams?.get("agency") ? "agency" : searchParams?.get("partner") ? "partner" : "none",
  );
  // 관리자가 설정한 회원가입 항목 권한(필수/선택/숨김). 로드 전에는 코드 기본값 사용.
  const [fieldSettings, setFieldSettings] = useState<RegisterFieldSettings>(REGISTER_FIELD_DEFAULTS);
  // 휴대전화번호는 이메일 가입에서 항상 필수(폐쇄몰 '전화번호 1개당 회원 1명' 확인용, 2026-11-21) — 관리자 설정과 무관
  const isHidden = (key: RegisterFieldKey) => (key === "phone" ? false : fieldSettings[key] === "hidden");
  const isRequired = (key: RegisterFieldKey) => (key === "phone" ? true : fieldSettings[key] === "required");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // 셀러가입 추천인코드 검증 상태
  const [showSellerReferral, setShowSellerReferral] = useState(false);
  const [sellerReferralValidating, setSellerReferralValidating] = useState(false);
  const [sellerReferralValid, setSellerReferralValid] = useState<boolean | null>(null);
  const [sellerReferralMentorName, setSellerReferralMentorName] = useState<string | null>(null);

  const validateSellerReferralCode = async (code: string) => {
    if (!code.trim()) {
      setSellerReferralValid(null);
      setSellerReferralMentorName(null);
      return;
    }
    setSellerReferralValidating(true);
    try {
      const res = await fetch("/api/auth/validate-referral", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.trim() }),
      });
      const data = await res.json();
      setSellerReferralValid(data.valid);
      setSellerReferralMentorName(data.valid ? data.mentorName : null);
    } catch {
      setSellerReferralValid(null);
    } finally {
      setSellerReferralValidating(false);
    }
  };
  const [registrationResult, setRegistrationResult] = useState<{
    success: boolean;
    role: string;
    message: string;
    needsApproval: boolean;
  } | null>(null);

  // 셀러 초대는 URL의 ?ref=<slug> 로 들어온 경우에만 적용한다.
  // (이전엔 klb_ref 쿠키 fallback 으로 자동 탐지했으나, 셀러 샵 방문 후 남은
  //  쿠키 때문에 일반 가입도 셀러 초대로 표시되는 문제가 있어 제거함)
  // URL slug 가 있을 때만 샵명을 조회해 배너에 표시.
  useEffect(() => {
    if (!sellerRefFromUrl) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/seller/lookup?slug=${encodeURIComponent(sellerRefFromUrl)}`,
          { credentials: "same-origin", cache: "no-store" },
        );
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        setAutoFilledShopName(data.shopName ?? null);
      } catch {
        // ignore
      }
    })();
    return () => { cancelled = true; };
  }, [sellerRefFromUrl]);

  // 에이전시 셀러 가입 링크(?agency=)로 들어오면 방문 수를 한 번 센다(같은 브라우저 세션에서 1번)
  useEffect(() => {
    const code = form.agencyCode;
    if (!code) return;
    const k = `agency-visit-${code}`;
    try {
      if (sessionStorage.getItem(k)) return;
    } catch {
      /* ignore */
    }
    fetch("/api/agency/visit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) })
      .then(async (res) => { if (res.ok && (await res.json()).ok) sessionStorage.setItem(k, "1"); })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 관리자가 설정한 회원가입 항목 권한(필수/선택/숨김)을 로드해 폼에 반영
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/register-fields", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        setFieldSettings(normalizeRegisterFieldSettings(data.fields));
      } catch {
        // 실패 시 코드 기본값 유지
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // 다음(카카오) 우편번호 검색 팝업 — 스크립트를 필요 시 동적 로드
  const openPostcode = () => {
    const w = window as any;
    const run = () => {
      new w.daum.Postcode({
        oncomplete: (data: any) => {
          setForm((f) => ({
            ...f,
            zipCode: data.zonecode || "",
            address1: data.roadAddress || data.jibunAddress || "",
          }));
        },
      }).open();
    };
    if (w.daum && w.daum.Postcode) {
      run();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";
    script.async = true;
    script.onload = run;
    script.onerror = () => appAlert("우편번호 검색을 불러오지 못했습니다. 주소를 직접 입력해주세요.");
    document.body.appendChild(script);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    // 이름·이메일·비밀번호·비밀번호확인은 항상 필수(잠금)
    if (!form.name.trim()) {
      setError("이름을 입력해주세요.");
      return;
    }
    if (!form.email.trim()) {
      setError("이메일을 입력해주세요.");
      return;
    }
    if (!form.password) {
      setError("비밀번호를 입력해주세요.");
      return;
    }
    if (form.password !== form.passwordConfirm) {
      setError("비밀번호가 일치하지 않습니다.");
      return;
    }
    // 관리자 설정에 따라 필수인 항목만 검증 (숨김 항목은 검증하지 않음)
    if (isRequired("phone") && !form.phone.trim()) {
      setError("휴대전화번호를 입력해주세요.");
      return;
    }
    if (isRequired("gender") && !form.gender) {
      setError("성별을 선택해주세요.");
      return;
    }
    if (isRequired("birthday") && !form.birthday) {
      setError("생년월일을 입력해주세요.");
      return;
    }
    if (isRequired("address") && !form.address1.trim()) {
      setError("주소를 입력해주세요.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          email: form.email,
          password: form.password,
          gender: isHidden("gender") ? "" : form.gender,
          birthday: isHidden("birthday") ? "" : form.birthday,
          phone: isHidden("phone") ? "" : form.phone.replace(/[^0-9]/g, ""),
          zipCode: isHidden("address") ? "" : form.zipCode,
          address1: isHidden("address") ? "" : form.address1,
          address2: isHidden("address") ? "" : form.address2,
          role: form.role,
          groupDesign: form.role === "SELLER" && form.occupation === "공동구매 셀러" ? form.groupDesign : undefined,
          occupation: form.role === "SELLER" ? form.occupation : undefined,
          sellerRef,
          referralCode: form.referralCode || null,
          sellerReferralCode: form.role === "SELLER" && SELLER_SERVICE_NAME !== "K 라이브 박스" ? (form.sellerReferralCode || null) : null,
          ...(AGENCY_MAIN_TAG && form.role === "SELLER" ? { agencyCode: (!PARTNER_ENABLED || codeKind === "agency" ? form.agencyCode : "") || null } : {}),
          ...(PARTNER_ENABLED && form.role === "SELLER" ? { partnerCode: (!AGENCY_MAIN_TAG || codeKind === "partner" ? form.partnerCode : "") || null } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "회원가입에 실패했습니다.");
      } else {
        if (data.needsApproval) {
          setRegistrationResult({
            success: true,
            role: data.role,
            message: data.message,
            needsApproval: true,
          });
        } else {
          // 2026-11-28 구매 회원은 로그인 후 '셀러 선택 → 배송지 확인' 가입 단계로(셀러 샵 경유면 그 셀러가 미리 선택되고, 끝나면 샵으로 복귀)
          const shopCallback = sellerRef ? `/shop/${encodeURIComponent(sellerRef)}` : backAfterJoin;
          const welcome = `/welcome?${new URLSearchParams({ ...(sellerRef ? { seller: sellerRef } : {}), ...(shopCallback ? { next: shopCallback } : {}) }).toString()}`;
          router.push(`/auth/login?registered=true${scope === "buyer" ? "&for=buyer" : ""}&callbackUrl=${encodeURIComponent(welcome)}`);
        }
      }
    } catch {
      setError("회원가입 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  // 활성화된 OAuth provider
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

  const handleSocialSignup = (provider: "kakao" | "naver" | "google") => {
    if (!enabledOAuth.has(provider)) {
      appAlert(`${provider} 로그인이 아직 설정되지 않았습니다. 관리자에게 문의해주세요.`);
      return;
    }
    // 셀러 샵 경유 가입이면 가입 후 해당 샵으로 복귀. (ref = 셀러 slug)
    // 2026-11-28 구매 회원은 '셀러 선택 → 배송지 확인' 가입 단계(/welcome)를 거친다(이미 메인 셀러가 있으면 바로 다음 화면)
    const shopCallback = sellerRef ? `/shop/${encodeURIComponent(sellerRef)}` : backAfterJoin;
    const callbackUrl = form.role === "SELLER"
      ? (shopCallback ?? "/")
      : `/welcome?${new URLSearchParams({ ...(sellerRef ? { seller: sellerRef } : {}), ...(shopCallback ? { next: shopCallback } : {}) }).toString()}`;
    signIn(provider, { callbackUrl });
  };

  const hasReferral = !!sellerRef || !!refCode;
  // 2026-12-02 K 라이브 박스: 소셜(카카오·네이버·구글) 가입은 구매 회원만 — 셀러로 가입할 때는 이메일 가입만 보인다
  const showSocialSignup = SELLER_SERVICE_NAME !== "K 라이브 박스" || form.role === "BUYER";

  // 이미 로그인한 채로 회원가입 화면에 들어오면 가입 폼 대신 "로그인되어 있어요" 안내
  const [arrival, setArrival] = useLoggedInOnArrival();
  if (arrival === "in") {
    return (
      <AlreadyLoggedInPanel switchLabel="로그아웃하고 새로 가입하기" onSwitched={() => setArrival("out")} />
    );
  }

  if (registrationResult?.needsApproval) {
    return (
      <div className="min-h-screen flex flex-col bg-gray-50 px-4 py-8">
        <div className="w-full max-w-md mx-auto">
          <div className="text-center mb-6">
            <Link href="/" className="inline-block mb-4">
              <BrandLogo className="h-10 w-auto object-contain mx-auto" />
            </Link>
          </div>
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 text-center">
            <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-brand-50 flex items-center justify-center">
              <Icon name="Clock" size={32} className="text-brand-500" />
            </div>
            <h2 className="text-lg font-bold text-gray-900 mb-2">라이브 셀러 가입 완료!</h2>
            <p className="text-sm text-gray-600 mb-4 leading-relaxed">
              {registrationResult.message}
            </p>
            <div className="bg-brand-50 rounded-xl p-4 mb-5">
              <div className="flex items-start gap-3">
                <Icon name="Certified" size={20} className="text-brand-600 flex-shrink-0 mt-0.5" />
                <div className="text-left">
                  <p className="text-xs font-semibold text-brand-800 mb-1">승인 절차 안내</p>
                  <ul className="text-[11px] text-brand-700 space-y-1">
                    <li>• 관리자가 회원 정보를 검토합니다</li>
                    <li>• 승인 완료 시 로그인하여 서비스를 이용할 수 있습니다</li>
                    <li>• 일반적으로 1~2 영업일 이내 처리됩니다</li>
                  </ul>
                </div>
              </div>
            </div>
            <Link
              href={SELLER_SERVICE_NAME === "K 라이브 박스" ? "/auth/login?for=business" : "/auth/login"}
              className="btn-primary w-full py-3 text-sm inline-block text-center"
              data-strong
            >
              로그인 페이지로 이동
            </Link>
          </div>
          <BusinessInfoFooter />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-gray-50 px-4 py-8">
      <div className="w-full max-w-md mx-auto">
        <div className="text-center mb-6 relative">
          {flags.brandDecoration && <>
            <Image src="/klivebox/mark.svg" alt="" width={54} height={54}
              className="hidden lg:block absolute top-1 left-2 w-11 h-11 object-contain opacity-65 pointer-events-none select-none" unoptimized aria-hidden="true" />
            <Image src="/klivebox/mark.svg" alt="" width={48} height={48}
              className="hidden lg:block absolute top-3 right-4 w-9 h-9 object-contain opacity-60 pointer-events-none select-none" unoptimized aria-hidden="true" />
          </>}
          <Link href="/" className="inline-block mb-4">
            <BrandLogo className="h-10 w-auto object-contain mx-auto" />
          </Link>
          <h1 className="hq-auth-title text-[19px] font-semibold tracking-[-0.02em] text-gray-900">
            {scope === "buyer" ? `${BUYER_LABEL} 회원가입` : scope === "business" ? "셀러로 시작하기" : "회원가입"}
          </h1>
          {hasReferral && (
            <div className="inline-flex items-center gap-1.5 mt-2 px-3 py-1.5 bg-brand-50 text-brand-600 text-sm rounded-full">
              <Icon name="Gift" size={14} />
              <span className="font-medium">
                {autoFilledShopName
                  ? `${autoFilledShopName} 라이브 셀러 초대로 가입합니다`
                  : sellerRef
                  ? "라이브 셀러 초대를 통해 가입합니다"
                  : "추천인 코드를 통해 가입합니다"}
              </span>
            </div>
          )}
          {typeParam === "seller" && (
            <div className="inline-flex items-center gap-1.5 mt-2 px-3 py-1.5 bg-gray-900 text-white text-sm rounded-full">
              <span className="font-medium">라이브 셀러로 시작하기 — 아래에서 가입 유형을 선택하세요</span>
            </div>
          )}
        </div>

        {/* 2026-11-28 가입 유형 먼저 고르기 — 구매 회원 / 셀러 / 에이전시 (각 한 줄 설명) */}
        {scope && <AuthScopeTabs scope={scope} active="join" keep={{ callbackUrl: searchParams?.get("callbackUrl") ?? null, ref: sellerRef }} />}
        {!sellerRef && scope !== "buyer" && (
          <div className={`grid ${scope === "business" ? (PARTNER_ENABLED ? "grid-cols-3" : "grid-cols-2") : PARTNER_ENABLED ? "grid-cols-2" : "grid-cols-3"} gap-2 ${scope === "business" ? "mb-2" : "mb-5"}`} role="radiogroup" aria-label="가입 유형" data-testid="reg-type">
            {(scope === "business"
              ? [
                  // 셀러로 시작하기: 셀러·파트너·에이전시 (짧은 설명으로 칸 높이를 맞춘다)
                  { value: "SELLER", label: "셀러", desc: "라이브로 판매" },
                  ...(PARTNER_ENABLED ? [{ value: "PARTNER", label: PARTNER_LABEL, desc: "상품·셀러 관리" }] : []),
                  { value: "AGENCY", label: AGENCY_LABEL, desc: "셀러 모집·관리" },
                ]
              : [
                  { value: "BUYER", label: BUYER_LABEL, desc: "셀러를 골라 구독하고 쇼핑해요" },
                  { value: "SELLER", label: "셀러", desc: "라이브로 판매해요 · 승인 필요" },
                  // 2026-11-28 K 라이브 박스: 파트너 직접 가입 신청(최고관리자 승인 후 활동)
                  ...(PARTNER_ENABLED ? [{ value: "PARTNER", label: PARTNER_LABEL, desc: "셀러를 소속으로 두고 상품·수익을 나눠요 · 승인 필요" }] : []),
                  { value: "AGENCY", label: AGENCY_LABEL, desc: "에이전시 계정을 만들고 셀러를 모집해요 · 승인 필요" },
                ]
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={form.role === opt.value}
                onClick={() => { setError(""); setForm({ ...form, role: opt.value }); }}
                className={`flex flex-col justify-start rounded-xl border px-2.5 py-3 text-left transition-all ${form.role === opt.value ? "border-brand-500 bg-brand-50" : "border-gray-200 bg-white hover:border-gray-300"}`}
                data-testid={`reg-type-${opt.value}`}
              >
                <p className="text-[14px] font-bold text-gray-900">{opt.label}</p>
                <p className="mt-0.5 text-[11px] leading-snug text-gray-500 break-keep">{opt.desc}</p>
              </button>
            ))}
          </div>
        )}
        {form.role === "SELLER" && <label className="mb-5 block text-sm font-semibold">판매 방식
          <select className="input-field mt-2" value={form.occupation} onChange={e => setForm({ ...form, occupation: e.target.value })}>
            <option>라이브 커머스 셀러</option><option>공동구매 셀러</option>
          </select>
        </label>}
        {form.role === "SELLER" && form.occupation === "공동구매 셀러" && <label className="mb-5 block text-sm font-semibold">내 공동구매 몰 디자인
          <select className="input-field mt-2" value={form.groupDesign} onChange={e=>setForm({...form, groupDesign:e.target.value})}>
            {storeDesigns.map(d=><option key={d.id} value={d.id}>{d.name} · {d.description}</option>)}
          </select></label>}
        {scope === "business" && !sellerRef && (
          <p className="mb-5 text-center text-[11px] text-gray-500" data-testid="reg-business-guide">셀러·{PARTNER_LABEL}·{AGENCY_LABEL} 모두 가입 후 최고관리자 승인이 필요해요.</p>
        )}
        {form.role === "BUYER" && (
          <p className="-mt-2 mb-4 rounded-xl bg-brand-50 px-3 py-2.5 text-[12px] leading-relaxed text-brand-700" data-testid="reg-buyer-guide">
            가입한 뒤 <b>원하는 셀러 1명</b>을 골라 구독해요. 구독한 셀러가 보내는 쿠폰·추천 링크로 들어오면 특별가로 살 수 있어요.
          </p>
        )}
        {form.role === "AGENCY" ? (
          <AgencySignupForm />
        ) : PARTNER_ENABLED && form.role === "PARTNER" ? (
          <PartnerSignupForm />
        ) : (
        <>
        {/* 2026-12-02 K 라이브 박스: 소셜 가입은 항상 구매 회원으로 만들어진다 → 셀러 가입에는 소셜 버튼을 두지 않는다 */}
        {showSocialSignup && (<>
        <div className="grid grid-cols-3 gap-2 mb-5">
          <button
            type="button"
            onClick={() => handleSocialSignup("kakao")}
            disabled={!enabledOAuth.has("kakao")}
            title={enabledOAuth.has("kakao") ? "카카오로 가입" : "카카오 로그인 설정 미완료"}
            className="flex flex-col items-center gap-1.5 py-3 rounded-xl bg-[#FEE500] hover:bg-[#FDD835] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path d="M12 3C6.477 3 2 6.477 2 10.5c0 2.592 1.677 4.877 4.2 6.2-.13.47-.84 3.03-.87 3.23 0 0-.017.14.074.193.091.053.199.025.199.025.263-.037 3.047-1.987 3.53-2.313.59.083 1.2.165 1.867.165 5.523 0 10-3.477 10-7.5S17.523 3 12 3z" fill="#3C1E1E"/>
            </svg>
            <span className="text-[10px] font-medium text-gray-800">카카오</span>
          </button>
          <button
            type="button"
            onClick={() => handleSocialSignup("naver")}
            disabled={!enabledOAuth.has("naver")}
            title={enabledOAuth.has("naver") ? "네이버로 가입" : "네이버 로그인 설정 미완료"}
            className="flex flex-col items-center gap-1.5 py-3 rounded-xl bg-[#03C75A] hover:bg-[#02B550] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path d="M14.5 12.65L9.3 5H5v14h4.5v-7.65L14.7 19H19V5h-4.5v7.65z" fill="white"/>
            </svg>
            <span className="text-[10px] font-medium text-white">네이버</span>
          </button>
          <button
            type="button"
            onClick={() => handleSocialSignup("google")}
            disabled={!enabledOAuth.has("google")}
            title={enabledOAuth.has("google") ? "Google로 가입" : "Google 로그인 설정 미완료"}
            className="flex flex-col items-center gap-1.5 py-3 rounded-xl bg-white border border-gray-200 hover:bg-gray-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <svg width="20" height="20" viewBox="0 0 24 24">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
            </svg>
            <span className="text-[10px] font-medium text-gray-600">Google</span>
          </button>
        </div>

        <div className="flex items-center gap-3 mb-5">
          <div className="flex-1 h-px bg-gray-200" />
          <span className="text-[11px] text-gray-400 font-medium">이메일로 가입</span>
          <div className="flex-1 h-px bg-gray-200" />
        </div>
        </>)}

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
          <form onSubmit={handleSubmit} className="space-y-3.5" autoComplete="off">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                이름 <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                className="input-field text-sm py-2.5"
                placeholder="이름을 입력하세요"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                autoComplete="off"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                이메일 <span className="text-red-500">*</span>
              </label>
              <input
                type="email"
                className="input-field text-sm py-2.5"
                placeholder="email@example.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                autoComplete="off"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                비밀번호 <span className="text-red-500">*</span>
              </label>
              <input
                type="password"
                className="input-field text-sm py-2.5"
                placeholder="8자 이상 입력하세요"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                minLength={8}
                autoComplete="new-password"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                비밀번호 확인 <span className="text-red-500">*</span>
              </label>
              <input
                type="password"
                className="input-field text-sm py-2.5"
                placeholder="비밀번호를 다시 입력하세요"
                value={form.passwordConfirm}
                onChange={(e) => setForm({ ...form, passwordConfirm: e.target.value })}
                autoComplete="new-password"
                required
              />
            </div>

            {!isHidden("gender") && (
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                성별{" "}
                {isRequired("gender")
                  ? <span className="text-red-500">*</span>
                  : <span className="text-gray-400 font-normal">(선택)</span>}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: "male", label: "남성" },
                  { value: "female", label: "여성" },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setForm({ ...form, gender: opt.value })}
                    className={`py-2.5 rounded-xl border text-sm font-medium transition-all ${
                      form.gender === opt.value
                        ? "border-brand-500 bg-brand-50 text-brand-700"
                        : "border-gray-200 text-gray-600 hover:border-gray-300"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            )}

            {!isHidden("birthday") && (
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                생년월일{" "}
                {isRequired("birthday")
                  ? <span className="text-red-500">*</span>
                  : <span className="text-gray-400 font-normal">(선택)</span>}
              </label>
              <input
                type="date"
                className="input-field text-sm py-2.5"
                value={form.birthday}
                onChange={(e) => setForm({ ...form, birthday: e.target.value })}
                max="9999-12-31"
              />
            </div>
            )}

            {!isHidden("phone") && (
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                휴대전화번호{" "}
                {isRequired("phone")
                  ? <span className="text-red-500">*</span>
                  : <span className="text-gray-400 font-normal">(선택)</span>}
              </label>
              <input
                type="tel"
                inputMode="numeric"
                className="input-field text-sm py-2.5"
                placeholder="01012345678"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                autoComplete="off"
                required={isRequired("phone")}
              />
            </div>
            )}

            {!isHidden("address") && (
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                주소{" "}
                {isRequired("address")
                  ? <span className="text-red-500">*</span>
                  : <span className="text-gray-400 font-normal">(선택)</span>}
              </label>
              <div className="space-y-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    className="input-field text-sm py-2.5 flex-1"
                    placeholder="우편번호"
                    value={form.zipCode}
                    onChange={(e) => setForm({ ...form, zipCode: e.target.value })}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    onClick={openPostcode}
                    className="flex-shrink-0 inline-flex items-center gap-1 px-3 rounded-xl border border-gray-200 text-xs font-medium text-gray-600 hover:border-gray-300 hover:bg-gray-50 transition-colors"
                  >
                    <Icon name="Search" size={14} />
                    주소 검색
                  </button>
                </div>
                <input
                  type="text"
                  className="input-field text-sm py-2.5"
                  placeholder="도로명 주소"
                  value={form.address1}
                  onChange={(e) => setForm({ ...form, address1: e.target.value })}
                  autoComplete="off"
                />
                <input
                  type="text"
                  className="input-field text-sm py-2.5"
                  placeholder="상세주소 (동·호수 등)"
                  value={form.address2}
                  onChange={(e) => setForm({ ...form, address2: e.target.value })}
                  autoComplete="off"
                />
              </div>
            </div>
            )}

            {flags.referral && (
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                추천인 코드 <span className="text-gray-400 font-normal">(선택)</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  className={`input-field text-sm py-2.5 pr-8 ${hasReferral ? "bg-brand-50 border-brand-200 text-brand-700" : ""}`}
                  placeholder="추천인 코드를 입력하세요"
                  value={form.referralCode}
                  onChange={(e) => setForm({ ...form, referralCode: e.target.value })}
                  readOnly={!!refCode}
                />
                {hasReferral && (
                  <Icon name="Check" size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-brand-500" />
                )}
              </div>
              <p className="text-[10px] text-gray-400 mt-1">
                인플루언서 추천인 코드를 입력하면 특별 할인 혜택을 받을 수 있습니다
              </p>
            </div>
            )}

            {form.role === "SELLER" && (
              <div className="bg-brand-50 border border-brand-100 rounded-xl p-3">
                <div className="flex items-start gap-2">
                  <Icon name="Clock" size={14} className="text-brand-600 flex-shrink-0 mt-0.5" />
                  <p className="text-[11px] text-brand-700 leading-relaxed">
                    라이브 셀러 계정은 가입 후 <strong>관리자 승인</strong>이 필요합니다.
                    승인 전까지 라이브 셀러 기능을 이용할 수 없습니다.
                  </p>
                </div>
              </div>
            )}

            {/* 2026-11-28 K 라이브 박스: 셀러가 셀러를 추천하는 '셀러가입 추천인코드'는 받지 않는다 */}
            {form.role === "SELLER" && SELLER_SERVICE_NAME !== "K 라이브 박스" && (
              <div>
                <label className="flex items-center gap-2 cursor-pointer mb-2">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded accent-brand-500"
                    checked={showSellerReferral}
                    onChange={(e) => {
                      setShowSellerReferral(e.target.checked);
                      if (!e.target.checked) {
                        setForm((f) => ({ ...f, sellerReferralCode: "" }));
                        setSellerReferralValid(null);
                        setSellerReferralMentorName(null);
                      }
                    }}
                  />
                  <span className="text-xs font-medium text-gray-600">셀러가입 추천인코드가 있으신가요?</span>
                </label>
                {showSellerReferral && (
                  <div>
                    <div className="relative">
                      <input
                        type="text"
                        className={`input-field text-sm py-2.5 pr-20 uppercase ${
                          sellerReferralValid === true
                            ? "border-green-400 bg-green-50"
                            : sellerReferralValid === false
                            ? "border-red-400 bg-red-50"
                            : ""
                        }`}
                        placeholder="예: KB4K9M2X"
                        value={form.sellerReferralCode}
                        onChange={(e) => {
                          const val = e.target.value.toUpperCase();
                          setForm((f) => ({ ...f, sellerReferralCode: val }));
                          setSellerReferralValid(null);
                          setSellerReferralMentorName(null);
                        }}
                        onBlur={(e) => validateSellerReferralCode(e.target.value)}
                        maxLength={8}
                        autoComplete="off"
                      />
                      <button
                        type="button"
                        onClick={() => validateSellerReferralCode(form.sellerReferralCode)}
                        disabled={sellerReferralValidating || !form.sellerReferralCode.trim()}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-semibold px-2.5 py-1 bg-gray-800 text-white rounded-lg disabled:opacity-40"
                      >
                        {sellerReferralValidating ? "확인 중" : "확인"}
                      </button>
                    </div>
                    {sellerReferralValid === true && sellerReferralMentorName && (
                      <p className="text-[11px] text-green-600 mt-1 flex items-center gap-1">
                        <Icon name="Check" size={12} /> {sellerReferralMentorName} 셀러의 추천코드가 확인되었습니다
                      </p>
                    )}
                    {sellerReferralValid === false && (
                      <p className="text-[11px] text-red-500 mt-1">유효하지 않은 추천인코드입니다.</p>
                    )}
                  </div>
                )}
              </div>
            )}

            {AGENCY_MAIN_TAG && form.role === "SELLER" && (
              <div className="grid gap-2" data-testid="reg-code-box">
                {/* 2026-11-28 '하는 일'은 셀러가 아니라 에이전시가 가입할 때 고른다 */}
                {/* 2026-12-04 파트너 코드·에이전시 코드는 하나만 — 고른 칸만 열린다 */}
                {PARTNER_ENABLED && (
                  <>
                    <p className="text-xs font-medium text-gray-600">
                      소속 코드 <span className="text-gray-400 font-normal">(선택 — {PARTNER_LABEL} 코드와 {AGENCY_LABEL} 코드는 함께 넣을 수 없어요)</span>
                    </p>
                    <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="소속 코드 종류" data-testid="reg-code-kind">
                      {([
                        ["none", "코드 없음"],
                        ["partner", `${PARTNER_LABEL} 코드`],
                        ["agency", `${AGENCY_LABEL} 코드`],
                      ] as const).map(([k, label]) => (
                        <button
                          key={k}
                          type="button"
                          role="radio"
                          aria-checked={codeKind === k}
                          onClick={() => setCodeKind(k)}
                          className={`rounded-lg border px-2 py-2 text-[12px] font-semibold ${codeKind === k ? "border-[#0050c8] bg-[#eef4ff] text-[#0050c8]" : "border-gray-200 bg-white text-gray-600"}`}
                          data-testid={`reg-code-kind-${k}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {bothCodesInLink && (
                      <p className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800" data-testid="reg-code-both-link">
                        링크에 {PARTNER_LABEL} 코드와 {AGENCY_LABEL} 코드가 함께 들어 있어요. 둘 중 하나만 골라 주세요.
                      </p>
                    )}
                  </>
                )}
                {(!PARTNER_ENABLED || codeKind === "agency") && (
                  <label className="text-xs font-medium text-gray-600">
                    {AGENCY_LABEL} 코드 <span className="text-gray-400 font-normal">(선택 — {AGENCY_LABEL}를 통해 가입할 때만)</span>
                    <input
                      type="text"
                      className="input-field text-sm py-2.5 mt-1 uppercase"
                      placeholder="예: A7K2QX"
                      value={form.agencyCode}
                      onChange={(e) => setForm((f) => ({ ...f, agencyCode: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") }))}
                      maxLength={12}
                      autoComplete="off"
                      data-testid="reg-agency-code"
                    />
                  </label>
                )}
                {PARTNER_ENABLED && codeKind === "partner" && (
                  <label className="text-xs font-medium text-gray-600">
                    {PARTNER_LABEL} 코드 <span className="text-gray-400 font-normal">(선택 — 소속 {PARTNER_LABEL}가 있을 때만)</span>
                    <input
                      type="text"
                      className="input-field text-sm py-2.5 mt-1 uppercase"
                      placeholder="예: P8M3TQ"
                      value={form.partnerCode}
                      onChange={(e) => setForm((f) => ({ ...f, partnerCode: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") }))}
                      maxLength={16}
                      autoComplete="off"
                      data-testid="reg-partner-code"
                    />
                  </label>
                )}
              </div>
            )}

            {error && (
              <p className="text-xs text-red-500 bg-red-50 px-3 py-2 rounded-lg">{error}</p>
            )}

            <button
              type="submit"
              onClick={handleSubmit}
              disabled={loading}
              data-strong // 2026-11-26 핵심 버튼은 버튼 톤(연한 색) 제외
              className="w-full py-3 bg-gray-900 text-white text-sm font-semibold rounded-xl hover:bg-gray-800 transition-colors disabled:opacity-50"
            >
              {loading ? "처리 중..." : "회원가입"}
            </button>
          </form>
        </div>
        </>
        )}
        <p className="text-center text-sm text-gray-500 mt-4">
          이미 계정이 있으신가요?{" "}
          <Link href="/auth/login" className="font-bold text-brand-600 hover:underline">
            로그인
          </Link>
        </p>
        <BusinessInfoFooter />
      </div>
    </div>
  );
}
