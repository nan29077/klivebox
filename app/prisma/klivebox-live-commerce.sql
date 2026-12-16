-- 2026-12-16 라이브 커머스 인수인계(A6·B5) DB 변경: 방송 일시정지 칸 + 알림톡 나눠 보내기 대기열 표
-- 기존 데이터는 건드리지 않는다(칸·표 추가만). 운영 반영 전 반드시 백업 후 prisma migrate diff 로 이 내용과 같은지 확인한다.
-- AlterTable
ALTER TABLE `live_streams` ADD COLUMN `isPaused` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `klivebox_live_notice_targets` (
    `id` VARCHAR(191) NOT NULL,
    `liveStreamId` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(20) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `priority` INTEGER NOT NULL DEFAULT 3,
    `status` VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    `batchId` VARCHAR(40) NULL,
    `sentAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `klivebox_live_notice_targets_liveStreamId_status_priority_idx`(`liveStreamId`, `status`, `priority`),
    INDEX `klivebox_live_notice_targets_batchId_idx`(`batchId`),
    UNIQUE INDEX `klivebox_live_notice_targets_liveStreamId_phone_key`(`liveStreamId`, `phone`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `klivebox_live_notice_targets` ADD CONSTRAINT `klivebox_live_notice_targets_liveStreamId_fkey` FOREIGN KEY (`liveStreamId`) REFERENCES `live_streams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

