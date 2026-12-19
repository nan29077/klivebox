import StickerMotion from "./StickerMotion";
import type {Motion} from "@/lib/stickerMotion";
import type { OverlayPurchase } from "@/lib/purchaseOverlay";

interface Props {
  settings?:Motion; compact?:boolean;
  sticker: string;
  purchase: Pick<OverlayPurchase, "name" | "product">;
  preview?: boolean;
}

/** 셀러 선택 화면과 OBS에서 같은 비율로 보이도록 구매자 이름 크기를 기준으로 배치한다. */
export default function PurchaseAlertContent({ sticker, purchase, settings, compact, preview = false }: Props) {
  return (
    <div className={`flex items-center justify-center gap-[.6em] text-left font-display leading-tight text-white ${compact ? "text-base" : preview ? "text-xl sm:text-2xl" : "text-[5.6vw]"}`}>
      <div className={compact?"w-9 shrink-0":"w-[3.6em] shrink-0"}>
        <StickerMotion settings={settings}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={sticker}
          alt=""
          width={384}
          height={384}
          className="h-auto w-full drop-shadow-md"
        />
        </StickerMotion>
      </div>
      <div className="flex min-w-0 flex-col items-start gap-[.12em]">
        <span className="rounded-full bg-[#ffd2e3] px-[.85em] py-[.3em] text-[.42em] font-extrabold leading-none tracking-wider text-[#14223e]">
          THANK YOU
        </span>
        <p className="flex max-w-full font-extrabold">
          <span className="truncate">{purchase.name}</span>
          <span className="shrink-0 text-[#ffd2e3]">님</span>
        </p>
        {purchase.product && (
          <p className="line-clamp-2 break-words text-[.5em] font-medium leading-snug text-white/80">{purchase.product}</p>
        )}
        <p className="break-keep text-[.7em] font-bold text-[#ffd2e3]">구매 감사합니다!</p>
      </div>
    </div>
  );
}
