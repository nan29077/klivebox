"use client";

import { Icon } from "@/components/shared/Icon";
import BrandLogo from "@/components/shared/BrandLogo";


import { useEffect, useState } from "react";
import Link from "next/link";
import { signIn, signOut, getProviders } from "next-auth/react";
import { Loader2, CheckCircle2, ShieldAlert, Globe, Copy, Check, Landmark } from "lucide-react";
import { PAY_BLOCK, checkPayGate } from "@/lib/formPayGuard";
import { installSeedpayCallbacks, loadSeedpayScript } from "@/lib/seedpayPgBridge";
import { browserTimeZone, judgeOverseas } from "@/lib/overseasAccess";
import { copyText } from "@/lib/clipboard";

const won = (n: number) => (Number(n) || 0).toLocaleString("ko-KR");

/**
 * 셀러가 문자로 보낸 결제 링크로 열리는 카드 결제 페이지.
 *
 * 문자를 받은 사람이 작은 화면에서 처음 보는 화면이므로
 * "무엇을 얼마에 결제하는지" 가 한눈에 들어오는 것을 최우선으로 한다.
 *
 * ★ 로그인 필수 — 주문서를 쓴 계정으로만 결제할 수 있다.
 *   비로그인 : 간편로그인 안내
 *   다른 계정: 결제 차단 + 계정 바꾸기 안내
 *   작성자 기록이 없는 옛 주문서는 로그인만 하면 결제되고, 그때 작성자로 기록된다.
 */
export default function FormPayClient({
  token,
  title,
  buyerName,
  sellerMemo,
  shopName,
  amount,
  shippingNotice,
  alreadyPaid,
  viewerId,
  ownerId,
  serverCountry = null,
  bank = null,
}: {
  token: string;
  title: string;
  buyerName: string;
  sellerMemo: string;
  shopName: string;
  amount: number;
  /** 나눠 결제한 주문의 배송비 안내 (없으면 null) */
  shippingNotice?: string | null;
  alreadyPaid: boolean;
  /** 지금 이 화면을 보고 있는 로그인 계정 (없으면 null) */
  viewerId: string | null;
  /** 주문서를 작성한 계정 (옛 주문서는 null) */
  ownerId: string | null;
  /** 프록시·CDN 이 알려준 접속 국가 코드 (없으면 null — 브라우저 시간대로 판단) */
  serverCountry?: string | null;
  /** 셀러 입금 계좌 — 해외 접속자에게 카드 대신 계좌이체를 안내할 때 쓴다 */
  bank?: { bankName: string | null; bankAccount: string | null; bankHolder: string | null } | null;
}) {
  const [starting, setStarting] = useState(false);
  const [payError, setPayError] = useState("");

  // ── 해외 접속 안내 ─────────────────────────────────────────
  // 국내 PG 는 해외 IP 를 403 으로 막고 국내 카드만 받는다. 결제하기를 눌러 PG 의
  // 403 페이지를 보는 대신, 여기서 먼저 계좌이체를 안내한다.
  // 시간대는 브라우저에서만 알 수 있어 마운트 후에 판단한다(서버 렌더 시점엔 국내로 둔다).
  const [overseas, setOverseas] = useState(false);
  // 안내를 보고도 "한국 카드가 있다" 고 한 사람은 카드결제로 진행한다
  const [forceCard, setForceCard] = useState(false);
  useEffect(() => {
    const j = judgeOverseas({ country: serverCountry, timeZone: browserTimeZone() });
    setOverseas(j.overseas);
  }, [serverCountry]);

  // PC 결제창(iframe)은 인증 결과를 이 화면으로 넘긴다 — 받아 줄 스크립트·콜백이 없으면
  // 카드 인증을 마쳐도 결과가 서버로 가지 않아 결제창이 멈춘다.
  useEffect(() => {
    loadSeedpayScript().catch(() => {});
    return installSeedpayCallbacks({
      onCancel: () => {
        closePayModal();
        setStarting(false);
      },
      onFail: () => {
        closePayModal();
        setStarting(false);
        setPayError("결제가 완료되지 않았습니다. 다시 시도해 주세요.");
      },
    });
  }, []);

  // 서버(form-launch)와 같은 규칙으로 판정한다 — 안내 문구가 어긋나지 않게.
  const gate = checkPayGate({
    viewerId,
    ownerId,
    paymentStatus: alreadyPaid ? "PAID" : "PENDING",
    amount,
  });
  const needLogin = gate.reason === PAY_BLOCK.NEED_LOGIN;
  const wrongAccount = gate.reason === PAY_BLOCK.WRONG_ACCOUNT;
  const canPay = gate.ok;

  const startPay = async () => {
    if (starting || alreadyPaid || amount <= 0 || !canPay) return;
    setStarting(true);
    setPayError("");

    const isMobile = /Mobi|Android|iPhone|iPad|iPod|BlackBerry|Windows Phone/i.test(
      navigator.userAgent,
    );

    // 모바일 SeedPay 결제창은 리다이렉트 기반이라 전체 페이지로 띄운다.
    if (isMobile) {
      window.location.href = `/api/payments/seedpay/form-launch?token=${encodeURIComponent(token)}&amount=${Math.round(amount)}&full=1`;
      return;
    }
    try {
      await loadSeedpayScript();
    } catch {
      setStarting(false);
      setPayError("결제 모듈을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.");
      return;
    }
    openPayModal(`/api/payments/seedpay/form-launch?token=${encodeURIComponent(token)}&amount=${Math.round(amount)}`, () =>
      setStarting(false),
    );
  };

  return (
    <div className="min-h-screen bg-[#f8faff] flex items-center justify-center px-5 py-8">
      <div className="w-full max-w-[400px]">
        <div className="bg-white rounded-3xl border border-brand-200 shadow-[0_10px_40px_rgba(120,90,20,0.10)] overflow-hidden">
          {/* 헤더 — 작은 주문서 스티커 + 어느 셀러샵이 보낸 결제인지 표시 */}
          <div className="bg-[#f8faff] border-b border-brand-200 px-6 pt-6 pb-5 text-center">
            <OrderSticker />
            <p className="mt-2.5 text-[18px] font-extrabold text-gray-900 tracking-tight break-keep">
              {shopName || "주문서 주문"}
            </p>
            <p className="mt-1 text-[12px] font-semibold text-[#96601b]">
              {shopName ? "셀러샵에서 보낸 결제 요청이에요" : "보내드린 주문서로 결제를 진행해 주세요"}
            </p>
            <BrandLogo className="h-6 w-auto mx-auto mt-3" />
          </div>

          <div className="px-5 py-5 sm:px-6 sm:py-6">
            {/* 금액 — 화면의 주인공 */}
            <div className="text-center pt-1 pb-4">
              <p className="text-[12px] font-bold text-gray-400 tracking-wide">결제 금액</p>
              <p className="mt-1.5 text-[40px] leading-none font-extrabold text-[#0042a6] tabular-nums break-keep">
                {won(amount)}
                <span className="text-[20px] font-bold ml-1">원</span>
              </p>
              {shippingNotice && (
                <p className="mt-3 rounded-xl bg-brand-50 px-4 py-3 text-[12.5px] font-semibold leading-relaxed text-brand-800 break-keep" data-shipping-notice>
                  {shippingNotice}
                </p>
              )}
            </div>

            {/* 주문서 내용 — 제목 · 셀러 메모 · 주문자를 한 덩어리로 */}
            <div className="rounded-2xl bg-[#f8faff]/70 border border-brand-100 px-4 py-4">
              <p className="text-[10.5px] font-bold text-brand-600 tracking-wide">주문서</p>
              <h1 className="text-[14.5px] font-bold text-gray-900 mt-1 leading-relaxed break-words">
                {title}
              </h1>

              {/* 셀러 메모 — 셀러가 남긴 경우에만 */}
              {sellerMemo.trim() && (
                <div className="mt-3 rounded-xl bg-white border border-brand-200 px-3.5 py-3">
                  <p className="text-[10.5px] font-bold text-[#96601b] tracking-wide mb-1">셀러 메모</p>
                  <p className="text-[12.5px] text-gray-700 leading-relaxed whitespace-pre-wrap break-words">
                    {sellerMemo}
                  </p>
                </div>
              )}

              {buyerName && (
                <div className="flex items-center justify-between mt-3 pt-3 border-t border-brand-100">
                  <span className="text-[12.5px] text-gray-400">주문자</span>
                  <span className="text-[13.5px] font-semibold text-gray-700">{buyerName}</span>
                </div>
              )}
            </div>

            {alreadyPaid ? (
              <div className="mt-6 flex flex-col items-center gap-1.5 rounded-2xl bg-emerald-50 border border-emerald-200 py-7">
                <CheckCircle2 size={32} className="text-emerald-500" />
                <p className="text-[15px] font-bold text-emerald-700">결제가 완료되었습니다</p>
                <p className="text-[12px] text-emerald-600/80">셀러가 배송을 준비합니다</p>
              </div>
            ) : needLogin ? (
              <LoginPanel shopName={shopName} />
            ) : wrongAccount ? (
              <WrongAccountPanel />
            ) : amount <= 0 ? (
              <p className="mt-6 text-center text-[13px] text-gray-400">
                결제 금액이 아직 설정되지 않았습니다.
              </p>
            ) : overseas && !forceCard ? (
              <OverseasPanel
                amount={amount}
                buyerName={buyerName}
                shopName={shopName}
                bank={bank}
                onUseCard={() => setForceCard(true)}
              />
            ) : (
              <button
                onClick={startPay}
                disabled={starting}
                className="mt-6 w-full py-4 bg-[#1f66d6] hover:bg-[#0050c8] active:bg-[#0042a6] active:scale-[0.99] disabled:opacity-60 text-white font-extrabold text-[16px] rounded-full transition-all flex items-center justify-center gap-2 shadow-[0_8px_20px_rgba(0,80,200,0.35)]"
              >
                {starting ? <Loader2 size={18} className="animate-spin" /> : null}
                {starting ? "결제창을 여는 중..." : `${won(amount)}원 결제하기`}
              </button>
            )}

            {payError && (
              <p className="mt-3 text-center text-[12.5px] font-semibold text-red-500 break-keep">
                {payError}
              </p>
            )}

            <p className="mt-4 text-center text-[11px] text-gray-400 leading-relaxed">
              카드 결제창은 결제대행사에서 안전하게 처리됩니다
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * 해외 접속 — 카드 대신 계좌이체 안내.
 * 국내 PG 는 해외 IP 를 막고(403) 국내 카드만 받으므로, 결제하기 대신 셀러 계좌를 보여 준다.
 * 판별이 틀릴 수 있어(한국 카드를 가진 체류자 등) 카드결제로 넘어갈 길은 남겨 둔다.
 */
function OverseasPanel({
  amount,
  buyerName,
  shopName,
  bank,
  onUseCard,
}: {
  amount: number;
  buyerName: string;
  shopName: string;
  bank: { bankName: string | null; bankAccount: string | null; bankHolder: string | null } | null;
  onUseCard: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const hasBank = Boolean(bank?.bankName && bank?.bankAccount);
  const copy = async () => {
    if (!hasBank) return;
    const ok = await copyText(`${bank!.bankName} ${bank!.bankAccount}`);
    if (!ok) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="mt-6 rounded-2xl bg-[#f8faff] border border-brand-200 px-4 py-5">
      <div className="flex items-start gap-2.5">
        <Globe size={18} className="text-[#0042a6] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-[15px] font-extrabold text-gray-900 break-keep">
            해외에서는 카드결제가 되지 않아요
          </p>
          <p className="text-[12px] text-[#96601b] mt-1 leading-relaxed break-keep">
            국내 결제대행사는 해외 접속과 해외 발급 카드를 받지 않습니다.
            아래 계좌로 입금해 주시면 {shopName || "셀러"}가 확인 후 결제 완료로 처리해 드려요.
          </p>
        </div>
      </div>

      <div className="mt-4 rounded-xl bg-white border border-brand-200 overflow-hidden">
        <div className="px-3.5 py-2 bg-brand-100 border-b border-brand-200 flex items-center gap-1.5">
          <Landmark size={13} className="text-brand-800" />
          <p className="text-[11.5px] font-bold text-brand-800">입금 계좌</p>
        </div>
        <div className="px-3.5 py-3">
          {hasBank ? (
            <>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-bold text-gray-900 break-all">
                    {bank!.bankName} {bank!.bankAccount}
                  </p>
                  <p className="text-[11.5px] text-gray-500 mt-0.5">
                    예금주 {bank!.bankHolder || shopName || "-"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={copy}
                  className="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-full bg-brand-500 hover:bg-brand-600 text-white text-[12px] font-bold transition-colors"
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                  {copied ? "복사됨" : "복사"}
                </button>
              </div>
              <div className="mt-3 pt-3 border-t border-brand-100 flex items-center justify-between">
                <span className="text-[12.5px] text-gray-400">입금 금액</span>
                <span className="text-[15px] font-extrabold text-[#0042a6] tabular-nums">{won(amount)}원</span>
              </div>
              <p className="text-[11px] text-brand-700/80 mt-2.5 leading-relaxed break-keep">
                입금자명을 &lsquo;{buyerName || "주문자명"}&rsquo; 으로 해주시면 확인이 빠릅니다.
                해외 송금은 수수료가 붙을 수 있으니 입금 금액이 모자라지 않게 보내 주세요.
              </p>
            </>
          ) : (
            <p className="text-[12.5px] text-gray-600 leading-relaxed break-keep">
              {shopName || "셀러"}가 아직 입금 계좌를 등록하지 않았습니다. 셀러에게 계좌이체 입금 계좌를 문의해 주세요.
            </p>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onUseCard}
        className="mt-4 w-full text-center text-[12px] font-semibold text-gray-500 underline underline-offset-2 hover:text-gray-700"
      >
        한국에서 발급한 카드가 있어요 · 그래도 카드결제 시도
      </button>
      <p className="mt-1.5 text-center text-[10.5px] text-gray-400 leading-relaxed break-keep">
        해외 IP 에서는 결제창이 열리지 않을 수 있습니다 (403 오류)
      </p>
    </div>
  );
}

/** 비로그인 — 셀러샵 로그인 게이트와 같은 톤 */
function LoginPanel({ shopName }: { shopName: string }) {
  const [providers, setProviders] = useState<Record<string, unknown> | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getProviders()
      .then((p) => alive && setProviders((p as Record<string, unknown>) ?? {}))
      .catch(() => alive && setProviders({}));
    return () => {
      alive = false;
    };
  }, []);

  const callbackUrl = typeof window !== "undefined" ? window.location.href : "/";
  const start = (provider: string) => {
    setPending(provider);
    signIn(provider, { callbackUrl });
  };

  const hasKakao = !providers || Boolean((providers as any).kakao);
  const hasNaver = !providers || Boolean((providers as any).naver);
  const hasSocial = hasKakao || hasNaver;

  return (
    <div className="mt-6 rounded-2xl bg-[#f8faff] border border-brand-200 px-4 py-6">
      <p className="text-center text-[15px] font-extrabold text-gray-900 break-keep">
        주문하신 분 확인이 필요해요
      </p>
      <p className="text-center text-[12px] text-[#96601b] mt-1">간편 로그인으로 3초면 끝나요</p>
      {shopName && (
        <p className="text-center mt-2.5">
          <span className="inline-block px-3 py-1 rounded-full bg-white border border-brand-200 text-[11.5px] font-semibold text-brand-700">
            {shopName}
          </span>
        </p>
      )}

      <div className="mt-4 space-y-2.5">
        {hasKakao && (
          <button
            onClick={() => start("kakao")}
            disabled={pending !== null}
            className="w-full h-[50px] rounded-full bg-[#FEE500] hover:brightness-95 disabled:opacity-70 text-[#3C1E1E] text-[14.5px] font-extrabold transition-all flex items-center justify-center gap-2"
          >
            {pending === "kakao" ? <Loader2 size={16} className="animate-spin" /> : null}
            카카오로 계속하기
          </button>
        )}
        {hasNaver && (
          <button
            onClick={() => start("naver")}
            disabled={pending !== null}
            className="w-full h-[50px] rounded-full bg-[#03C75A] hover:brightness-95 disabled:opacity-70 text-white text-[14.5px] font-extrabold transition-all flex items-center justify-center gap-2"
          >
            {pending === "naver" ? <Loader2 size={16} className="animate-spin" /> : null}
            네이버로 계속하기
          </button>
        )}
        {/* 소셜 로그인 키가 없는 환경 대비 */}
        {!hasSocial && (
          <Link
            href={`/auth/login?callbackUrl=${encodeURIComponent(callbackUrl)}`}
            className="block text-center w-full h-[50px] leading-[50px] rounded-full bg-brand-500 hover:bg-brand-600 text-white text-[14.5px] font-extrabold transition-colors"
          >
            로그인하고 계속하기
          </Link>
        )}
      </div>

      <p className="text-center text-[11px] text-gray-400 mt-4 leading-relaxed break-keep">
        주문서를 작성하신 계정으로 로그인해 주세요
      </p>
    </div>
  );
}

/** 로그인은 했지만 주문서를 쓴 계정이 아닐 때 */
function WrongAccountPanel() {
  const [pending, setPending] = useState(false);

  const switchAccount = async () => {
    setPending(true);
    const back = typeof window !== "undefined" ? window.location.href : "/";
    // 지금 계정을 로그아웃하고 같은 결제 링크로 돌아온다
    await signOut({ redirect: false });
    window.location.href = back;
  };

  return (
    <div className="mt-6 rounded-2xl bg-red-50 border border-red-200 px-4 py-6 text-center">
      <div className="w-12 h-12 mx-auto rounded-2xl bg-white border border-red-200 flex items-center justify-center">
        <ShieldAlert size={26} className="text-red-500" />
      </div>
      <p className="text-[15px] font-extrabold text-red-700 mt-2.5 break-keep">
        주문하신 분 계정이 아니에요
      </p>
      <p className="text-[12.5px] text-red-600/85 mt-1.5 leading-relaxed break-keep">
        결제는 주문서를 작성하신 분만 하실 수 있습니다.
        <br />
        주문하실 때 쓰신 계정으로 다시 로그인해 주세요.
      </p>
      <button
        onClick={switchAccount}
        disabled={pending}
        className="mt-4 w-full h-[50px] rounded-full bg-white border border-red-300 hover:bg-red-100 disabled:opacity-60 text-red-700 text-[14px] font-extrabold transition-colors flex items-center justify-center gap-2"
      >
        {pending ? <Loader2 size={16} className="animate-spin" /> : null}
        다른 계정으로 로그인
      </button>
    </div>
  );
}

/** 노이미지 스티커(public/no-image.svg)와 같은 프레임 톤 — 아이콘만 주문서로 교체 */
function OrderSticker() {
  return (
    <div
      className="w-[84px] h-[66px] mx-auto rounded-xl bg-white border-4 border-[#1f66d6] flex items-center justify-center"
      role="img"
      aria-label="주문서"
    >
      <Icon name="FileText" size={32} className="text-gray-900" />
    </div>
  );
}

function closePayModal() {
  document.getElementById("pg_pay_wrap")?.remove();
}

/** 데스크톱 결제창 모달 — same-origin launch endpoint 를 iframe 으로 로드한다. */
function openPayModal(launchPath: string, onClose: () => void) {
  closePayModal();

  const wrap = document.createElement("div");
  wrap.id = "pg_pay_wrap";
  wrap.style.cssText =
    "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;";

  const win = document.createElement("div");
  win.style.cssText =
    "position:relative;width:100%;max-width:440px;height:min(90vh,700px);background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.3);";

  const iframe = document.createElement("iframe");
  iframe.id = "pg_pay_frame";
  iframe.name = "pg_pay_frame";
  iframe.setAttribute("frameborder", "no");
  iframe.setAttribute("scrolling", "no");
  iframe.style.cssText = "width:100%;height:100%;border:0;display:block;background:#fff;";
  iframe.src = launchPath;

  const close = document.createElement("button");
  close.type = "button";
  close.innerHTML = "&times;";
  close.setAttribute("aria-label", "결제창 닫기");
  close.style.cssText =
    "position:absolute;top:8px;left:8px;z-index:2;width:32px;height:32px;border:0;border-radius:50%;background:rgba(0,0,0,.55);color:#fff;font-size:20px;line-height:1;cursor:pointer;";
  close.onclick = () => {
    wrap.remove();
    onClose();
  };

  win.appendChild(iframe);
  win.appendChild(close);
  wrap.appendChild(win);
  document.body.appendChild(wrap);
}
