import { LoadingState } from "@/components/ui/States";

// 주문 관리 화면 로딩 — 공용 LoadingState (다른 메뉴와 같은 스피너)
export default function Loading() {
  return <LoadingState label="주문을 불러오는 중..." className="py-24" />;
}
