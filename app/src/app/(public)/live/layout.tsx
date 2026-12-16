import { shareCard } from "@/lib/klivebox/shareMetadata";
import { LIVE_SHARE_CARDS } from "@/lib/live/share";

export function generateMetadata() {
  const card = LIVE_SHARE_CARDS.channel;
  const title = "라이브 쇼핑 | K 라이브 박스";
  return {
    title,
    ...shareCard(title, `${card.slogan} · 방송 중인 셀러와 예정된 라이브를 찾아보세요.`,
      card.image, "K 라이브 박스", { path: "/live", alt: `${card.alt} — ${card.slogan}` }),
  };
}

export default function LiveDirectoryLayout({ children }: { children: React.ReactNode }) {
  return children;
}
