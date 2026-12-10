-- 계정 가입 승인·소속 구조(총판·파트너·바이어·인플루언서·셀러)·주문 귀속·상위 수익·라이브 특가·테스트 계정 표 추가 (2026-11-22, 2026-11-23 개정) — 이즈뷰셀러다
-- 새 표 7개만 만든다(account_applications, mall_account_profiles, mall_order_attributions, mall_partner_rewards, mall_live_prices, test_accounts, mall_product_brands).
-- 기존 표·데이터는 전혀 바꾸지 않는다. DROP·ALTER 없음. 이미 있으면 "already exists" 오류로 멈추고 아무것도 바뀌지 않음.
-- 실행 전에 배포해도 기존 기능은 그대로 동작하고, 가입 신청·소속 수수료·라이브 특가 기능만 꺼져 있다.

CREATE TABLE `account_applications` (
    `userId` VARCHAR(191) NOT NULL,
    `type` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `name` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NULL,
    `data` TEXT NULL,
    `partnerCode` VARCHAR(191) NULL,
    `rejectReason` TEXT NULL,
    `submittedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `reviewedAt` DATETIME(3) NULL,
    `reviewedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `account_applications_status_submittedAt_idx`(`status`, `submittedAt`),
    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `mall_account_profiles` (
    `userId` VARCHAR(191) NOT NULL,
    `type` VARCHAR(191) NOT NULL,
    `parentUserId` VARCHAR(191) NULL,
    `partnerCode` VARCHAR(191) NULL,
    `commissionRate` DECIMAL(5, 2) NULL,
    `canApprove` BOOLEAN NOT NULL DEFAULT false,
    `brandBasis` VARCHAR(191) NULL,
    `brandRate` DECIMAL(5, 2) NULL,
    `sellerdaEnabled` BOOLEAN NOT NULL DEFAULT false,
    `sellerRequestedAt` DATETIME(3) NULL,
    `isTest` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `mall_account_profiles_partnerCode_key`(`partnerCode`),
    INDEX `mall_account_profiles_parentUserId_idx`(`parentUserId`),
    INDEX `mall_account_profiles_type_idx`(`type`),
    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `mall_order_attributions` (
    `orderId` VARCHAR(191) NOT NULL,
    `captainSellerId` VARCHAR(191) NULL,
    `captainUserId` VARCHAR(191) NULL,
    `captainType` VARCHAR(191) NULL,
    `captainRate` DECIMAL(5, 2) NULL,
    `partnerUserId` VARCHAR(191) NULL,
    `partnerRate` DECIMAL(5, 2) NULL,
    `chain` TEXT NULL,
    `isTest` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `mall_order_attributions_partnerUserId_idx`(`partnerUserId`),
    PRIMARY KEY (`orderId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `mall_partner_rewards` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `partnerUserId` VARCHAR(191) NOT NULL,
    `side` VARCHAR(191) NOT NULL DEFAULT 'SELLER',
    `level` INTEGER NOT NULL DEFAULT 1,
    `sourceUserId` VARCHAR(191) NULL,
    `influencerSellerId` VARCHAR(191) NULL,
    `baseAmount` DECIMAL(12, 2) NOT NULL,
    `rate` DECIMAL(5, 2) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `status` ENUM('PENDING', 'CONFIRMED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `confirmedAt` DATETIME(3) NULL,
    `cancelledAt` DATETIME(3) NULL,
    `settledAt` DATETIME(3) NULL,
    `clawbackAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `mall_partner_rewards_partnerUserId_status_idx`(`partnerUserId`, `status`),
    UNIQUE INDEX `mall_partner_rewards_orderId_partnerUserId_side_key`(`orderId`, `partnerUserId`, `side`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `mall_live_prices` (
    `productId` VARCHAR(191) NOT NULL,
    `livePrice` DECIMAL(12, 2) NOT NULL,
    `updatedBy` VARCHAR(191) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`productId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `test_accounts` (
    `userId` VARCHAR(191) NOT NULL,
    `label` VARCHAR(191) NOT NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `mall_product_brands` (
    `productId` VARCHAR(191) NOT NULL,
    `brandUserId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `mall_product_brands_brandUserId_idx`(`brandUserId`),
    PRIMARY KEY (`productId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
