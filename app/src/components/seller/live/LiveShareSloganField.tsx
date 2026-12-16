"use client";

import { useState } from "react";
import { Type } from "lucide-react";
import { LIVE_SHARE_CARDS, LIVE_SLOGAN_MAX, normalizeLiveSlogan, sloganLayout, type LiveShareKind } from "@/lib/live/share";

export default function LiveShareSloganField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [kind, setKind] = useState<LiveShareKind>("channel");
  const card = LIVE_SHARE_CARDS[kind];
  const slogan = normalizeLiveSlogan(value);
  const { lines, fontSize } = sloganLayout(slogan);

  return (
    <div>
      <div className="flex items-center justify-between">
        <label htmlFor="live-share-slogan" className="flex items-center gap-1 text-xs font-bold text-gray-700">
          <Type size={14} /> 공유 카드 슬로건 <span className="font-normal text-gray-500">(선택)</span>
        </label>
        <span className="text-[11px] text-gray-500">{value.length}/{LIVE_SLOGAN_MAX}</span>
      </div>
      <input id="live-share-slogan" type="text" className="input-field mt-1.5" aria-describedby="live-slogan-guide"
        placeholder="예: 봄을 담은 가방, 오늘 함께 골라요" value={value} maxLength={LIVE_SLOGAN_MAX}
        onChange={e => onChange(e.target.value)} />
      <p id="live-slogan-guide" className="mt-1.5 break-keep text-[11px] leading-relaxed text-gray-500">
        카카오톡 등에 대문이나 시청 링크를 공유하면 카드 이미지에 이 문구가 보여요. 비워 두면 기본 문구가 나와요.
      </p>
      <details className="mt-1.5">
        <summary className="cursor-pointer text-xs font-semibold text-brand-700">공유 카드 미리보기</summary>
        <div className="my-2 flex gap-1.5">
          {(["channel", "watch"] as const).map(k => (
            <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold ${kind === k ? "bg-brand-100 text-brand-800" : "bg-gray-100 text-gray-600"}`}>
              {k === "channel" ? "대문" : "시청 화면"}
            </button>
          ))}
        </div>
        <div className="relative overflow-hidden rounded-xl" style={{ containerType: "inline-size" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={card.image} width={1200} height={630} className="w-full" alt={card.alt + " · " + (slogan || card.slogan)} />
          {slogan && (
            <div aria-hidden className="absolute left-0 flex flex-col justify-center whitespace-nowrap font-extrabold" style={{
              top: "27%", height: "46%", width: "40%", paddingLeft: "4.167%", background: card.background,
              fontSize: `${fontSize / 12}cqw`, lineHeight: 1.32, letterSpacing: "-0.04em",
            }}>
              {lines.map((line, index) => <span key={index} style={{ color: index === lines.length - 1 ? card.accent : card.ink }}>{line}</span>)}
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
