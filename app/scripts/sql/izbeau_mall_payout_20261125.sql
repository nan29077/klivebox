-- 폐쇄몰 셀러 출금 신청 표 추가 (2026-11-25)
-- 셀러가 몰(브랜드다·바이브릭스)에서 모은 적립금을 출금 신청하면 여기에 쌓이고, 최고관리자가 승인·지급·반려한다.
-- 새 표 1개만 만든다. 기존 표·데이터는 전혀 바꾸지 않는다. (이미 있으면 "already exists" 오류로 멈추고 아무것도 바뀌지 않음)

-- CreateTable
CREATE TABLE `mall_payout_requests` (
    `id` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `channel` VARCHAR(20) NOT NULL DEFAULT 'MALL',
    `mallName` VARCHAR(40) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `commissionRate` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `commissionAmount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `withholdingTaxAmount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `actualPayoutAmount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `status` VARCHAR(20) NOT NULL DEFAULT 'REQUESTED',
    `isBusiness` BOOLEAN NOT NULL DEFAULT false,
    `bizNumber` VARCHAR(191) NULL,
    `companyName` VARCHAR(191) NULL,
    `bankName` VARCHAR(191) NULL,
    `accountNumber` VARCHAR(191) NULL,
    `accountHolder` VARCHAR(191) NULL,
    `note` TEXT NULL,
    `requestedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `processedAt` DATETIME(3) NULL,
    `processedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `mall_payout_requests_sellerId_idx`(`sellerId`),
    INDEX `mall_payout_requests_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
