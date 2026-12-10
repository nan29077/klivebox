-- 셀러샵 주문서 개편 (계좌 입금 / 카드 결제)
-- 모두 추가(additive) 변경이며 기존 데이터는 삭제·변경되지 않습니다.
-- productId 는 NULL 허용으로만 완화 → 기존 상품 연결 주문서는 값이 그대로 유지됩니다.
--
-- 실행 전 확인:
--   npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script
-- 데이터 손실 경고가 보이면 즉시 중단할 것.

ALTER TABLE `social_orders`
  MODIFY COLUMN `productId` VARCHAR(191) NULL;

ALTER TABLE `social_orders`
  ADD COLUMN `orderType`      VARCHAR(20)    NULL DEFAULT 'ACCOUNT',
  ADD COLUMN `title`          VARCHAR(191)   NULL,
  ADD COLUMN `amount`         DECIMAL(12,2)  NULL,
  ADD COLUMN `paymentStatus`  VARCHAR(20)    NULL DEFAULT 'PENDING',
  ADD COLUMN `shippingStatus` VARCHAR(20)    NULL DEFAULT 'PENDING',
  ADD COLUMN `payToken`       VARCHAR(64)    NULL,
  ADD COLUMN `pgTid`          VARCHAR(100)   NULL,
  ADD COLUMN `paidAt`         DATETIME(3)    NULL;

-- 기존 주문서는 전부 계좌 입금 주문서로 채운다.
UPDATE `social_orders`
   SET `orderType` = 'ACCOUNT'
 WHERE `orderType` IS NULL;

-- 기존 입금확인(CONFIRMED) 건은 결제완료로 승계한다.
UPDATE `social_orders`
   SET `paymentStatus` = 'PAID'
 WHERE `status` = 'CONFIRMED' AND (`paymentStatus` IS NULL OR `paymentStatus` = 'PENDING');

CREATE UNIQUE INDEX `social_orders_payToken_key` ON `social_orders`(`payToken`);
CREATE INDEX `social_orders_sellerId_orderType_idx` ON `social_orders`(`sellerId`, `orderType`);
