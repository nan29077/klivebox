"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Check, Loader2 } from "lucide-react";

type Preview =
  | { kind: "SELLER"; shopName: string; discountRate: number; personal?: boolean; phoneHint?: string }
  | { kind: "DEMO"; discountRate: number; message: string }
  | null;

export default function JoinView({
  initialCode,
  initialPhone = "",
  loggedIn,
  member,
  next,
  rates,
  subscribed = null,
}: {
  initialCode: string;
  initialPhone?: string;
  loggedIn: boolean;
  member: { entryType: string; label: string; discountRate: number } | null;
  next: string;
  /** 폐쇄몰 가입 전에 구독해 둔 셀러(있으면 코드 없이 그 셀러 크루로 가입) */
  subscribed?: { shopName: string; discountRate: number } | null;
  rates: {
    sellerDiscountMax: number;
    crewDiscountRate?: number;
    crewPointRate?: number;
  };
}) {
  const router = useRouter();
  const [code, setCode] = useState(initialCode);
  const [preview, setPreview] = useState<Preview>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const clean = code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "");

  // 쿠폰·초대 링크(/mall/j/코드, /mall/join?code=)로 들어온 경우
  const fromLink = !!initialCode;
  const autoTried = useRef(false);
  const [connected, setConnected] = useState(false);
  // 전화번호 확인(카카오·네이버 번호가 없는 회원만): 문자 인증 후 등록을 다시 시도
  const [needPhone, setNeedPhone] = useState<{ auto: boolean; social?: boolean } | null>(null);
  const [phone, setPhone] = useState(initialPhone);
  const [sms, setSms] = useState("");
  const [smsSent, setSmsSent] = useState<{ masked: string; devCode?: string } | null>(null);
  const [smsBusy, setSmsBusy] = useState(false);
  const [smsError, setSmsError] = useState("");

  const check = async (c = clean): Promise<Preview> => {
    setError("");
    setPreview(null);
    if (!c) return null;
    try {
      const r = await fetch(`/api/mall/join?code=${encodeURIComponent(c)}`);
      const d = await r.json();
      if (!r.ok) {
        setError(d.error || "코드를 확인해 주세요.");
        return null;
      }
      setPreview(d);
      return d as Preview;
    } catch {
      setError("연결이 원활하지 않아요. 잠시 후 다시 시도해 주세요.");
      return null;
    }
  };
  useEffect(() => {
    if (!initialCode) return;
    (async () => {
      const p = await check(initialCode.toUpperCase());
      // K 라이브 박스에 이미 로그인한 상태로 링크를 열었다면 따로 가입하지 않고 바로 연결한다.
      if (p && p.kind !== "DEMO" && loggedIn && !member && !autoTried.current) {
        autoTried.current = true;
        await join(true, true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const lastWithCode = useRef(true);
  const join = async (withCode: boolean, auto = false) => {
    lastWithCode.current = withCode;
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/mall/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: withCode ? clean : "" }),
      });
      const d = await r.json();
      if (r.status === 428 && d.needPhone) {
        setNeedPhone({ auto, social: !!d.socialLinked });
        return;
      }
      // 2026-11-28 구독한 셀러가 아닌 셀러의 코드 → 안내 화면(구독 바꾸기 / 유지)으로
      if (r.status === 409 && d.mismatch && withCode && clean) {
        window.location.href = `/mall/join?code=${encodeURIComponent(clean)}`;
        return;
      }
      if (!r.ok) throw new Error(d.error || "등록에 실패했어요.");
      setNeedPhone(null);
      if (auto) {
        // 연결 완료를 잠깐 보여 준 뒤 쇼핑 화면으로 이동
        setConnected(true);
        setTimeout(() => {
          router.replace(next || "/mall");
          router.refresh();
        }, 1400);
        return;
      }
      router.replace(next || "/mall");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const sendSms = async () => {
    setSmsBusy(true);
    setSmsError("");
    try {
      const r = await fetch("/api/mall/phone", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "send", phone }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "인증번호를 보내지 못했어요.");
      setSmsSent({ masked: d.maskedPhone, devCode: d.devCode });
    } catch (e) {
      setSmsError((e as Error).message);
    } finally {
      setSmsBusy(false);
    }
  };
  const verifySms = async () => {
    setSmsBusy(true);
    setSmsError("");
    try {
      const r = await fetch("/api/mall/phone", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "verify", code: sms }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "인증번호를 확인하지 못했어요.");
      const auto = needPhone?.auto ?? false;
      setNeedPhone(null);
      await join(lastWithCode.current, auto);
    } catch (e) {
      setSmsError((e as Error).message);
    } finally {
      setSmsBusy(false);
    }
  };

  const locked = member && member.entryType !== "NONE";
  const backPath = `/mall/join?code=${clean}${next ? `&next=${encodeURIComponent(next)}` : ""}`;
  // 몰은 소셜 로그인 없이 이메일로만 가입·로그인한다 (2026-11-22)
  const loginHref = `/mall/login?callbackUrl=${encodeURIComponent(backPath)}`;
  const signupHref = `/mall/signup?mode=buyer&code=${encodeURIComponent(clean)}`;

  return (
    <div className="mx-auto max-w-md px-4 py-10">
      <p className="text-xs font-bold tracking-widest text-[#c2185b]">
        CREW CODE
      </p>
      <h1 className="mt-2 text-2xl font-bold leading-snug text-gray-900">
        코드를 입력하면
        <br />
        회원가로 쇼핑할 수 있어요
      </h1>

      {needPhone && !connected ? (
        <div className="mt-8 rounded-2xl border border-gray-200 bg-white p-5">
          <p className="text-base font-bold text-gray-900">휴대폰 번호를 한 번만 확인할게요</p>
          <p className="mt-1 text-xs leading-relaxed text-gray-600">
            몰 회원은 전화번호 1개당 1명만 등록할 수 있어요. 카카오·네이버로 받은 번호가 없어서 문자로 한 번 확인해요.
            {preview && preview.kind === "SELLER" && preview.personal && preview.phoneHint ? ` 이 초대는 ${preview.phoneHint} 번호로 받으신 분만 쓸 수 있어요.` : ""}
          </p>
          <div className="mt-4 flex gap-2">
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              inputMode="tel"
              autoComplete="tel"
              placeholder="010-1234-5678"
              className="h-12 min-w-0 flex-1 rounded-xl border border-gray-200 px-4 text-base outline-none focus:border-[#0050c8]"
            />
            <button type="button" onClick={sendSms} disabled={smsBusy || !phone.trim()} className="h-12 shrink-0 whitespace-nowrap rounded-xl border border-[#0050c8] px-4 text-sm font-bold text-[#0050c8] disabled:opacity-50">
              {smsSent ? "다시 받기" : "인증번호 받기"}
            </button>
          </div>
          {smsSent && (
            <>
              <p className="mt-2 text-xs text-gray-600">
                {smsSent.masked} 번호로 인증번호를 보냈어요. 3분 안에 입력해 주세요.
                {smsSent.devCode ? ` (개발용 인증번호: ${smsSent.devCode})` : ""}
              </p>
              <div className="mt-2 flex gap-2">
                <input
                  value={sms}
                  onChange={(e) => setSms(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="인증번호 6자리"
                  className="h-12 min-w-0 flex-1 rounded-xl border border-gray-200 px-4 text-base tracking-widest outline-none focus:border-[#0050c8]"
                />
                <button type="button" onClick={verifySms} disabled={smsBusy || sms.length !== 6} className="h-12 shrink-0 whitespace-nowrap rounded-xl bg-[#0050c8] px-4 text-sm font-bold text-white disabled:bg-gray-300">
                  {smsBusy ? "확인 중…" : "확인하고 등록"}
                </button>
              </div>
            </>
          )}
          {smsError && <p className="mt-2 text-sm font-semibold text-[#c2185b]">{smsError}</p>}
        </div>
      ) : connected && preview && preview.kind !== "DEMO" ? (
        <div className="mt-8 rounded-2xl bg-[#eff5ff] p-6 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#0050c8] text-white">
            <Check className="h-6 w-6" />
          </span>
          <p className="mt-3 text-lg font-bold text-gray-900">
            K 라이브 박스 계정으로 연결됐어요
          </p>
          <p className="mt-1 text-sm text-gray-700">
            지금부터 모든 상품 {preview.discountRate}% 회원가로 쇼핑할 수 있어요.
          </p>
          <Link
            href={next || "/mall"}
            className="mt-4 inline-block rounded-xl bg-[#0050c8] px-5 py-2.5 text-sm font-bold text-white"
          >
            쇼핑 시작하기
          </Link>
        </div>
      ) : busy && fromLink && loggedIn && !member && !error ? (
        <div className="mt-8 flex items-center justify-center gap-2 rounded-2xl bg-[#eff5ff] p-6 text-sm font-semibold text-[#0050c8]">
          <Loader2 className="h-4 w-4 animate-spin" /> K 라이브 박스 계정으로 연결하는 중…
        </div>
      ) : locked ? (
        <div className="mt-8 rounded-2xl bg-[#eff5ff] p-5">
          <p className="flex items-center gap-2 text-sm font-bold text-[#0050c8]">
            <Check className="h-4 w-4" /> {member!.label}로 등록되어 있어요
          </p>
          {member!.entryType === "SELF" ? (
            // 셀러 계정은 코드 등록이 필요 없다 — 크루용 '소속 변경' 안내 대신 셀러 안내 (2026-11-25)
            <p className="mt-1 text-sm text-gray-700">
              셀러 계정은 코드 등록 없이 셀러 구매가 {member!.discountRate}%로 쇼핑할 수 있어요. 내 쿠폰을 만들어
              회원을 모으려면{" "}
              <Link href="/seller/mall/codes" className="font-semibold underline">
                셀러 대시보드 · 쿠폰·코드
              </Link>
              로 가세요.
            </p>
          ) : (
            <p className="mt-1 text-sm text-gray-700">
              지금 회원가 {member!.discountRate}% 할인이 적용돼요. 소속 셀러는 K 라이브 박스에서 다른 셀러를
              구독하면 30일에 한 번 바꿀 수 있어요.
            </p>
          )}
          <Link
            href={next || "/mall"}
            className="mt-4 inline-block rounded-xl bg-[#0050c8] px-5 py-2.5 text-sm font-bold text-white"
          >
            쇼핑 계속하기
          </Link>
        </div>
      ) : (
        <>
          {loggedIn && subscribed && !preview && (
            <div className="mt-8 rounded-2xl border border-[#cfe0ff] bg-[#eff5ff] p-5" data-testid="join-subscribed">
              <p className="text-sm text-gray-800">
                구독 중인 <b>{subscribed.shopName}</b> 셀러의 크루로 바로 가입할 수 있어요.
              </p>
              <p className="mt-1 text-2xl font-bold text-[#0050c8]">모든 상품 {subscribed.discountRate}% 할인</p>
              <button
                onClick={() => join(false)}
                disabled={busy}
                className="mt-4 h-12 w-full rounded-xl bg-[#0050c8] text-sm font-bold text-white disabled:bg-gray-300"
              >
                {busy ? "등록 중…" : "구독한 셀러로 가입하기"}
              </button>
              <p className="mt-3 text-center text-xs text-gray-500">다른 셀러의 쿠폰·코드가 있다면 아래에 입력해 주세요.</p>
            </div>
          )}
          <div className="mt-8 flex gap-2">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && check()}
              placeholder="셀러 쿠폰·코드"
              autoCapitalize="characters"
              className="h-12 min-w-0 flex-1 rounded-xl border border-gray-200 px-4 text-base font-semibold uppercase tracking-wider outline-none placeholder:font-normal placeholder:normal-case placeholder:tracking-normal focus:border-[#0050c8]"
            />
            <button
              onClick={() => check()}
              className="h-12 shrink-0 whitespace-nowrap rounded-xl border border-[#0050c8] px-4 text-sm font-bold text-[#0050c8]"
            >
              확인
            </button>
          </div>
          {error && (
            <p className="mt-2 text-sm font-semibold text-[#c2185b]">{error}</p>
          )}
          {preview && (
            <div className="mt-4 rounded-2xl border border-[#ffd2d7] bg-[#fff0f2] p-5">
              {preview.kind === "SELLER" && (
                <p className="text-sm text-gray-800">
                  <b>{preview.shopName}</b> 셀러의 크루로 등록돼요.
                </p>
              )}
              {preview.kind === "SELLER" && preview.personal && (
                <p className="mt-1 text-xs font-semibold text-gray-700">
                  {preview.phoneHint ? `${preview.phoneHint} 번호로 받은 ` : ""}1인 전용 초대예요. 이 번호의 계정으로 한 번만 등록할 수 있어요.
                </p>
              )}
              {preview.kind === "DEMO" && (
                <p className="text-sm text-gray-800">{preview.message}</p>
              )}
              <p className="mt-1 text-2xl font-bold text-[#0050c8]">
                모든 상품 {preview.discountRate}% 할인
              </p>
              <p className="mt-1 text-xs text-gray-600">
                이 셀러가 내 셀러가 돼요. 내 셀러는 셀러 구독으로 30일에 한 번 바꿀 수 있어요.
              </p>
              {preview.kind !== "DEMO" &&
                (loggedIn ? (
                  <button
                    onClick={() => join(true)}
                    disabled={busy}
                    className="mt-4 h-12 w-full rounded-xl bg-[#0050c8] text-sm font-bold text-white disabled:bg-gray-300"
                  >
                    {busy ? "등록 중…" : "이 코드로 등록하기"}
                  </button>
                ) : (
                  <div className="mt-4 space-y-2">
                    <Link
                      href={signupHref}
                      className="block h-12 w-full rounded-xl bg-[#0050c8] text-center text-sm font-bold leading-[48px] text-white"
                      data-testid="join-signup"
                    >
                      이메일로 가입하고 등록하기
                    </Link>
                    <Link
                      href={loginHref}
                      className="block h-12 w-full rounded-xl border border-[#0050c8] bg-white text-center text-sm font-bold leading-[46px] text-[#0050c8]"
                    >
                      이미 회원이면 로그인하고 등록하기
                    </Link>
                  </div>
                ))}
            </div>
          )}
          <ul className="mt-8 space-y-3 text-sm text-gray-700">
            <li className="flex gap-2">
              <span className="font-bold text-[#0050c8]">01</span> 셀러 코드 ·
              쿠폰으로 오면 회원 할인(최대 {rates.sellerDiscountMax}%)
            </li>
            <li className="flex gap-2">
              <span className="font-bold text-[#0050c8]">02</span> 이메일로 가입한 뒤
              휴대폰 번호를 한 번 확인하면 등록돼요
            </li>
            <li className="flex gap-2">
              <span className="font-bold text-[#0050c8]">03</span> 한 사람당 한
              계정만 등록할 수 있어요(전화번호 기준)
            </li>
          </ul>
          {/* 쿠폰·코드·초대 링크로만 가입한다(2026-11-24 — 셀러 구독만으로는 가입 불가). 가입 전에는 정상가로 둘러보기만 가능 */}
          <p className="mt-8 text-center text-xs text-gray-500">
            쿠폰·코드는 구독한 셀러에게 받을 수 있어요. 가입 전에는 정상가로 둘러볼 수 있어요.
          </p>
          {!loggedIn && !preview && (
            <Link
              href={loginHref}
              className="mt-8 block text-center text-sm font-semibold text-[#0050c8]"
            >
              로그인하기
            </Link>
          )}
        </>
      )}
    </div>
  );
}
