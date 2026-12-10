// 채널 방송의 진행 셀러 표시(2026-12-08 2차, K 라이브 박스) — 시청 화면·라이브 목록에서 '누가 진행하는지' 이름과 사진을 보여 준다
import { pickSellerAvatar } from "@/lib/defaults";

const getImageUrl = (url: string): string => (/^(https?:|blob:|data:)/.test(url) || url.startsWith("/") ? url : `/${url}`);

export type AppearSeller = { shopName: string; image: string | null; slug?: string | null } | null | undefined;

export default function AppearSellerChip({ appear, tone = "light", className = "" }: { appear: AppearSeller; tone?: "light" | "dark" | "overlay"; className?: string }) {
  if (!appear?.shopName) return null;
  const src = appear.image ? getImageUrl(appear.image) : pickSellerAvatar(appear.slug || appear.shopName);
  const color =
    tone === "dark" ? "bg-white/10 text-white/85" : tone === "overlay" ? "bg-black/35 text-white" : "bg-[#eef4ff] text-[#2f4fb5]";
  return (
    <span className={`inline-flex max-w-full items-center gap-1 rounded-full py-0.5 pl-0.5 pr-2 text-[10px] font-bold ${color} ${className}`} data-testid="appear-seller-chip">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className="h-4 w-4 shrink-0 rounded-full object-cover" />
      <span className="truncate">진행 {appear.shopName}</span>
    </span>
  );
}
