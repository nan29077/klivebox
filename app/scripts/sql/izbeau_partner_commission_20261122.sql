-- 파트너(구 노드) 자동 정산 표 추가 (2026-11-22) — 이즈뷰셀러다
-- 새 표 2개(partner_commissions, partner_rates)만 만든다. 기존 표·데이터는 전혀 바꾸지 않는다.
-- (이미 있으면 "already exists" 오류로 멈추고 아무것도 바뀌지 않음)
-- 배포 전에 먼저 실행한다. 실행 전에 배포해도 기존 기능은 그대로 동작하고, 파트너 자동 적립만 꺼져 있다.

-- CreateTable
CREATE TABLE `partner_commissions` (
    `id` VARCHAR(191) NOT NULL,
    `partnerUserId` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `source` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NULL,
    `brandId` VARCHAR(191) NULL,
    `middleAdminId` VARCHAR(191) NULL,
    `baseAmount` DECIMAL(12, 2) NOT NULL,
    `commissionRate` DECIMAL(5, 2) NOT NULL,
    `commissionAmount` DECIMAL(12, 2) NOT NULL,
    `status` ENUM('PENDING', 'CONFIRMED', 'PAID', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `settlementId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `partner_commissions_partnerUserId_status_idx`(`partnerUserId`, `status`),
    INDEX `partner_commissions_orderId_idx`(`orderId`),
    INDEX `partner_commissions_settlementId_idx`(`settlementId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `partner_rates` (
    `userId` VARCHAR(191) NOT NULL,
    `commissionRate` DECIMAL(5, 2) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
