-- 2026-10-09: 배송 기능 배포에 필요한 컬럼만 추가한다.
-- 실행 전 정보 스키마에서 아래 네 컬럼이 모두 없는지 확인한다.
-- 전체 prisma db push는 공동구매 테이블과 컬럼을 삭제하므로 사용하지 않는다.

ALTER TABLE `social_orders` ADD COLUMN `deliveryCourier` VARCHAR(50) NULL;
ALTER TABLE `social_orders` ADD COLUMN `deliveryTracking` VARCHAR(50) NULL;
ALTER TABLE `social_orders` ADD COLUMN `shippedAt` DATETIME(3) NULL;
ALTER TABLE `seller_profiles` ADD COLUMN `shippingAlimtalkEnabled` BOOLEAN NOT NULL DEFAULT false;
