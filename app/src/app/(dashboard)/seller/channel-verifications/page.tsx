import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

// SNS 채널 구독 인증(PICK 채널 인증 할인)은 2026-11-23 폐지 — 지난 기록은 DB 에 그대로 남겨 둔다.
export default function ChannelVerificationsClosedPage() {
  redirect("/seller/fans");
}
