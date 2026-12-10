-- 셀러다: 파트너가 가입할 때 고르는 '하는 일'(아카데미·MCN·쇼룸·기타 직접 입력) 저장 표 (2026-11-28)
-- 새 표 1개만 만든다. 기존 표(middle_admin_profiles 등)·데이터는 전혀 바꾸지 않는다.
-- 셀러다 새 DB를 scripts/izbeau-db-setup.cjs 로 만들면 자동으로 들어가므로 따로 실행할 필요 없다.
-- 셀러브릭스 운영 DB에서는 실행하지 않는다.

CREATE TABLE `sellerda_partner_info` (
    `middleAdminId` VARCHAR(191) NOT NULL,
    `occupation` VARCHAR(40) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`middleAdminId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
