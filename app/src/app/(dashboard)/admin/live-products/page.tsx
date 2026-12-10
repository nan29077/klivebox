import { redirect } from "next/navigation";

// 최고관리자 "라이브 상품관리" 메뉴는 없앴습니다(2026-12-03).
// 방송에 올릴 수 있는 상품은 승인(상품 승인·셀러 판매 승인)으로 정하고, 방송마다 셀러가 노출 스위치로 켜고 끕니다.
export default function AdminLiveProductsRemoved() {
  redirect("/admin/products");
}
