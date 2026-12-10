"use client";
// 셀러 → 폐쇄몰 쿠폰·코드 '이용 방법' 안내 팝업.
// 할인율·적립률은 서버에서 받은 이 셀러의 실제 값(최고관리자 설정)을 보여 준다. 값이 없으면 숫자 없이 안내한다.
import { PARTNER_ENABLED as PARTNER_SPLIT_UI } from "@/lib/accountLabels";
import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronDown, Gift, HelpCircle, Link2, MessageSquareText, ShieldCheck, Sparkles, Ticket, UserCheck, Users, Wallet, X } from "lucide-react";

type Rates = { discountRate: number; commissionRate: number; selfDiscountRate: number } | null;

const ACCENT = "#0050c8";
// 받침 있으면 "은", 없으면 "는"
const eunNeun = (w: string) => {
  const c = w.charCodeAt(w.length - 1);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? "은" : "는";
};
const SOFT = "#eef4ff";

export default function SellerMallGuide({ mallName, rates }: { mallName: string; rates: Rates }) {
  const [open, setOpen] = useState(false);
  const [faq, setFaq] = useState<number | null>(null);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    card.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  const d = rates ? `${rates.discountRate}%` : "회원가";
  const c = rates ? `${rates.commissionRate}%` : "정해진 비율";
  const steps: { icon: React.ElementType; title: string; body: React.ReactNode }[] = [
    {
      icon: Sparkles,
      title: `${mallName}${eunNeun(mallName)} 어떤 곳인가요?`,
      body: (
        <>
          셀러님이 나눠 준 <b>쿠폰·코드로만 가입</b>할 수 있는 회원 전용 몰이에요. 가입한 회원은 모든 상품을 <b>{d} 할인된 회원가</b>로 사고, 셀러님은 그 회원의
          구매 금액{PARTNER_SPLIT_UI ? "(카드 결제 수수료를 뺀 금액)" : ""}의 <b>{c}</b>를 적립받아요.
        </>
      ),
    },
    {
      icon: Ticket,
      title: "쿠폰·코드 만들기",
      body: (
        <>
          <b>내 쿠폰·코드</b> 오른쪽 <b>[+ 만들기]</b>를 눌러요. 언제나 쓰는 <b>상시 코드</b>나, 기간·인원을 정하는 <b>기간·수량 쿠폰</b>을 고를 수 있어요.
          <ul>
            <li>이름: 나만 알아보는 이름 (예: 11월 구독자 쿠폰)</li>
            <li>코드: 비워 두면 자동으로 만들어져요 (예: MYSHOP10)</li>
            <li>선착순 인원: 비워 두면 무제한, 숫자를 넣으면 그 인원까지만 가입돼요</li>
          </ul>
        </>
      ),
    },
    {
      icon: Link2,
      title: "코드 나눠 주기",
      body: (
        <>
          코드 옆 <b>[링크]</b>를 눌러 가입 링크를 복사한 뒤 SNS·라이브 채팅·블로그에 붙여 넣거나, <b>[공유]</b>로 카카오톡 등에 바로 보내요. 링크를 누른 분은 코드를 따로
          입력하지 않아도 돼요.
        </>
      ),
    },
    {
      icon: MessageSquareText,
      title: "알림톡으로 내 크루 초대하기 (추천)",
      body: (
        <>
          아래 <b>알림 설정 회원에게 알림톡으로 초대하기</b>에서 보내면, 받은 분마다 <b>그 번호로만 1번 쓸 수 있는 전용 초대 링크</b>가 가요. 링크가 퍼져도 다른 사람은 쓸 수
          없어서 가장 안전해요. (하루 한 번, 알림톡 크레딧 사용)
        </>
      ),
    },
    {
      icon: UserCheck,
      title: "고객은 이렇게 가입해요",
      body: (
        <>
          링크를 누르고 로그인하면 바로 회원으로 등록돼요. 카카오·네이버로 로그인한 분은 번호 확인 없이, 그 밖의 분은 <b>문자 인증 한 번</b>만 하면 돼요. 전화번호 하나에
          회원 한 명만 등록돼요.
        </>
      ),
    },
    {
      icon: Wallet,
      title: "적립과 정산",
      body: (
        <>
          내가 데려온 회원이 상품을 사면 <b>확정 대기 수익</b>에 쌓여요 → 회원이 <b>구매 확정</b>하면 <b>정산 예정 수익</b>으로 넘어가요 → 본사가 정산하면{" "}
          <b>정산 완료</b>로 바뀌어요. 위쪽 요약 카드에서 언제든 확인할 수 있어요.
          {rates && rates.selfDiscountRate > 0 && (
            <span className="mt-1 block">셀러님 본인 구매도 {rates.selfDiscountRate}% 할인돼요. (본인 구매는 적립 없음)</span>
          )}
        </>
      ),
    },
    {
      icon: Users,
      title: "내가 데려온 회원 관리",
      body: (
        <>
          맨 아래 <b>내가 데려온 회원</b>에서 가입한 분들을 볼 수 있어요. 되팔기 등이 의심되면 <b>[회원가 해제]</b>로 혜택을 멈추고, 다시 <b>[회원가 복구]</b>할 수 있어요.
          (본사가 해제한 회원은 본사만 복구할 수 있어요)
        </>
      ),
    },
  ];
  const faqs: { q: string; a: string }[] = [
    { q: "코드를 다른 사람이 퍼뜨리면 어떡하나요?", a: "선착순 인원을 정해 두면 인원이 찼을 때 더 가입되지 않아요. 언제든 [중지]로 코드를 멈출 수도 있어요. 가장 안전한 방법은 알림톡 1인 전용 초대예요." },
    { q: "한 사람이 여러 계정으로 가입할 수 있나요?", a: "아니요. 전화번호 하나에 회원 한 명만 등록돼요." },
    { q: "할인율과 적립률은 바꿀 수 있나요?", a: "본사(최고관리자)가 정해요. 셀러님 화면의 숫자는 본사 설정에 맞춰 자동으로 바뀌어요." },
    { q: "회원이 주문을 취소하면 적립은요?", a: "취소·반품된 주문은 적립에서 빠져요. 구매 확정된 주문만 정산돼요." },
    { q: "이미 다른 셀러 코드로 가입한 고객도 데려올 수 있나요?", a: "아니요. 회원은 처음 가입한 셀러에게 소속돼요." },
  ];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold"
        style={{ borderColor: `${ACCENT}33`, color: ACCENT, background: SOFT }}
        aria-haspopup="dialog"
      >
        <BookOpen className="h-4 w-4" aria-hidden />
        이용 방법
      </button>
      {open && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/45 sm:items-center sm:p-4" onClick={() => setOpen(false)} role="presentation">
          <div
            ref={card}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="smg-title"
            className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl outline-none sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-gray-100 px-5 py-4">
              <span className="grid h-10 w-10 place-items-center rounded-xl" style={{ background: SOFT, color: ACCENT }}>
                <Gift className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <h2 id="smg-title" className="text-base font-bold text-gray-900">
                  폐쇄몰(K 브랜드몰) 쿠폰·코드 이용 방법
                </h2>
                <p className="text-xs text-gray-500">7단계만 따라 하면 바로 시작할 수 있어요</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="grid h-9 w-9 place-items-center rounded-full text-gray-500 hover:bg-gray-100" aria-label="닫기">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {rates && (
                <div className="mb-4 grid grid-cols-2 gap-2">
                  <div className="rounded-2xl px-4 py-3" style={{ background: SOFT }}>
                    <p className="text-[11px] font-semibold text-gray-500">회원 할인</p>
                    <p className="text-xl font-extrabold" style={{ color: ACCENT }}>
                      {rates.discountRate}%
                    </p>
                  </div>
                  <div className="rounded-2xl px-4 py-3" style={{ background: SOFT }}>
                    <p className="text-[11px] font-semibold text-gray-500">내 적립</p>
                    <p className="text-xl font-extrabold" style={{ color: ACCENT }}>
                      {rates.commissionRate}%
                    </p>
                    {PARTNER_SPLIT_UI && <p className="text-[10px] text-gray-500">카드 결제 수수료를 뺀 금액 기준</p>}
                  </div>
                </div>
              )}

              <ol className="space-y-3">
                {steps.map((s, i) => (
                  <li key={s.title} className="flex gap-3 rounded-2xl border border-gray-100 p-3.5">
                    <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ background: SOFT, color: ACCENT }}>
                      <s.icon className="h-[18px] w-[18px]" aria-hidden />
                      <span className="absolute -left-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold text-white" style={{ background: ACCENT }}>
                        {i + 1}
                      </span>
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-gray-900">{s.title}</p>
                      <div className="mt-1 text-[13px] leading-relaxed text-gray-600 [&_b]:font-semibold [&_b]:text-gray-900 [&_li]:mt-0.5 [&_li]:before:mr-1 [&_li]:before:content-['·'] [&_ul]:mt-1.5">
                        {s.body}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>

              <div className="mt-5">
                <p className="mb-2 flex items-center gap-1.5 text-sm font-bold text-gray-900">
                  <HelpCircle className="h-4 w-4" style={{ color: ACCENT }} aria-hidden />
                  자주 묻는 질문
                </p>
                <div className="divide-y divide-gray-100 rounded-2xl border border-gray-100">
                  {faqs.map((f, i) => (
                    <div key={f.q}>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-[13px] font-semibold text-gray-800"
                        onClick={() => setFaq(faq === i ? null : i)}
                        aria-expanded={faq === i}
                      >
                        {f.q}
                        <ChevronDown className={"h-4 w-4 shrink-0 text-gray-400 transition " + (faq === i ? "rotate-180" : "")} aria-hidden />
                      </button>
                      {faq === i && <p className="px-4 pb-3 text-[13px] leading-relaxed text-gray-600">{f.a}</p>}
                    </div>
                  ))}
                </div>
              </div>

              <p className="mt-4 flex items-start gap-1.5 rounded-xl bg-gray-50 px-3 py-2.5 text-[12px] leading-relaxed text-gray-500">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                할인과 적립은 모두 본사가 부담해요. 셀러님은 코드를 나눠 주고 회원을 데려오기만 하면 돼요.
              </p>
            </div>

            <div className="border-t border-gray-100 p-4">
              <button type="button" onClick={() => setOpen(false)} className="h-12 w-full rounded-xl text-sm font-bold text-white" style={{ background: ACCENT }}>
                알겠어요
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
