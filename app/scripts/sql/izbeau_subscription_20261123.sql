-- 셀러 구독 표 + 상품 최저가 표 추가 (2026-11-23)
-- 구독(회원 1명당 셀러 1명 = 폐쇄몰 캡틴)·구독 변경 이력·폐쇄몰 상품별 쿠팡/네이버 최저가. 새 표 3개만 만든다.
-- 기존 표·데이터는 전혀 바꾸지 않는다. (이미 있으면 "already exists" 오류로 멈추고 아무것도 바뀌지 않음)

-- CreateTable
CREATE TABLE `seller_subscriptions` (
    `userId` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NOT NULL,
    `source` VARCHAR(191) NOT NULL DEFAULT 'SUBSCRIBE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `changedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `seller_subscriptions_sellerId_idx`(`sellerId`),
    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `seller_subscription_logs` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `fromSellerId` VARCHAR(191) NULL,
    `toSellerId` VARCHAR(191) NOT NULL,
    `source` VARCHAR(191) NOT NULL DEFAULT 'SUBSCRIBE',
    `actorUserId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `seller_subscription_logs_userId_idx`(`userId`),
    INDEX `seller_subscription_logs_fromSellerId_idx`(`fromSellerId`),
    INDEX `seller_subscription_logs_toSellerId_idx`(`toSellerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_product_market_prices` (
    `productId` VARCHAR(191) NOT NULL,
    `searchKeyword` VARCHAR(191) NULL,
    `coupangPrice` INTEGER NULL,
    `coupangUrl` TEXT NULL,
    `coupangTitle` TEXT NULL,
    `coupangSource` VARCHAR(191) NULL,
    `coupangCheckedAt` DATETIME(3) NULL,
    `naverPrice` INTEGER NULL,
    `naverUrl` TEXT NULL,
    `naverTitle` TEXT NULL,
    `naverMallName` VARCHAR(191) NULL,
    `naverSource` VARCHAR(191) NULL,
    `naverCheckedAt` DATETIME(3) NULL,
    `updatedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`productId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
