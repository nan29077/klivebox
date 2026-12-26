import StickerMotion from "./StickerMotion";
import { DEFAULT_SHAPE, type AlertShape, type Motion } from "@/lib/stickerMotion";
import type { OverlayPurchase } from "@/lib/purchaseOverlay";

interface Props {
  settings?: Motion;
  compact?: boolean;
  sticker: string;
  purchase: Pick<OverlayPurchase, "name" | "product">;
  preview?: boolean;
  shape?: AlertShape;
}

/** 닉네임은 자르지 않는다(2026-12-26). 길수록 글자를 줄이고, 그래도 넘치면 다음 줄로 넘긴다. */
export function nameScale(name: string): number {
  const n = Array.from(name).length;
  return n <= 8 ? 1 : n <= 13 ? 0.8 : n <= 20 ? 0.64 : 0.52;
}

const FRAMES: Record<AlertShape, string> = {
  card: "",
  ribbon: "rounded-full border-[.07em] border-white/50 bg-gradient-to-r from-[#0050c8] to-[#1b2f66] py-[.12em] pl-[.35em] pr-[.8em] text-white shadow-[0_.25em_.7em_rgba(0,0,0,.4)]",
  center: "rounded-[.8em] border-[.07em] border-[#ffd2e3] bg-[#14223eee] px-[1em] pb-[.5em] pt-[.3em] text-white shadow-[0_.25em_.7em_rgba(0,0,0,.4)]",
  ticket: "rounded-[.35em] border-t-[.22em] border-[#1f66d6] bg-white py-[.4em] pl-[.5em] pr-[.8em] text-[#14223e] shadow-[0_.25em_.7em_rgba(0,0,0,.35)]",
};

/** 셀러 선택 화면·시청 화면·OBS에서 같은 비율로 보이도록 구매자 이름 크기를 기준으로 배치한다. */
export default function PurchaseAlertContent({ sticker, purchase, settings, compact, preview = false, shape = DEFAULT_SHAPE }: Props) {
  const base = compact ? "text-base" : preview ? "text-xl sm:text-2xl" : "text-[5.6vw]";
  const picture = (width: string) => (
    <div className={`${width} shrink-0`}>
      <StickerMotion settings={settings}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={sticker} alt="" width={384} height={384} className="h-auto w-full drop-shadow-md" />
      </StickerMotion>
    </div>
  );
  const name = (accent: string, align = "") => (
    <p data-alert-name className={`max-w-full font-extrabold [overflow-wrap:anywhere] ${align}`} style={{ fontSize: `${nameScale(purchase.name)}em` }}>
      {purchase.name}<span className={accent}>님</span>
    </p>
  );
  const shell = `mx-auto w-fit max-w-full font-display leading-tight ${base}`;

  if (shape === "ribbon") {
    return (
      <div data-alert-shape="ribbon" className={shell}>
        <div className={`flex items-center gap-[.4em] ${FRAMES.ribbon}`}>
          {picture("w-[1.9em]")}
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-[.4em]">
            {name("text-[#ffd2e3]")}
            <p className="whitespace-nowrap text-[.7em] font-bold text-[#ffd2e3]">구매 감사합니다!</p>
          </div>
        </div>
      </div>
    );
  }
  if (shape === "center") {
    return (
      <div data-alert-shape="center" className={shell}>
        <div className={`flex flex-col items-center gap-[.1em] text-center ${FRAMES.center}`}>
          {picture(compact ? "w-[2.8em]" : "w-[3.2em]")}
          {name("text-[#ffd2e3]", "text-center")}
          {purchase.product && <p className="line-clamp-1 max-w-full break-all text-[.5em] font-medium leading-snug text-white/80">{purchase.product}</p>}
          <p className="break-keep text-[.7em] font-bold text-[#ffd2e3]">구매 감사합니다!</p>
        </div>
      </div>
    );
  }
  if (shape === "ticket") {
    return (
      <div data-alert-shape="ticket" className={shell}>
        <div className={`flex items-center gap-[.5em] text-left ${FRAMES.ticket}`}>
          {picture("w-[2.4em]")}
          <div className="flex min-w-0 flex-col items-start gap-[.1em] border-l-[.06em] border-dashed border-[#14223e]/30 pl-[.5em]">
            <span className="text-[.42em] font-extrabold tracking-wider text-[#1f66d6]">구매 완료</span>
            {name("text-[#1f66d6]")}
            {purchase.product && <p className="line-clamp-1 break-all text-[.5em] font-medium leading-snug text-[#14223e]/70">{purchase.product}</p>}
            <p className="break-keep text-[.6em] font-bold text-[#14223e]">구매 감사합니다!</p>
          </div>
        </div>
      </div>
    );
  }

  // 기본 카드 — 지금까지의 모양. 시청 화면만 여기서 테두리를 두르고, OBS 는 빛나는 테두리를 바깥에서 두른다.
  return (
    <div data-alert-shape="card" className={`flex items-center justify-center gap-[.6em] text-left font-display leading-tight text-white ${base} ${compact ? "rounded-2xl border border-white/30 bg-[#11234ceb] px-4 py-2 shadow-xl" : ""}`}>
      {picture(compact ? "w-9" : "w-[3.6em]")}
      <div className="flex min-w-0 flex-col items-start gap-[.12em]">
        <span className="rounded-full bg-[#ffd2e3] px-[.85em] py-[.3em] text-[.42em] font-extrabold leading-none tracking-wider text-[#14223e]">
          THANK YOU
        </span>
        {name("text-[#ffd2e3]")}
        {purchase.product && (
          <p className="line-clamp-2 break-words text-[.5em] font-medium leading-snug text-white/80">{purchase.product}</p>
        )}
        <p className="break-keep text-[.7em] font-bold text-[#ffd2e3]">구매 감사합니다!</p>
      </div>
    </div>
  );
}
