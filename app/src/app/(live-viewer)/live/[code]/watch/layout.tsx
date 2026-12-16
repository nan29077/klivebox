import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { liveShareMetadata } from "@/lib/live/shareMetadata";

export function generateMetadata({ params }: { params: { code: string } }) {
  return liveShareMetadata(params.code, "watch");
}

// 비로그인 시청 링크 → 대문(2026-12-16): 로그인하지 않은 사람이 시청 주소로 바로 오면 대문으로 보낸다.
// 대문에서 미리보기와 로그인 안내를 보고, 로그인하면 시청 화면으로 돌아온다(?login=watch).
export default async function LiveWatchLayout({ children, params }: { children: React.ReactNode; params: { code: string } }) {
  const session = await auth();
  if (!session?.user) redirect(`/live/${encodeURIComponent(params.code)}?login=watch`);
  return <>{children}</>;
}
