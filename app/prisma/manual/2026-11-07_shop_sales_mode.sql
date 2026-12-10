-- 2026-11-07 셀러샵 판매 방식 칸 추가 (SellerProfile.shopSalesMode)
-- 값: ORDER_FORM(주문서로 받기) / PRODUCTS(상품 진열해서 팔기) / BOTH(둘 다). 비어 있으면 BOTH 로 취급.
-- 기존 셀러는 모두 NULL 로 남으므로 셀러샵 화면이 바뀌지 않는다.
-- db push 대신 이 파일만 적용한다: 운영 DB 에 공동구매 테이블 정리가 남아 있어 db push 가 DROP 을 실행하기 때문.
-- ★ 코드 배포보다 먼저 실행할 것 (새 코드는 이 칸이 있다고 보고 셀러 정보를 읽는다).
ALTER TABLE `seller_profiles` ADD COLUMN `shopSalesMode` VARCHAR(20) NULL;
