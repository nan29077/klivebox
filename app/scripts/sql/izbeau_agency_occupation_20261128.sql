-- 셀러다: 에이전시 가입 때 받는 '하는 일'(아카데미·MCN·쇼룸·기타 직접 입력)·사업자번호 칸 추가 (2026-11-28)
-- sellerda_agency_accounts 표에 칸 2개만 더한다. 기존 데이터는 바꾸지 않는다(기존 에이전시는 비어 있음 → 화면에 '-').
-- izbeau_agency_login_20261128.sql(표 만들기)이 먼저 실행돼 있어야 한다.
-- 셀러다 새 DB를 scripts/izbeau-db-setup.cjs 로 만들면 이 칸들도 자동으로 들어가므로 따로 실행할 필요 없다.
-- 셀러브릭스 운영 DB에서는 실행하지 않는다.

ALTER TABLE `sellerda_agency_accounts` ADD COLUMN `occupation` VARCHAR(40) NULL;
ALTER TABLE `sellerda_agency_accounts` ADD COLUMN `bizNumber` VARCHAR(20) NULL;
