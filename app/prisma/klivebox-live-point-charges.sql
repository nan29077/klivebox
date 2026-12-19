-- CreateTable
CREATE TABLE `klivebox_live_point_charges` (
    `id` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NOT NULL,
    `requestedSellerId` VARCHAR(191) NULL,
    `requestedById` VARCHAR(191) NULL,
    `kind` VARCHAR(16) NOT NULL,
    `reason` VARCHAR(16) NULL,
    `points` INTEGER NOT NULL DEFAULT 0,
    `amount` INTEGER NOT NULL DEFAULT 0,
    `vat` INTEGER NOT NULL DEFAULT 0,
    `totalAmount` INTEGER NOT NULL DEFAULT 0,
    `status` VARCHAR(16) NOT NULL,
    `pgTid` VARCHAR(100) NULL,
    `failReason` VARCHAR(300) NULL,
    `balanceAtRequest` INTEGER NULL,
    `ledgerId` VARCHAR(191) NULL,
    `returnPath` VARCHAR(300) NULL,
    `handledById` VARCHAR(191) NULL,
    `handledAt` DATETIME(3) NULL,
    `memo` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `klivebox_live_point_charges_sellerId_createdAt_idx`(`sellerId`, `createdAt`),
    INDEX `klivebox_live_point_charges_kind_status_createdAt_idx`(`kind`, `status`, `createdAt`),
    INDEX `klivebox_live_point_charges_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

