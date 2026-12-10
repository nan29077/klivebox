-- 2026-09-07 평생번호 구매링크 (문자로 "3번" 하면 3번 상품 주문서 링크 회신)
--
--   seller_quick_products.linkNo   : 셀러별 상품 번호 (1, 2, 3…). 삭제해도 남은 번호는 안 바뀐다.
--   seller_profiles.moLinkTemplate : 구매링크 회신 문구 (비면 코드 기본값)
--   mo_messages.linkNos            : 문자에서 읽어낸 번호 ("3" / "3,5"). 있으면 구매링크가 나간 건.
--
-- 실행은 scripts/sql/apply-mo-purchase-link.ts 로 (컬럼 유무를 확인하고 번호 백필까지 한다).
-- 이 파일은 무엇이 바뀌는지 읽기 위한 기록용이다.

ALTER TABLE `seller_quick_products` ADD COLUMN `linkNo` INT NULL;
ALTER TABLE `seller_quick_products` ADD UNIQUE INDEX `seller_quick_products_sellerId_linkNo_key` (`sellerId`, `linkNo`);
ALTER TABLE `seller_profiles` ADD COLUMN `moLinkTemplate` TEXT NULL;
ALTER TABLE `mo_messages` ADD COLUMN `linkNos` VARCHAR(100) NULL;

-- 기존 상품 번호 백필: 셀러별 등록 순서(sortOrder, createdAt)대로 1부터
-- (apply-mo-purchase-link.ts 가 같은 일을 한다)
