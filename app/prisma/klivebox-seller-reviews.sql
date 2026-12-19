-- CreateTable
CREATE TABLE `klivebox_seller_reviews` (
    `id` VARCHAR(191) NOT NULL,
    `requestKey` CHAR(64) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NULL,
    `kind` VARCHAR(16) NOT NULL,
    `partnerId` VARCHAR(191) NULL,
    `agencyId` VARCHAR(191) NULL,
    `reviewerId` VARCHAR(191) NOT NULL,
    `reviewerRole` VARCHAR(16) NOT NULL,
    `approved` BOOLEAN NOT NULL,
    `reason` VARCHAR(500) NULL,
    `submittedAt` DATETIME(3) NOT NULL,
    `reviewedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `heldSellerId` VARCHAR(191) NULL,
    `reappliedAt` DATETIME(3) NULL,

    UNIQUE INDEX `klivebox_seller_reviews_requestKey_key`(`requestKey`),
    UNIQUE INDEX `klivebox_seller_reviews_heldSellerId_key`(`heldSellerId`),
    INDEX `klivebox_seller_reviews_userId_reviewedAt_idx`(`userId`, `reviewedAt`),
    INDEX `klivebox_seller_reviews_partnerId_reviewedAt_idx`(`partnerId`, `reviewedAt`),
    INDEX `klivebox_seller_reviews_agencyId_reviewedAt_idx`(`agencyId`, `reviewedAt`),
    INDEX `klivebox_seller_reviews_approved_reviewedAt_idx`(`approved`, `reviewedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
