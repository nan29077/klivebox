"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { ArrowRight, AudioLines, Mic, Package, Settings2, Smartphone, Truck } from "lucide-react";
import ShippingDefaults from "./LiveShippingEditor";
import type { LiveShipping } from "./LiveShippingField";
import { buttonClass } from "@/components/ui/Button";
import { roomFetch } from "@/lib/live/roomClient";
import { DEFAULT_WAKE_WORD } from "@/lib/live/voiceCommand";
import { useHostRoom } from "@/components/live/useHostRoom";
import LiveAssistantGuide from "@/components/seller/live/LiveAssistantGuide";
import WakeWordField from "@/components/seller/live/WakeWordField";
import LiveOnlyProductManager from "@/components/seller/live/LiveOnlyProductManager";

// 마이크·방송 영상을 쓰는 화면이라 브라우저에서만 그린다
const LiveAssistantScreen = dynamic(() => import("@/components/seller/live/LiveAssistantScreen"), { ssr: false });

function DressPreview() {
  return (
    <svg aria-hidden="true" viewBox="0 0 64 64" className="h-12 w-12 shrink-0 rounded-xl sm:h-14 sm:w-14">
      <rect width="64" height="64" rx="12" fill="#FFF0EA" />
      <path d="M26 9 Q32 20 38 9 L47 12 L54 24 L45 28 L41 22 L40 29 Q48 39 51 53 Q32 60 13 53 Q16 40 24 29 L23 22 L19 28 L10 24 L17 12Z"
        fill="#F18A82" stroke="#CA5E54" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M24 28 H40 M27 34 L24 48 M37 34 L40 48" stroke="#D46D65" strokeWidth="2" strokeLinecap="round" />
      {[[20, 18], [35, 21], [46, 19], [28, 37], [39, 42], [22, 49], [33, 52]].map(([x, y]) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <path d="M-2 0 H2 M0 -2 V2" stroke="#FFFEF3" strokeWidth="3" strokeLinecap="round" />
          <circle r="1.2" fill="#F9BC25" />
        </g>
      ))}
    </svg>
  );
}

// 실제 마이크는 전용 화면에서만 켠다. 여기서는 대화 순서를 정적인 예시로 보여 준다.
function RegistrationExample({ wakeWord }: { wakeWord: string }) {
  return (
    <div className="relative isolate flex min-w-0 items-center overflow-hidden bg-brand-50 px-4 py-4 sm:p-6">
      <div aria-hidden="true" className="absolute left-1/2 top-1/2 -z-10 aspect-square w-[62%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-100 ring-[36px] ring-brand-100/40" />
      <figure className="mx-auto flex w-full max-w-[380px] flex-col gap-2 sm:gap-3">
        <figcaption className="flex items-center gap-2 text-xs font-bold text-brand-800">
          <span aria-hidden="true" className="flex h-6 items-center gap-[3px]">
            {[4, 8, 14, 7, 12, 21, 15, 6, 11, 16, 8, 4].map((height, i) => (
              <span key={i} className="w-[3px] rounded-full bg-brand-500" style={{ height }} />
            ))}
          </span>
          음성 등록 예시
        </figcaption>
        <p className="self-end rounded-2xl rounded-br-sm bg-brand-700 px-3 py-1.5 text-[13px] font-bold text-white sm:text-sm"><span className="sr-only">셀러 </span>{wakeWord}</p>
        {[["상품명을 말해 주세요.", "꽃무늬 원피스"], ["옵션을 말해 주세요.", "없음"], ["가격을 말해 주세요.", "2만 9천 원"], ["재고 수량을 말해 주세요.", "10개"], ["배송비를 말해 주세요.", "3천 원"]].map(([ask, reply]) => (
          <div key={ask} className="flex items-center justify-between gap-2 text-[13px] font-semibold sm:text-sm">
            <p className="rounded-2xl rounded-bl-sm border border-brand-100 bg-white px-3 py-1.5"><span className="sr-only">AI 비서 </span>{ask}</p>
            <p className="rounded-2xl rounded-br-sm bg-brand-700 px-3 py-1.5 text-white"><span className="sr-only">셀러 </span>{reply}</p>
          </div>
        ))}
        <div className="max-w-full self-start rounded-2xl rounded-bl-sm border border-brand-100 bg-white px-4 py-3 shadow-md shadow-brand-900/5">
          <div className="flex items-center gap-2 text-sm font-bold">
            <span className="flex items-center gap-1 text-brand-700"><AudioLines size={16} aria-hidden="true" />AI 비서</span>
            <span>등록할까요?</span>
          </div>
          <div className="mt-2 flex items-center gap-3 border-t border-gray-100 pt-2">
            <DressPreview />
            <div className="min-w-0">
              <p className="text-sm font-bold">꽃무늬 원피스</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2">
                <strong className="text-lg font-extrabold leading-tight tracking-tight text-brand-700">29,000원</strong>
                <span className="text-xs text-gray-600">재고 10개</span>
              </p>
              <p className="mt-1 text-xs font-semibold text-gray-600">배송비 3,000원</p>
            </div>
          </div>
        </div>
        <p className="flex items-center gap-2 self-end rounded-2xl rounded-br-sm bg-brand-700 px-4 py-2 text-[13px] font-bold text-white sm:py-2.5 sm:text-sm">
          <span className="sr-only">셀러 </span>
          <Mic aria-hidden="true" size={15} className="text-brand-200" />등록해 줘
        </p>
      </figure>
    </div>
  );
}

/** 라이브 커머스 › AI 비서 (2026-12-24) — 사용법·부르는 말 설정·방송 상품 관리. 실제 듣기는 LiveAssistantScreen 에서만 한다. */
export default function LiveAssistantPanel() {
  const router = useRouter();
  const hostRoom = useHostRoom();
  const [open, setOpen] = useState(false);
  const [wakeWord, setWakeWord] = useState(DEFAULT_WAKE_WORD);
  const [shipping, setShipping] = useState<LiveShipping | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    roomFetch("/api/seller/live/assistant/command", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.wakeWord) setWakeWord(d.wakeWord);
        if (d?.shippingDefaults) setShipping(d.shippingDefaults);
      })
      .catch(() => {});
  }, [reload]);
  const close = () => { setOpen(false); setReload((n) => n + 1); };
  const manage = () => { close(); document.getElementById("live-only-products")?.scrollIntoView({ behavior: "smooth" }); };
  // 채널 방송실은 주소에 방 정보가 있어야 하므로 이 화면 위에 바로 연다
  const start = () => {
    try { sessionStorage.setItem("klb.assistant.open", String(Date.now())); } catch {}
    if (hostRoom) setOpen(true); else router.push("/seller/live/assistant"); };
  return (
    <div className="space-y-4 break-keep pb-4 text-gray-900 [overflow-wrap:anywhere] sm:space-y-5">
      <section className="grid overflow-hidden rounded-2xl border border-brand-100 bg-white md:grid-cols-2">
        <div className="flex min-w-0 flex-col items-start justify-center p-4 sm:p-6 xl:p-9">
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-brand-700">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-brand-600 text-white"><AudioLines size={20} aria-hidden="true" /></span> AI 비서
          </h2>
          <p className="mt-3 text-[22px] font-extrabold leading-tight tracking-tight sm:text-[28px] xl:text-[32px]">
            방송 중에도 <span className="text-brand-600">말로 상품 등록</span>
          </p>
          <p className="mt-2 max-w-[24rem] text-[13px] leading-relaxed text-gray-600 sm:text-sm">
            “{wakeWord}”라고 부르면 상품명, 옵션, 가격, 재고 수량, 배송비를 하나씩 물어봐요. 다 답하면 내용을 보여 드리고
            <strong className="font-bold text-gray-900"> 확인하신 뒤에만 </strong>
            방송 화면과 셀러샵에 상품이 올라가요.
          </p>
          <button
            type="button"
            onClick={start}
            className={buttonClass("primary", "lg", { className: "mt-4 min-h-[50px] w-full gap-2 text-[15px] font-bold sm:mt-5 sm:w-auto" })}
          >
            <Mic size={18} aria-hidden="true" /> 말로 등록 화면 열기 <ArrowRight size={16} aria-hidden="true" />
          </button>
          <p className="mt-3 flex items-start gap-1.5 text-xs leading-relaxed text-gray-600">
            <Smartphone size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            화면을 열면 부르는 말 모드에서 마이크 듣기를 시작해요. 송출과 마이크를 함께 쓸 수 없는 기기에서는 다른 기기로 비서를 열어 주세요.
          </p>
          <nav aria-label="AI 비서 바로가기" className="mt-2 flex flex-wrap gap-x-4 text-[13px] font-bold text-brand-700">
            <a href="#assistant-settings" className="flex min-h-10 items-center gap-1 hover:underline"><Settings2 size={15} aria-hidden="true" /> 부르는 말 설정</a>
            <a href="#assistant-shipping" className="flex min-h-10 items-center gap-1 hover:underline"><Truck size={15} aria-hidden="true" /> 기본 배송비</a>
            <a href="#live-only-products" className="flex min-h-10 items-center gap-1 hover:underline"><Package size={15} aria-hidden="true" /> 방송 상품 관리</a>
          </nav>
        </div>
        <RegistrationExample wakeWord={wakeWord} />
      </section>

      <LiveAssistantGuide wakeWord={wakeWord} />

      <section className="grid gap-5 rounded-2xl border border-gray-200 bg-white p-4 sm:p-6 lg:grid-cols-2 lg:gap-8">
        <div id="assistant-shipping" className="scroll-mt-20">
          <ShippingDefaults value={shipping} onSaved={setShipping} />
        </div>
        <div id="assistant-settings" className="scroll-mt-20 border-t border-gray-100 pt-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
          <WakeWordField value={wakeWord} onSaved={setWakeWord} />
        </div>
      </section>
      <LiveOnlyProductManager reload={reload} />
      {open && <LiveAssistantScreen onClose={close} onManage={manage} />}
    </div>
  );
}
