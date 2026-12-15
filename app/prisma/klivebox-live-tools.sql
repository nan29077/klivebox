-- CreateTable
CREATE TABLE `live_reminders` (
    `liveStreamId` VARCHAR(191) NOT NULL,
    `buyerId` VARCHAR(191) NOT NULL,
    `enabled` BOOLEAN NOT NULL,

    INDEX `live_reminders_buyerId_idx`(`buyerId`),
    PRIMARY KEY (`liveStreamId`, `buyerId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quick_live_registrations` (
    `sellerId` VARCHAR(191) NOT NULL,
    `requestId` VARCHAR(64) NOT NULL,
    `payloadHash` CHAR(64) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,

    UNIQUE INDEX `quick_live_registrations_productId_key`(`productId`),
    PRIMARY KEY (`sellerId`, `requestId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `live_reminders` ADD CONSTRAINT `live_reminders_liveStreamId_fkey` FOREIGN KEY (`liveStreamId`) REFERENCES `live_streams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `live_reminders` ADD CONSTRAINT `live_reminders_buyerId_fkey` FOREIGN KEY (`buyerId`) REFERENCES `buyer_profiles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quick_live_registrations` ADD CONSTRAINT `quick_live_registrations_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
