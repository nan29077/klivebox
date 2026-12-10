import FriendlyNotFound from "@/components/shared/FriendlyNotFound";

// 사이트 전체 '없는 페이지' (2026-11-27) — 영어 404 대신 안내. 상태 코드는 그대로 404.
export default function NotFound() {
  return <FriendlyNotFound />;
}
