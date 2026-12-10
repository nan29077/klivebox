-- 이즈뷰셀러다 종합 폐쇄몰 테이블 생성 (2026-11-20, 2026-11-21 다시 만듦: 이전 파일은 표 정의 끝부분이 빠져 실행되지 않았음)
-- 새 mall_* 테이블과 그 사이 외래키만 만든다. 기존 테이블은 전혀 바꾸지 않는다.
-- 반드시 개발용 DB에서 먼저 실행해 확인하고, 운영 DB 반영은 대표 지시 후 백업과 함께 한다.
-- 개발 DB 적용: MALL_DEV_DATABASE_URL="..." node scripts/mall-db-apply.cjs --yes

-- CreateTable
CREATE TABLE `mall_categories` (
    `id` VARCHAR(191) NOT NULL,
    `parentId` VARCHAR(191) NULL,
    `name` VARCHAR(191) NOT NULL,
    `imageUrl` VARCHAR(191) NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sourceKeys` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `mall_categories_parentId_idx`(`parentId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_products` (
    `id` VARCHAR(191) NOT NULL,
    `source` ENUM('API', 'MANUAL', 'EXCEL') NOT NULL DEFAULT 'MANUAL',
    `externalId` VARCHAR(191) NULL,
    `sourceCategory` VARCHAR(191) NULL,
    `categoryId` VARCHAR(191) NULL,
    `name` VARCHAR(191) NOT NULL,
    `brandName` VARCHAR(191) NULL,
    `thumbnail` TEXT NULL,
    `images` TEXT NULL,
    `description` LONGTEXT NULL,
    `options` TEXT NULL,
    `listPrice` DECIMAL(12, 2) NOT NULL,
    `supplyPrice` DECIMAL(12, 2) NOT NULL,
    `shippingFee` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `stock` INTEGER NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `isSoldOut` BOOLEAN NOT NULL DEFAULT false,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `syncedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `mall_products_categoryId_isActive_idx`(`categoryId`, `isActive`),
    UNIQUE INDEX `mall_products_source_externalId_key`(`source`, `externalId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_banners` (
    `id` VARCHAR(191) NOT NULL,
    `position` VARCHAR(191) NOT NULL DEFAULT 'MAIN',
    `title` VARCHAR(191) NOT NULL,
    `subtitle` VARCHAR(191) NULL,
    `imageUrl` TEXT NOT NULL,
    `mobileImageUrl` TEXT NULL,
    `linkUrl` TEXT NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `startAt` DATETIME(3) NULL,
    `endAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `mall_banners_position_isActive_idx`(`position`, `isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_exhibitions` (
    `id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `subtitle` VARCHAR(191) NULL,
    `bannerUrl` TEXT NULL,
    `productIds` TEXT NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_seller_codes` (
    `id` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NOT NULL,
    `code` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `isCoupon` BOOLEAN NOT NULL DEFAULT false,
    `discountRate` DECIMAL(5, 2) NULL,
    `maxUses` INTEGER NULL,
    `usedCount` INTEGER NOT NULL DEFAULT 0,
    `startAt` DATETIME(3) NULL,
    `endAt` DATETIME(3) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `mall_seller_codes_code_key`(`code`),
    INDEX `mall_seller_codes_sellerId_idx`(`sellerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_seller_rates` (
    `sellerId` VARCHAR(191) NOT NULL,
    `discountRate` DECIMAL(5, 2) NULL,
    `commissionRate` DECIMAL(5, 2) NULL,
    `selfDiscountRate` DECIMAL(5, 2) NULL,
    `memo` VARCHAR(191) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`sellerId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_members` (
    `userId` VARCHAR(191) NOT NULL,
    `entryType` ENUM('SELLER', 'CREW', 'SELF', 'NONE') NOT NULL DEFAULT 'NONE',
    `captainSellerId` VARCHAR(191) NULL,
    `sellerCodeId` VARCHAR(191) NULL,
    `inviterUserId` VARCHAR(191) NULL,
    `discountRate` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `inviteCode` VARCHAR(191) NOT NULL,
    `pointBalance` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `joinedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `phone` VARCHAR(191) NULL,
    `phoneSource` VARCHAR(191) NULL,
    `benefitRevokedAt` DATETIME(3) NULL,
    `benefitRevokedBy` VARCHAR(191) NULL,
    `benefitRevokeReason` VARCHAR(191) NULL,

    UNIQUE INDEX `mall_members_inviteCode_key`(`inviteCode`),
    UNIQUE INDEX `mall_members_phone_key`(`phone`),
    INDEX `mall_members_captainSellerId_idx`(`captainSellerId`),
    INDEX `mall_members_inviterUserId_idx`(`inviterUserId`),
    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_personal_invites` (
    `id` VARCHAR(191) NOT NULL,
    `token` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NOT NULL,
    `codeId` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(191) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `usedAt` DATETIME(3) NULL,
    `usedByUserId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `mall_personal_invites_token_key`(`token`),
    INDEX `mall_personal_invites_sellerId_createdAt_idx`(`sellerId`, `createdAt`),
    INDEX `mall_personal_invites_phone_idx`(`phone`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_cart_items` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `option` TEXT NULL,
    `quantity` INTEGER NOT NULL DEFAULT 1,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `mall_cart_items_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_orders` (
    `id` VARCHAR(191) NOT NULL,
    `orderNumber` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `status` ENUM('PENDING', 'PAID', 'PREPARING', 'SHIPPING', 'DELIVERED', 'CONFIRMED', 'CANCELLED', 'RETURNED') NOT NULL DEFAULT 'PENDING',
    `listAmount` DECIMAL(12, 2) NOT NULL,
    `discountRate` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `discountAmount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `itemAmount` DECIMAL(12, 2) NOT NULL,
    `pointUsed` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `shippingFee` DECIMAL(12, 2) NOT NULL DEFAULT 0,
    `finalAmount` DECIMAL(12, 2) NOT NULL,
    `rewardRate` DECIMAL(5, 2) NULL,
    `entryType` ENUM('SELLER', 'CREW', 'SELF', 'NONE') NOT NULL DEFAULT 'NONE',
    `captainSellerId` VARCHAR(191) NULL,
    `inviterUserId` VARCHAR(191) NULL,
    `payMethod` VARCHAR(191) NULL,
    `pgProvider` VARCHAR(191) NULL,
    `pgTid` VARCHAR(191) NULL,
    `paidAt` DATETIME(3) NULL,
    `receiverName` VARCHAR(191) NULL,
    `receiverPhone` VARCHAR(191) NULL,
    `zipCode` VARCHAR(191) NULL,
    `address1` VARCHAR(191) NULL,
    `address2` VARCHAR(191) NULL,
    `memo` VARCHAR(191) NULL,
    `externalOrderNo` VARCHAR(191) NULL,
    `forwardedAt` DATETIME(3) NULL,
    `courier` VARCHAR(191) NULL,
    `trackingNo` VARCHAR(191) NULL,
    `deliveredAt` DATETIME(3) NULL,
    `confirmedAt` DATETIME(3) NULL,
    `cancelledAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `mall_orders_orderNumber_key`(`orderNumber`),
    INDEX `mall_orders_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `mall_orders_status_idx`(`status`),
    INDEX `mall_orders_captainSellerId_idx`(`captainSellerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_order_items` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `productName` VARCHAR(191) NOT NULL,
    `optionLabel` VARCHAR(191) NULL,
    `quantity` INTEGER NOT NULL,
    `unitListPrice` DECIMAL(12, 2) NOT NULL,
    `unitPrice` DECIMAL(12, 2) NOT NULL,
    `unitSupply` DECIMAL(12, 2) NOT NULL,
    `lineAmount` DECIMAL(12, 2) NOT NULL,

    INDEX `mall_order_items_orderId_idx`(`orderId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_rewards` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `type` ENUM('CAPTAIN_COMMISSION', 'CREW_POINT') NOT NULL,
    `beneficiaryUserId` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NULL,
    `baseAmount` DECIMAL(12, 2) NOT NULL,
    `rate` DECIMAL(5, 2) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `status` ENUM('PENDING', 'CONFIRMED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `confirmedAt` DATETIME(3) NULL,
    `cancelledAt` DATETIME(3) NULL,
    `settledAt` DATETIME(3) NULL,
    `clawbackAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `mall_rewards_beneficiaryUserId_status_idx`(`beneficiaryUserId`, `status`),
    UNIQUE INDEX `mall_rewards_orderId_type_key`(`orderId`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_point_ledger` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `delta` DECIMAL(12, 2) NOT NULL,
    `balanceAfter` DECIMAL(12, 2) NOT NULL,
    `reason` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NULL,
    `rewardId` VARCHAR(191) NULL,
    `memo` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `mall_point_ledger_userId_createdAt_idx`(`userId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mall_cs_requests` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NULL,
    `userId` VARCHAR(191) NOT NULL,
    `type` ENUM('INQUIRY', 'CANCEL', 'RETURN', 'EXCHANGE') NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `content` TEXT NOT NULL,
    `status` ENUM('RECEIVED', 'REQUESTED', 'DONE', 'REJECTED') NOT NULL DEFAULT 'RECEIVED',
    `adminMemo` TEXT NULL,
    `izbeauRef` VARCHAR(191) NULL,
    `answeredAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `mall_cs_requests_status_createdAt_idx`(`status`, `createdAt`),
    INDEX `mall_cs_requests_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `mall_categories` ADD CONSTRAINT `mall_categories_parentId_fkey` FOREIGN KEY (`parentId`) REFERENCES `mall_categories`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mall_products` ADD CONSTRAINT `mall_products_categoryId_fkey` FOREIGN KEY (`categoryId`) REFERENCES `mall_categories`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mall_members` ADD CONSTRAINT `mall_members_sellerCodeId_fkey` FOREIGN KEY (`sellerCodeId`) REFERENCES `mall_seller_codes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mall_cart_items` ADD CONSTRAINT `mall_cart_items_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `mall_products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mall_order_items` ADD CONSTRAINT `mall_order_items_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `mall_orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mall_order_items` ADD CONSTRAINT `mall_order_items_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `mall_products`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mall_rewards` ADD CONSTRAINT `mall_rewards_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `mall_orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mall_cs_requests` ADD CONSTRAINT `mall_cs_requests_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `mall_orders`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
