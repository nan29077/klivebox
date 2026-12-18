import { BrandSymbol } from "@/components/shared/BrandProvider";

type Props = {
  compact?: boolean;
  label?: string;
};

export default function LiveLoading({ compact = false, label = "라이브를 불러오는 중" }: Props) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={compact ? "pointer-events-none" : "fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 lg:gap-5 bg-[#f8f6fb] px-6 text-center"}
      style={compact ? undefined : { backgroundImage: "radial-gradient(ellipse at 35% 40%, #fbe9ee 0%, transparent 52%), radial-gradient(ellipse at 72% 68%, #e4eefa 0%, transparent 50%)" }}
    >
      <span
        aria-hidden="true"
        className={`relative grid shrink-0 place-items-center rounded-full bg-white shadow-lg ring-1 ring-black/10 ${compact ? "h-10 w-10 lg:h-14 lg:w-14" : "h-[60px] w-[60px] lg:h-24 lg:w-24"}`}
      >
        <span className="absolute inset-1 rounded-full border-2 lg:border-[3px] border-[#e7e4f0] border-t-[#3965a5] border-r-[#b7798d] motion-safe:animate-spin motion-safe:[animation-duration:1.4s]" />
        <BrandSymbol alt="" width={52} height={52} className={compact ? "h-5 w-5 object-contain lg:h-7 lg:w-7" : "h-8 w-8 object-contain lg:h-[52px] lg:w-[52px]"} />
      </span>
      <span className={compact ? "sr-only" : "text-[15px] font-semibold text-[#28344c]"}>{label}</span>
    </div>
  );
}
