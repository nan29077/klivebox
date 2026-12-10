-- 2026-11-30 브랜드다 배분: 카드 결제 수수료를 뺀 금액 기준 + 파트너 브랜드다 수수료
-- 새 칸만 추가합니다(기존 데이터는 바뀌지 않음). izbeau-db-setup.cjs 가 자동으로 넣으므로 보통은 따로 실행할 필요 없음.
-- ※ 셀러브릭스 운영 DB에는 실행하지 마세요.
ALTER TABLE `mall_orders`
  ADD COLUMN `cardRateSnap` DECIMAL(5,2) NULL,
  ADD COLUMN `izbeauRateSnap` DECIMAL(5,2) NULL,
  ADD COLUMN `partnerUserIdSnap` VARCHAR(191) NULL,
  ADD COLUMN `partnerRateSnap` DECIMAL(5,2) NULL,
  ADD COLUMN `rewardPayerSnap` VARCHAR(10) NULL;
ALTER TABLE `sellerda_partner_info`
  ADD COLUMN `mallRate` DECIMAL(5,2) NULL;
