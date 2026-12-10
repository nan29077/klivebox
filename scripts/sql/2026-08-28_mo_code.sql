-- 1588 대표번호 + 셀러 고유번호 4자리
-- 대표번호(1588-XXXX)는 .env 의 MO_REPRESENTATIVE_NUMBER 에 두고, 여기엔 뒤 4자리만 저장한다.
-- 아직 배정된 셀러가 없어 옮길 데이터는 없다.

ALTER TABLE `seller_profiles`
  ADD COLUMN `moCode` VARCHAR(8) NULL AFTER `moNumber`;

ALTER TABLE `seller_profiles`
  ADD UNIQUE INDEX `seller_profiles_moCode_key` (`moCode`);
