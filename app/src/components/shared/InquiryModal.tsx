"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X, Send, CheckCircle, ShoppingBag, Store, ChevronRight, ArrowLeft, Phone } from "lucide-react";
import { useShopChrome } from "@/components/shared/ShopChromeProvider";
import {
  CONSULT_INTERESTS,
  CONSULT_INTEREST_LABEL,
  CONSULT_NAME_MAX,
  CONSULT_URL_MAX,
  INTRO_MESSAGE_MAX,
  cleanChannelUrl,
  type ConsultInterest,
  type IntroSource,
} from "@/lib/inquirySource";
import { telHref } from "@/lib/platformInfo";

interface InquiryModalProps {
  onClose: () => void;
  // 어느 버튼에서 열었는지 (최고관리자 문의 관리 > 가입 상담 상세에 표시)
  source?: IntroSource;
  // 셀러샵 하단처럼 셀러를 확실히 아는 곳에서 연 경우 그 셀러샵 주소
  shopSlug?: string | null;
  // 셀러샵 하단에서 열었을 때 — 구매자를 판매자 고객센터로 돌려보내는 데 쓴다
  shopName?: string | null;
  shopCsPhone?: string | null;
  shopCsHours?: string | null;
}

// choose: 셀러샵 하단에서 열었을 때 "구매자 / 셀러" 먼저 고르는 화면
// buyer : 구매자 → 판매자 고객센터·주문내역 안내 (폼 없음)
type Step = "choose" | "buyer" | "form" | "done";

export default function InquiryModal({ onClose, source, shopSlug, shopName, shopCsPhone, shopCsHours }: InquiryModalProps) {
  const pathname = usePathname() ?? "";
  const { shop } = useShopChrome();
  const [step, setStep] = useState<Step>(source === "SHOP_FOOTER" ? "choose" : "form");
  const fromShop = source === "SHOP_FOOTER";
  const slug = shopSlug || shop?.slug || null;
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<{
    interest: ConsultInterest; name: string; contact: string; channelUrl: string;
    message: string; agree: boolean; hp: string;
  }>({
    interest: "UNDECIDED",
    name: "",
    contact: "",
    channelUrl: "",
    message: "",
    agree: false,
    hp: "",
  });
  // 입력을 시작한 뒤에는 바깥 클릭으로 닫히지 않게 (실수로 닫혀 입력이 날아가는 것 방지)
  const dirty = step === "form" && !!(form.name.trim() || form.contact.trim() || form.channelUrl.trim() || form.message.trim());

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape" && !dirty) onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose, dirty]);
  const [errors, setErrors] = useState<Record<string, string>>({});



  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, []);

  const validate = () => {
    const errs: Record<string, string> = {};
    const digits = form.contact.replace(/[^0-9]/g, "");
    if (!form.name.trim()) errs.name = "셀러명/상호를 입력해주세요";
    if (!form.contact.trim()) errs.contact = "연락처를 입력해주세요";
    else if (!/^[0-9-]+$/.test(form.contact) || digits.length < 9 || digits.length > 11) errs.contact = "연락처를 확인해주세요 (예: 010-1234-5678)";
    if (!form.channelUrl.trim()) errs.channelUrl = "방송 채널 주소를 입력해주세요";
    else if (!cleanChannelUrl(form.channelUrl)) errs.channelUrl = "주소 형식을 확인해주세요 (예: youtube.com/@채널명)";
    if (!form.agree) errs.agree = "개인정보 수집·이용에 동의해주세요";
    return errs;
  };

  const handleSubmit = async () => {
    const errs = validate();
    if (Object.keys(errs).length > 0) { setErrors(errs); return; }
    setLoading(true);
    try {
      const res = await fetch("/api/inquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          interest: form.interest,
          name: form.name.trim(),
          contact: form.contact.trim(),
          channelUrl: form.channelUrl.trim(),
          message: form.message,
          privacyAgreed: form.agree,
          hp_note: form.hp,
          source: source ?? null,
          shopSlug: slug,
          pagePath: pathname || null,
        }),
      });
      if (res.ok) {
        setStep("done");
      } else {
        const data = await res.json().catch(() => null);
        setErrors({ submit: data?.error || "제출 중 오류가 발생했습니다." });
      }
    } catch {
      setErrors({ submit: "네트워크 오류가 발생했습니다." });
    } finally {
      setLoading(false);
    }
  };

  // 모바일 하단 메뉴(MobileNav)보다 위에 뜨도록 body 에 바로 그린다
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  if (!mounted) return null;

  return createPortal(
    <>
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[200]" onClick={() => { if (!dirty) onClose(); }} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="inquiry-modal-title"
        className="fixed inset-x-4 top-1/2 -translate-y-1/2 max-w-sm mx-auto bg-white rounded-2xl z-[201] overflow-hidden shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div className="flex items-center gap-2">
            {fromShop && (step === "buyer" || step === "form") ? (
              <button
                onClick={() => setStep("choose")}
                className="w-7 h-7 flex items-center justify-center text-gray-500 hover:text-gray-700 rounded-full hover:bg-gray-100 transition-colors"
                aria-label="뒤로"
              >
                <ArrowLeft size={18} />
              </button>
            ) : (
              <div className="w-7 h-7 rounded-full bg-brand-500 flex items-center justify-center">
                <Send size={13} className="text-black" />
              </div>
            )}
            <span id="inquiry-modal-title" className="text-base font-bold text-gray-900">
              {step === "choose" ? "어떤 문의인가요?" : step === "buyer" ? "주문·배송·환불 문의" : "가입 상담 신청"}
            </span>
          </div>
          <button
            onClick={onClose}
            aria-label="닫기"
            className="w-7 h-7 flex items-center justify-center text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {step === "choose" ? (
          <div className="px-5 py-5 space-y-3">
            <button
              onClick={() => setStep("buyer")}
              className="w-full flex items-center gap-3 rounded-xl border-2 border-gray-200 px-4 py-3.5 text-left hover:border-brand-400 hover:bg-brand-50 transition-colors"
            >
              <span className="w-9 h-9 rounded-full bg-gray-100 text-gray-700 flex items-center justify-center flex-shrink-0">
                <ShoppingBag size={17} />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold text-gray-900">주문·배송·환불 문의</span>
                <span className="block text-[11px] text-gray-500 mt-0.5">상품을 구매하셨거나 구매하려는 고객님</span>
              </span>
              <ChevronRight size={16} className="text-gray-400 flex-shrink-0" />
            </button>
            <button
              onClick={() => setStep("form")}
              className="w-full flex items-center gap-3 rounded-xl border-2 border-gray-200 px-4 py-3.5 text-left hover:border-brand-400 hover:bg-brand-50 transition-colors"
            >
              <span className="w-9 h-9 rounded-full bg-brand-600 text-white flex items-center justify-center flex-shrink-0">
                <Store size={17} />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold text-gray-900">K LIVE BOX로 판매하고 싶어요</span>
                <span className="block text-[11px] text-gray-500 mt-0.5">내 셀러샵·라이브 판매를 시작하려는 셀러님</span>
              </span>
              <ChevronRight size={16} className="text-gray-400 flex-shrink-0" />
            </button>
          </div>
        ) : step === "buyer" ? (
          <div className="px-5 py-5 space-y-4">
            <p className="text-[13px] text-gray-600 leading-relaxed">
              주문·배송·환불은 <b className="text-gray-900">판매자{shopName ? `(${shopName})` : ""}</b>가 직접 처리합니다.
              K LIVE BOX는 판매 중개 플랫폼이라 개별 주문을 확인·처리해 드릴 수 없어요.
            </p>

            {shopCsPhone ? (
              <a
                href={telHref(shopCsPhone)}
                className="flex items-center gap-3 rounded-xl bg-white border-2 border-brand-300 px-4 py-3 shadow-sm active:bg-brand-50 transition-colors"
              >
                <span className="w-9 h-9 rounded-full bg-brand-500 text-white flex items-center justify-center flex-shrink-0">
                  <Phone size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-bold text-gray-500">{shopName ?? "판매자"} 고객센터</span>
                  <span className="block text-[16px] font-extrabold text-gray-900 tabular-nums tracking-tight">{shopCsPhone}</span>
                  {shopCsHours && <span className="block text-[10.5px] text-gray-500 mt-0.5">{shopCsHours}</span>}
                </span>
                <span className="text-[11px] font-bold text-brand-600 flex-shrink-0">전화하기</span>
              </a>
            ) : (
              <p className="text-[12px] text-gray-500 leading-relaxed rounded-xl bg-gray-50 border border-gray-100 px-3.5 py-3">
                판매자가 진행하는 라이브 방송이나 채널(유튜브·인스타 등)을 통해 판매자에게 직접 문의해 주세요.
              </p>
            )}

            {slug && (
              <Link
                href={`/shop/${slug}/orders`}
                onClick={onClose}
                className="w-full flex items-center justify-center gap-1.5 py-3 bg-gray-900 text-white text-sm font-bold rounded-xl hover:bg-gray-800 transition-colors"
              >
                내 주문내역 보기 <ChevronRight size={15} />
              </Link>
            )}
          </div>
        ) : step === "form" ? (
          <div className="px-5 py-5 space-y-4 max-h-[calc(100dvh-8rem)] overflow-y-auto">
            <p className="text-[11px] text-gray-500 leading-relaxed rounded-lg bg-brand-50 border border-brand-100 px-3 py-2">
              K LIVE BOX <b className="text-gray-700">가입·입점 상담 전용</b>입니다. 구매하신 상품의 주문·배송·환불 문의는 여기서 처리되지 않습니다.
            </p>

            <div>
              <p className="text-xs font-semibold text-gray-600 mb-1.5">관심 있는 서비스를 선택해주세요.</p>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="관심 서비스">
                {CONSULT_INTERESTS.map((k) => {
                  const on = form.interest === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setForm(p => ({ ...p, interest: k }))}
                      className={`h-11 px-1 rounded-xl border-2 text-[13px] font-bold transition-colors ${on ? "border-brand-500 bg-brand-50 text-gray-900" : "border-gray-200 text-gray-500 hover:border-gray-300"}`}
                    >
                      {CONSULT_INTEREST_LABEL[k]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="consult-name" className="block text-xs font-semibold text-gray-600 mb-1.5">
                셀러명/상호 <span className="text-red-500">*</span>
              </label>
              <input
                id="consult-name"
                type="text"
                value={form.name}
                maxLength={CONSULT_NAME_MAX}
                onChange={(e) => { setForm(p => ({ ...p, name: e.target.value })); setErrors(p => ({ ...p, name: "" })); }}
                placeholder="셀러명 또는 상호명"
                className={`w-full px-3.5 py-2.5 text-sm border rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-400 ${errors.name ? "border-red-400" : "border-gray-200"}`}
              />
              {errors.name && <p className="text-[11px] text-red-500 mt-1">{errors.name}</p>}
            </div>

            <div>
              <label htmlFor="consult-contact" className="block text-xs font-semibold text-gray-600 mb-1.5">
                연락처 <span className="text-red-500">*</span>
              </label>
              <input
                id="consult-contact"
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                value={form.contact}
                onChange={(e) => {
                  const val = e.target.value.replace(/[^0-9-]/g, "").slice(0, 13);
                  setForm(p => ({ ...p, contact: val }));
                  setErrors(p => ({ ...p, contact: "" }));
                }}
                placeholder="010-0000-0000"
                className={`w-full px-3.5 py-2.5 text-sm border rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-400 ${errors.contact ? "border-red-400" : "border-gray-200"}`}
              />
              {errors.contact && <p className="text-[11px] text-red-500 mt-1">{errors.contact}</p>}
            </div>

            <div>
              <label htmlFor="consult-url" className="block text-xs font-semibold text-gray-600 mb-1.5">
                방송 채널 URL <span className="text-red-500">*</span>
              </label>
              <input
                id="consult-url"
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={form.channelUrl}
                maxLength={CONSULT_URL_MAX}
                onChange={(e) => { setForm(p => ({ ...p, channelUrl: e.target.value })); setErrors(p => ({ ...p, channelUrl: "" })); }}
                placeholder="예: youtube.com/@채널명"
                className={`w-full px-3.5 py-2.5 text-sm border rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-400 ${errors.channelUrl ? "border-red-400" : "border-gray-200"}`}
              />
              {errors.channelUrl && <p className="text-[11px] text-red-500 mt-1">{errors.channelUrl}</p>}
            </div>

            <div>
              <label htmlFor="consult-message" className="block text-xs font-semibold text-gray-600 mb-1.5">
                문의 내용 <span className="text-gray-400 font-normal">(선택)</span>
              </label>
              <textarea
                id="consult-message"
                value={form.message}
                onChange={(e) => setForm(p => ({ ...p, message: e.target.value.slice(0, INTRO_MESSAGE_MAX) }))}
                placeholder="궁금한 점이나 원하시는 내용을 자유롭게 적어주세요"
                rows={2}
                maxLength={INTRO_MESSAGE_MAX}
                className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-400 resize-none"
              />
              <p className="text-[10px] text-gray-400 text-right mt-0.5">{form.message.length} / {INTRO_MESSAGE_MAX}</p>
            </div>

            {/* 봇 차단용 숨은 칸 — 사람은 보지도 채우지도 않는다 */}
            <input
              type="text"
              name="hp_note"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={form.hp}
              onChange={(e) => setForm(p => ({ ...p, hp: e.target.value }))}
              className="absolute -left-[9999px] w-px h-px opacity-0"
            />

            <div>
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={form.agree}
                  onChange={(e) => { setForm(p => ({ ...p, agree: e.target.checked })); setErrors(p => ({ ...p, agree: "" })); }}
                  className="mt-0.5 w-[18px] h-[18px] rounded border-gray-300 accent-brand-500 flex-shrink-0"
                />
                <span className="text-[13px] font-semibold text-gray-800">개인정보 수집·이용에 동의합니다. <span className="text-red-500">*</span></span>
              </label>
              <p className="mt-1.5 text-[11px] text-gray-400 leading-relaxed pl-[28px]">
                수집 항목: 셀러명/상호, 연락처, 방송 채널 URL, 문의 내용 · 목적: 가입 상담 및 서비스 안내 · 보유 기간: 상담 완료 후 1년
              </p>
              {errors.agree && <p className="text-[11px] text-red-500 mt-1 pl-[28px]">{errors.agree}</p>}
            </div>

            {errors.submit && <p className="text-[12px] text-red-500 text-center">{errors.submit}</p>}

            <button
              onClick={handleSubmit}
              disabled={loading}
              className={`w-full h-12 bg-brand-600 text-white text-sm font-bold rounded-xl hover:bg-brand-700 transition-colors ${form.agree ? "" : "opacity-60"} disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2`}
            >
              {loading ? (
                <span className="w-4 h-4 border-2 border-gray-900/30 border-t-gray-900 rounded-full animate-spin" />
              ) : (
                <>
                  <Send size={14} /> 상담 신청
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="px-5 py-10 flex flex-col items-center text-center">
            <div className="w-14 h-14 rounded-full bg-brand-500 flex items-center justify-center mb-4">
              <CheckCircle size={28} className="text-black" />
            </div>
            <h3 className="text-lg font-bold text-gray-900 mb-2">상담 신청이 접수되었어요</h3>
            <p className="text-sm text-gray-500 leading-relaxed mb-6">
              담당자가 확인 후 남겨주신 연락처로 연락드릴게요.<br />
              지금 바로 시작하고 싶다면 가입부터 진행하셔도 돼요.
            </p>
            <div className="w-full flex gap-2">
              <button
                onClick={onClose}
                className="flex-1 h-11 bg-white border border-gray-200 text-gray-700 text-sm font-bold rounded-xl hover:bg-gray-50 transition-colors"
              >
                확인
              </button>
              <Link
                href="/seller-apply"
                onClick={onClose}
                className="flex-1 h-11 inline-flex items-center justify-center bg-brand-600 text-white text-sm font-bold rounded-xl hover:bg-brand-700 transition-colors"
              >
                바로 가입하기
              </Link>
            </div>
          </div>
        )}
      </div>
    </>,
    document.body,
  );
}
