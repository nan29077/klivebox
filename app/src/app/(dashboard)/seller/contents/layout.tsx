import { redirect } from "next/navigation";

// K 라이브 박스에서는 콘텐츠 관리 기능을 쓰지 않는다 (2026-11-22) — 메뉴는 숨기고, 주소로 들어와도 홈으로 보낸다.
// 데이터는 지우지 않는다. 다시 쓰려면 이 파일과 레이아웃의 숨김 목록(HIDDEN_MENU_HREFS)만 되돌리면 된다.
export default function ContentsDisabledLayout(_props: { children: React.ReactNode }) {
  redirect("/seller");
}
