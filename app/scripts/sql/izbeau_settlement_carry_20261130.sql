-- izbeau 전용. 기존 기록은 유지하고 새 정산 필드만 추가합니다. 최초 1회 적용.
ALTER TABLE `mall_rewards`
  ADD COLUMN `recoveredAmount` DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE `mall_partner_rewards`
  ADD COLUMN `recoveredAmount` DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE `orders`
  ADD COLUMN `cardRateSnap` DECIMAL(5,2) NULL;
ALTER TABLE `social_orders`
  ADD COLUMN `cardRateSnap` DECIMAL(5,2) NULL;
