"use client";

import { useId, useRef, useState } from "react";
import {
  AudioLines, BookOpen, Check, ChevronDown, CircleHelp, Clock3, ImageIcon, Link2, Truck,
  MessageCircleMore, Mic, MousePointer2, Radio, Video, Youtube,
} from "lucide-react";

// 휴대폰에서도 한눈에 구별할 수 있게 각 단계의 동작만 그린다.
const STEP_ART = {
  devices: (
    <>
      <rect x="5" y="10" width="44" height="29" rx="4" fill="white" stroke="currentColor" strokeWidth="2.5" />
      <path d="M10 33 22 21l8 8 5-5 9 9" fill="#c7dbff" />
      <circle cx="34" cy="18" r="3" fill="#ff9cac" />
      <path d="M4 40h46" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <rect x="38" y="14" width="21" height="34" rx="5" fill="currentColor" stroke="white" strokeWidth="2" />
      <path d="m50 21-7 11h5l-1 7 7-11h-5z" fill="white" />
    </>
  ),
  select: (
    <>
      <rect x="7" y="7" width="45" height="34" rx="5" fill="white" stroke="currentColor" strokeWidth="2.5" />
      <path d="M8 16h43" stroke="currentColor" strokeWidth="2" />
      <path d="M13 11.5h.1m4 0h.1m4 0h.1" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="13" y="22" width="32" height="12" rx="4" fill="currentColor" />
      <path d="m26 25 6 3-6 3z" fill="white" />
      <MousePointer2 x="33" y="24" size={28} stroke="white" strokeWidth={1.5} fill="#0b2f6b" />
    </>
  ),
  mic: (
    <>
      <circle cx="32" cy="26" r="21" fill="currentColor" />
      <Mic x="17" y="11" size={30} stroke="white" fill="#9dc0fb" />
      <path d="M55 9v8m-4-4h8M7 32v6m-3-3h6" stroke="#ff8fa3" strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  speak: (
    <>
      <path d="M6 20c0-8 6-14 14-14h22c8 0 14 6 14 14v5c0 8-6 14-14 14H26l-11 8v-9C9 36 6 31 6 25z" fill="currentColor" />
      <AudioLines x="17" y="8" size={29} stroke="white" />
      <circle cx="54" cy="38" r="7" fill="#ff9cac" stroke="white" strokeWidth="2" />
    </>
  ),
  confirm: (
    <>
      <rect x="4" y="6" width="38" height="26" rx="10" fill="#c7dbff" />
      <path d="M12 30v8l10-8" fill="#c7dbff" />
      <path d="M13 19h.1m7 0h.1m7 0h.1" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />
      <path d="M34 18h16a10 10 0 0 1 10 10v4a10 10 0 0 1-7 10v7l-10-6h-9a10 10 0 0 1-10-10v-5a10 10 0 0 1 10-10z" fill="currentColor" stroke="white" strokeWidth="2" />
      <Check x="33" y="21" size={18} stroke="white" strokeWidth={3.5} />
    </>
  ),
  finish: (
    <>
      <circle cx="25" cy="23" r="19" fill="#ffd2d7" />
      <rect x="17" y="15" width="16" height="16" rx="3" fill="#cc3258" />
      <Clock3 x="28" y="18" size={32} fill="white" />
    </>
  ),
};

/** 말로 할 수 있는 것과 예시 — voiceCommand.ts 의 ruleParse 가 알아듣는 말만 적는다 */
const EXAMPLES: [string, string][] = [
  ["한 번에 등록", "꽃무늬 원피스, 2만 9천 원, 재고 10개, 배송비 3천 원"],
  ["가격 변경", "3번 가격 3만 원으로"],
  ["재고 맞추기", "3번 재고 20개로"],
  ["재고 추가", "3번 재고 5개 추가"],
  ["품절 처리", "3번 품절"],
  ["이름 변경", "3번 이름 로즈 원피스로"],
  ["상품 소개", "2번 소개"],
  ["등록 취소", "방금 거 취소"],
  ["사진 다시 찍기", "3번 다시 찍어 줘"],
];

const PLACES: [typeof Radio, string, string, string][] = [
  [Youtube, "YouTube로만 방송", "[YouTube만 방송 중]을 눌러 시작해요. 상품은 셀러샵에 바로 올라가요.", "상품명·가격 카드"],
  [Link2, "YouTube 링크로 만든 라이브", "그 라이브를 골라 주세요. 시청 화면과 셀러샵에 함께 올라가요.", "상품명·가격 카드"],
  [Video, "자체 송출, YouTube 동시 송출", "그 라이브를 골라 주세요. 시청 화면과 셀러샵에 함께 올라가요.", "방송 장면"],
];

/** AI 비서 탭의 사용법(2026-12-24) — 처음 쓰는 셀러가 위에서부터 따라 하면 되도록 순서대로 안내한다. */
export default function LiveAssistantGuide({ wakeWord }: { wakeWord: string }) {
  const [expanded, setExpanded] = useState(false);
  const guideId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const collapse = () => {
    setExpanded(false);
    requestAnimationFrame(() => {
      toggle.current?.focus({ preventScroll: true });
      toggle.current?.scrollIntoView({ block: "start", behavior: "instant" });
    });
  };

  const steps: [keyof typeof STEP_ART, string, string][] = [
    ["devices", "기기를 준비해 주세요", "촬영하는 기기와 다른 휴대폰·태블릿·PC를 쓰세요. 이 기기의 방송 소리는 끄고 충전기를 연결해 두세요."],
    ["select", "말로 등록 화면을 여세요", "위의 [말로 등록 화면 열기]를 누르고 상품을 등록할 방송을 골라 주세요."],
    ["mic", "[듣기 시작]을 누르세요", "마이크 권한을 허용하세요. [방송용 빠른 등록]은 짧은 답변 뒤의 대기를 줄여요. [연속 등록]도 켜면 저장 확인 직후 다음 상품명을 말할 수 있어요. 화면 복귀 후 자동 연결이 안 되면 [마이크 다시 연결]을 누르세요. [마이크 사전 점검]과 [호출 테스트]로 확인할 수 있어요."],
    ["speak", `“${wakeWord}”라고 부르고 묻는 말에 답하세요`, "상품명, 옵션, 가격, 재고 수량, 배송비를 차례로 물어봐요. 하나씩 말하면 돼요. [버튼으로]를 골랐다면 부르는 대신 [말하기]를 누르세요."],
    ["confirm", "내용을 보고 대답하세요", "“등록할까요?”라고 물으면 “등록해 줘”라고 답해 주세요. “다시”라고 하면 처음부터 다시 묻고, “취소”라고 하면 그만둬요. “이대로 등록”도 가능해요. “네”, “응”, “확인”으로는 등록되지 않아요."],
    ["finish", "방송이 끝나면 [방송 종료]를 누르세요", "종료한 뒤 24시간 동안 더 팔리고 자동으로 내려가요. 계속 팔 상품은 아래 방송 상품 관리에서 [정식 상품으로]를 눌러 주세요."],
  ];
  const talk: [string, string][] = [
    [`“${wakeWord}”를 기다려요`, `${wakeWord}`],
    ["상품명을 말해 주세요.", "꽃무늬 원피스"],
    ["옵션을 말해 주세요.", "없음"],
    ["가격을 말해 주세요.", "2만 9천 원"],
    ["재고 수량을 말해 주세요.", "10개"],
    ["배송비를 말해 주세요.", "3천 원"],
    ["등록할까요?", "등록해 줘"],
  ];
  const questions: [string, string][] = [
    ["불러도 반응이 없어요", `문장 맨 앞에서 “${wakeWord}”를 끝까지 또박또박 불러 주세요. 주변이 시끄러우면 화면에서 [버튼으로]를 고르고 [말하기]를 누른 뒤 말해 주세요.`],
    ["잘못 말했어요", "“이름은 로즈 원피스”, “가격 3만 원”, “재고 20개”, “배송비 3천 원”처럼 고칠 내용만 말하면 그 부분만 바뀌어요. “아니야”로 지금 항목을 정정하거나 “이전 단계”로 돌아갈 수 있어요. “옵션 지워 줘”는 모든 옵션을 지워요. 현재 질문은 [이 항목 다시 듣기]로 반복하고 [처음부터 다시]로 상품명부터 새로 등록해요."],
    ["등록이 끝났는지 어떻게 아나요?", "정보가 모두 맞으면 안내 중에도 [상품 등록하기]를 누르세요. 방송 목록과 일치하면 완료 팝업이 일반 등록은 5초, 연속 등록은 3초 동안 떠요. 상단에서 최근 등록 내용을 다시 보거나 안내를 다시 들을 수 있어요. 연속 등록 중에는 바로 다음 상품명을 말씀해 주세요."],
    ["대답이 늦어도 괜찮나요?", "질문 중에는 이름을 다시 부르지 않아도 돼요. 2분 동안 응답이 없으면 입력값을 유지한 채 일시정지해요. [이어서 등록]으로 계속하세요."],
    ["마이크가 켜지지 않아요", "브라우저의 사이트 설정에서 마이크를 허용하고 [마이크 다시 연결]을 누르세요. 송출 중인 기기에서 마이크를 함께 쓸 수 없다면 송출은 그대로 두고 [직접 입력]을 누르거나 다른 기기에서 비서를 열어 주세요."],
    ["상품 번호는 어디에서 보나요?", "말로 등록 화면의 ‘이 방송의 상품’ 목록에 번호가 보여요. “3번 품절”처럼 그 번호로 말하면 돼요."],
    ["미리 등록해 둔 상품도 말로 바꿀 수 있나요?", "가격·재고·이름은 방송에서 만든 상품만 말로 바꿀 수 있어요. 미리 등록해 둔 상품은 상품 관리에서 바꿔 주세요."],
    ["사진을 바꾸고 싶어요", "상품 목록의 [사진 넣기]를 누르면 휴대폰에 있는 사진으로 바꿀 수 있어요."],
    ["[방송 종료]를 잊었어요", "생각났을 때 바로 눌러 주세요. YouTube로만 방송할 때는 시작하고 12시간이 지나면 자동으로 종료돼요."],
  ];
  return (
    <section
      data-testid="assistant-guide"
      aria-labelledby="assistant-guide-title"
      className="rounded-2xl border border-gray-200 bg-white text-[13px] leading-relaxed text-gray-600 [overflow-wrap:anywhere]"
    >
      <h2 id="assistant-guide-title">
        <button
          ref={toggle}
          type="button"
          data-testid="assistant-guide-toggle"
          aria-expanded={expanded}
          aria-controls={guideId}
          onClick={() => setExpanded(open => !open)}
          className="flex min-h-14 w-full scroll-mt-20 items-center gap-2.5 rounded-2xl px-4 py-3 text-base font-extrabold text-brand-700 hover:bg-brand-50 focus-visible:outline-brand-600 sm:px-6"
        >
          <BookOpen size={19} aria-hidden="true" />
          {expanded ? "사용법 접기" : "사용법 보기"}
          <ChevronDown size={18} aria-hidden="true" className={`ml-auto transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>
      </h2>
      <div id={guideId} hidden={!expanded} className="px-4 pb-4 sm:px-6 sm:pb-6">
        <p className="leading-relaxed">처음이시면 1번부터 차례대로 따라 해 보세요.</p>
        <ol className="mt-4 grid gap-4 sm:grid-cols-2 sm:gap-3 xl:grid-cols-3">
          {steps.map(([art, title, text], i) => (
            <li
              key={art}
              className="relative flex gap-3 sm:flex-col sm:gap-2 sm:rounded-2xl sm:bg-brand-50/60 sm:p-4"
            >
              <div aria-hidden="true" className="relative grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-50 sm:h-14 sm:w-16 sm:bg-transparent">
                <svg viewBox="0 0 64 52" className="w-10 text-brand-600 sm:w-16">
                  {STEP_ART[art]}
                </svg>
                <span className="absolute -left-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-brand-700 text-xs font-bold text-white ring-2 ring-white sm:hidden">
                  {i + 1}
                </span>
              </div>
              <span aria-hidden="true" className="absolute right-4 top-4 hidden text-base font-extrabold tabular-nums text-brand-700 sm:block">
                0{i + 1}
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold leading-snug text-gray-900 sm:text-[15px]">{title}</h3>
                <p className="mt-1">{text}</p>
              </div>
            </li>
          ))}
        </ol>

        <section data-testid="assistant-guide-talk" className="mt-5 rounded-2xl border border-brand-100 bg-white p-4 sm:p-5">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-gray-900"><MessageCircleMore size={19} className="text-brand-600" aria-hidden="true" /> 이렇게 묻고 답해요</h3>
          <ol className="mt-3 space-y-2">
            {talk.map(([ask, reply]) => (
              <li key={ask} className="grid gap-1.5 sm:grid-cols-2 sm:items-center sm:gap-3">
                <p className="w-fit rounded-2xl rounded-bl-sm bg-brand-50 px-3 py-2 font-semibold text-brand-900"><span className="sr-only">AI 비서 </span>{ask}</p>
                <p className="w-fit justify-self-end rounded-2xl rounded-br-sm bg-brand-700 px-3 py-2 font-semibold text-white sm:justify-self-start"><span className="sr-only">셀러 </span>{reply}</p>
              </li>
            ))}
          </ol>
          <p className="mt-3">한 번에 여러 가지를 말해도 돼요. 이미 말한 내용은 건너뛰고 빠진 것만 물어봐요.</p>
        </section>

        <section className="mt-5 rounded-2xl border border-brand-100 bg-brand-50/50 p-4 sm:p-5">
          <h3 className="text-base font-extrabold text-gray-900">한 번에 말하기</h3>
          <p className="mb-3 mt-2">“{wakeWord}, 원피스 빨간 파랑 노랑 세 가지, 2만 3천 원, 각각 10개, 배송비 3천 원에 5만 원 이상 무료”라고 말한 뒤 요약을 확인하세요. 기본값을 저장했다면 “{wakeWord}, 꽃무늬 원피스 옵션 없이 2만 3천 원”으로도 충분해요.</p>
          <h3 className="text-base font-extrabold text-gray-900">옵션과 재고</h3>
          <p className="mb-3 mt-2">“색상 빨강 파랑, 사이즈 S M L”이라고 말하면 6개 조합이 만들어져요. “각각 10개”는 총 60개예요. 직접 입력할 때는 그룹별로 줄을 바꾸고 값을 쉼표로 나눠 주세요. 조합별 가격과 재고를 확인한 뒤 등록하세요. 옵션 템플릿은 이 기기에 저장돼요. 셀러가 저장한 기본 재고는 단일 상품에, 기본 배송 조건은 배송비를 생략한 상품에 자동 적용돼요.</p>
          <h3 className="flex items-center gap-2 text-base font-extrabold text-gray-900"><Truck size={19} className="text-brand-600" aria-hidden="true" /> 배송비 설정과 변경</h3>
          <p className="mt-2">“배송비를 말해 주세요.”라고 물으면 아래처럼 답하세요. “기본 배송비”라고 답하면 저장해 둔 <a href="#assistant-shipping" className="font-bold text-brand-700 underline underline-offset-2">기본 배송비</a>를 적용해요. 기본값을 저장하기 전에는 최근 일반 상품의 배송 조건을 쓰고, 일반 상품이 없으면 무료배송이에요.</p>
          <div className="mt-3 grid gap-2 lg:grid-cols-3">
            {[
              ["무료배송", "무료배송"],
              ["유료배송", "배송비 3천 원"],
              ["조건부 무료배송", "배송비 3천 원, 5만 원 이상 무료배송"],
            ].map(([label, phrase]) => (
              <div key={label} className="flex items-center gap-2 rounded-xl rounded-bl-sm bg-white px-3 py-2 lg:block">
                <span className="shrink-0 text-xs font-bold text-brand-700">{label}</span>
                <p className="font-semibold text-gray-900 lg:mt-1">“{phrase}”</p>
              </div>
            ))}
          </div>
          <p className="mt-3"><b className="text-gray-900">등록 전</b>에는 배송비와 무료 기준을 확인하세요. 말로 다시 알려 주거나 [직접 입력]으로 고친 뒤 “등록할까요?”라는 질문에 답하면 돼요.</p>
          <p className="mt-1"><b className="text-gray-900">빠른 상품 등록</b>에서도 같은 기본값이 보여요. 원하는 배송 방식을 고르고 금액을 입력한 뒤 마지막 확인 화면에서 등록하세요.</p>
          <p className="mt-1"><b className="text-gray-900">등록 후</b>에는 “{wakeWord}, 3번 배송비 3천 원, 5만 원 이상 무료배송”처럼 말하거나 [방송 상품 관리]에서 [배송비 변경]을 누르세요.</p>
        </section>

        <div className="mt-5 grid gap-4 border-t border-gray-100 pt-5 sm:mt-6 sm:gap-6 sm:pt-6 md:grid-cols-2 lg:gap-8">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-base font-extrabold text-gray-900">
              <MessageCircleMore size={19} className="text-brand-600" aria-hidden="true" /> 이렇게 말해 보세요
            </h3>
            <p className="mt-1">먼저 <b className="text-brand-700">“{wakeWord}”</b>라고 부른 뒤 말해 주세요.</p>
            <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 sm:gap-x-4">
              {EXAMPLES.map(([title, example], i) => (
                <div key={title} className="contents">
                  <dt className="text-xs font-semibold">{title}</dt>
                  <dd
                    className={`w-fit rounded-2xl rounded-bl-sm px-3 py-2 font-semibold leading-snug ${
                      i === 0 ? "bg-brand-700 text-white" : "bg-brand-50 text-brand-900"
                    }`}
                  >
                    “{example}”
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="min-w-0 border-t border-gray-100 pt-5 md:border-none md:pt-0">
            <h3 className="flex items-center gap-2 text-base font-extrabold text-gray-900">
              <Radio size={19} className="shrink-0 text-brand-600" aria-hidden="true" /> 방송 방법마다 이렇게 달라요
            </h3>
            <div>
              <ul className="divide-y divide-gray-100 sm:mt-2">
                {PLACES.map(([Icon, title, text, photo]) => (
                  <li key={title} className="flex gap-3 py-3.5">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600">
                      <Icon size={18} aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-gray-900">{title}</p>
                      <p className="mt-1">{text}</p>
                      <p className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-brand-800">
                        <ImageIcon size={13} aria-hidden="true" /> 상품 사진: {photo}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="rounded-xl bg-gray-50 p-3 text-xs leading-relaxed">
                방송 장면을 찍지 못하면 상품명·가격 카드가 대신 들어가요. 카드는 20종 중 하나를 자동으로 골라요.
              </p>
            </div>
          </div>
        </div>

        <h3 className="mt-5 flex items-center gap-2 text-base font-extrabold border-t border-gray-100 pt-5 text-gray-900 sm:mt-6 sm:pt-6">
          <CircleHelp size={19} className="text-brand-600" aria-hidden="true" /> 궁금할 때 보세요
        </h3>
        <div className="mt-2 divide-y divide-gray-100">
          {questions.map(([question, answer]) => (
            <details key={question} className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg py-3 font-semibold text-gray-800 hover:text-brand-700 focus-visible:outline-brand-600 group-open:text-brand-700 sm:text-sm [&::-webkit-details-marker]:hidden">
                {question}
                <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-gray-500 transition-transform group-open:rotate-180" />
              </summary>
              <p className="mb-3 rounded-xl bg-brand-50/60 p-3 text-gray-700">{answer}</p>
            </details>
          ))}
        </div>

        <button
          type="button"
          data-testid="assistant-guide-collapse"
          aria-expanded={expanded}
          aria-controls={guideId}
          onClick={collapse}
          className="mt-4 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-brand-50 text-sm font-bold text-brand-700 hover:bg-brand-100 focus-visible:outline-brand-600"
        >
          사용법 접기 <ChevronDown size={16} aria-hidden="true" className="rotate-180" />
        </button>
      </div>
    </section>
  );
}
