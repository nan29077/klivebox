import { redirect } from "next/navigation";

// 총판(구 노드)은 예전 노드 기능(상품 최종 등록·전체 회원·주문·정산 관리 등)을 쓰지 않는다 (2026-11-23)
// 데이터는 지우지 않는다. 총판 관리 화면으로 보낸다.
export default function RemovedNodeFeatureLayout(_props: { children: React.ReactNode }) {
  redirect("/node/mall");
}
