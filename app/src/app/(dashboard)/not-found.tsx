import FriendlyNotFound from "@/components/shared/FriendlyNotFound";

// 관리 화면 안 '없는 페이지' (2026-11-27) — 왼쪽 메뉴는 그대로 두고 본문에 안내
export default function DashboardNotFound() {
  return <FriendlyNotFound variant="dashboard" />;
}
