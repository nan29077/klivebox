-- 카드 주문서 셀러 메모 + 주문서 작성자(구매자 계정)
--   sellerMemo  : 카드 결제창에 그대로 보이는 셀러 메모
--   buyerUserId : 주문서를 쓴 구매자 계정. 결제 링크를 연 사람과 대조한다.
-- 칸을 더하기만 한다. 기존 데이터는 바뀌지 않는다.

ALTER TABLE `social_orders`
  ADD COLUMN `sellerMemo` TEXT NULL AFTER `amount`,
  ADD COLUMN `buyerUserId` VARCHAR(191) NULL AFTER `sellerMemo`;

ALTER TABLE `social_orders`
  ADD INDEX `social_orders_buyerUserId_idx` (`buyerUserId`);
