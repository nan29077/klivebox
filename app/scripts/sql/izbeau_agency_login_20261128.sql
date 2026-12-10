-- 셀러다: 에이전시 직접 가입·로그인 / 에이전시가 등록한 셀러 기록 (2026-11-28)
-- 새 표 2개만 만든다. 기존 표·데이터는 전혀 바꾸지 않는다. (이미 있으면 "already exists" 오류로 멈추고 아무것도 바뀌지 않음)
-- 셀러브릭스 코드는 이 표를 쓰지 않으므로 같은 DB 에 있어도 셀러브릭스 동작에는 영향이 없다.
-- 먼저 izbeau_agency_20261124.sql(에이전시 표 3개)이 실행돼 있어야 에이전시 화면이 동작한다.

CREATE TABLE `sellerda_agency_accounts` (
    `agencyId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `status` VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    `rejectReason` TEXT NULL,
    `appliedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `decidedAt` DATETIME(3) NULL,
    `decidedBy` VARCHAR(191) NULL,
    `linkVisits` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `sellerda_agency_accounts_userId_key`(`userId`),
    INDEX `sellerda_agency_accounts_status_idx`(`status`),
    PRIMARY KEY (`agencyId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sellerda_agency_seller_regs` (
    `userId` VARCHAR(191) NOT NULL,
    `agencyId` VARCHAR(191) NOT NULL,
    `createdBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sellerda_agency_seller_regs_agencyId_idx`(`agencyId`),
    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
