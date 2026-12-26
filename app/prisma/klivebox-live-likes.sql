-- 2026-12-26 라이브 좋아요(계정마다 방송당 한 번) 표 1개 + 라이브 대문 로그인 방문 표 1개. 새 표만 추가하고 기존 표는 바뀌지 않는다.
-- CreateTable
CREATE TABLE `klivebox_live_likes` (
    `liveStreamId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `klivebox_live_likes_userId_idx`(`userId`),
    PRIMARY KEY (`liveStreamId`, `userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `klivebox_live_room_visitors` (
    `sellerId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `firstSeenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lastSeenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `klivebox_live_room_visitors_userId_idx`(`userId`),
    PRIMARY KEY (`sellerId`, `userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `klivebox_live_likes` ADD CONSTRAINT `klivebox_live_likes_liveStreamId_fkey` FOREIGN KEY (`liveStreamId`) REFERENCES `live_streams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

