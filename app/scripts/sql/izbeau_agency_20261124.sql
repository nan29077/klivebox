-- 에이전시·셀러 직업군 표 추가 (2026-11-24)
-- 에이전시(로그인 없는 꼬리표)·셀러 꼬리표(직업군·소속 에이전시)·에이전시 월 정산 기록. 새 표 3개만 만든다.
-- 기존 표·데이터는 전혀 바꾸지 않는다. (이미 있으면 "already exists" 오류로 멈추고 아무것도 바뀌지 않음)

-- CreateTable
CREATE TABLE `mall_agencies` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `code` VARCHAR(191) NOT NULL,
    `managerName` VARCHAR(191) NULL,
    `phone` VARCHAR(191) NULL,
    `email` VARCHAR(191) NULL,
    `settleMethod` VARCHAR(191) NOT NULL DEFAULT 'INVOICE',
    `bankName` VARCHAR(191) NULL,
    `accountNumber` VARCHAR(191) NULL,
    `accountHolder` VARCHAR(191) NULL,
    `sellerdaRate` DECIMAL(5, 2) NULL,
    `mallRate` DECIMAL(5, 2) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `memo` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `mall_agencies_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_seller_tags` (
    `userId` VARCHAR(191) NOT NULL,
    `occupation` VARCHAR(191) NULL,
    `agencyId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `mall_seller_tags_agencyId_idx`(`agencyId`),
    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_agency_payouts` (
    `id` VARCHAR(191) NOT NULL,
    `agencyId` VARCHAR(191) NOT NULL,
    `month` VARCHAR(7) NOT NULL,
    `channel` VARCHAR(10) NOT NULL,
    `sales` DECIMAL(14, 2) NOT NULL,
    `rate` DECIMAL(5, 2) NOT NULL,
    `amount` DECIMAL(14, 2) NOT NULL,
    `paidAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `memo` TEXT NULL,
    `createdBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `mall_agency_payouts_month_idx`(`month`),
    UNIQUE INDEX `mall_agency_payouts_agencyId_month_channel_key`(`agencyId`, `month`, `channel`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
