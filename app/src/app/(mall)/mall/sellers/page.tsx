import { redirect } from "next/navigation";
export const dynamic = "force-dynamic";
// 라이브 셀러 메뉴는 2026-11-23 본 사이트(K 라이브 박스)로 옮겼다. 2026-11-24 사이트 분리 — 몰 홈으로 보낸다.
export default function MallSellersPage() {
  redirect("/mall");
}
