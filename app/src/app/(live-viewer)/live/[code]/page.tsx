import { liveShareMetadata } from "@/lib/live/shareMetadata";
import LiveChannelPage from "./LiveChannelPage";

export function generateMetadata({ params, searchParams }: {
  params: { code: string };
  searchParams: { login?: string | string[] };
}) {
  // 비로그인 시청 링크는 이 대문에서 로그인 후 방송으로 돌아간다.
  return liveShareMetadata(params.code, searchParams.login === "watch" ? "watch" : "channel");
}

export default function Page({ params }: { params: { code: string } }) {
  return <LiveChannelPage code={params.code} />;
}
