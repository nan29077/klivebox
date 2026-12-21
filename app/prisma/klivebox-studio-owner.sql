-- 기존 기기 테이블을 사용하는 설치에서만 추가한다. 신규 설치는 klivebox-studio.sql에 포함된다.
ALTER TABLE `klive_devices` ADD COLUMN `hostUserId` VARCHAR(191) NULL;
