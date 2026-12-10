-- 숏폼 커머스 테이블 (2026-11-21) — 이즈뷰셀러다 새 DB 전용, 추가 전용(CREATE TABLE 만).
-- 기존 테이블은 건드리지 않는다. scripts/izbeau-db-setup.cjs 가 같은 내용을 자동 적용한다.

-- CreateTable
CREATE TABLE `short_forms` (
    `id` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NULL,
    `title` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `sourceType` ENUM('VOD', 'UPLOAD') NOT NULL,
    `sourceId` VARCHAR(191) NULL,
    `sourceUrl` TEXT NOT NULL,
    `sourceDuration` DOUBLE NULL,
    `editSpec` LONGTEXT NULL,
    `status` ENUM('DRAFT', 'PROCESSING', 'READY', 'FAILED') NOT NULL DEFAULT 'DRAFT',
    `renderJobId` VARCHAR(191) NULL,
    `renderError` TEXT NULL,
    `renderedAt` DATETIME(3) NULL,
    `videoUrl` TEXT NULL,
    `coverUrl` TEXT NULL,
    `durationSec` DOUBLE NULL,
    `isPublished` BOOLEAN NOT NULL DEFAULT false,
    `isPinned` BOOLEAN NOT NULL DEFAULT false,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `mallStatus` ENUM('NONE', 'PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'NONE',
    `mallRequestedAt` DATETIME(3) NULL,
    `mallReviewedAt` DATETIME(3) NULL,
    `mallRejectReason` VARCHAR(191) NULL,
    `mallSortOrder` INTEGER NOT NULL DEFAULT 0,
    `viewCount` INTEGER NOT NULL DEFAULT 0,
    `completeCount` INTEGER NOT NULL DEFAULT 0,
    `watchSeconds` INTEGER NOT NULL DEFAULT 0,
    `likeCount` INTEGER NOT NULL DEFAULT 0,
    `clickCount` INTEGER NOT NULL DEFAULT 0,
    `orderCount` INTEGER NOT NULL DEFAULT 0,
    `shareCode` VARCHAR(191) NOT NULL,
    `publishedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `short_forms_shareCode_key`(`shareCode`),
    INDEX `short_forms_sellerId_isPublished_sortOrder_idx`(`sellerId`, `isPublished`, `sortOrder`),
    INDEX `short_forms_mallStatus_mallSortOrder_idx`(`mallStatus`, `mallSortOrder`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `short_form_products` (
    `id` VARCHAR(191) NOT NULL,
    `shortFormId` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `discountRate` DECIMAL(5, 2) NULL,
    `costPrice` DECIMAL(12, 2) NULL,
    `showAtSec` DOUBLE NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `clickCount` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `short_form_products_shortFormId_idx`(`shortFormId`),
    UNIQUE INDEX `short_form_products_shortFormId_kind_productId_key`(`shortFormId`, `kind`, `productId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `short_form_media` (
    `id` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NULL,
    `title` VARCHAR(191) NOT NULL,
    `url` TEXT NOT NULL,
    `storageKey` TEXT NULL,
    `sizeBytes` INTEGER NULL,
    `durationSec` DOUBLE NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'UPLOADING',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `short_form_media_sellerId_createdAt_idx`(`sellerId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `short_form_music` (
    `id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `artist` VARCHAR(191) NULL,
    `mood` VARCHAR(191) NULL,
    `url` TEXT NOT NULL,
    `durationSec` DOUBLE NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `short_form_collections` (
    `id` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NULL,
    `title` VARCHAR(191) NOT NULL,
    `subtitle` VARCHAR(191) NULL,
    `shortFormIds` TEXT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `short_form_collections_sellerId_isActive_idx`(`sellerId`, `isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `short_form_stats_daily` (
    `id` VARCHAR(191) NOT NULL,
    `shortFormId` VARCHAR(191) NOT NULL,
    `date` VARCHAR(10) NOT NULL,
    `views` INTEGER NOT NULL DEFAULT 0,
    `completes` INTEGER NOT NULL DEFAULT 0,
    `watchSeconds` INTEGER NOT NULL DEFAULT 0,
    `likes` INTEGER NOT NULL DEFAULT 0,
    `clicks` INTEGER NOT NULL DEFAULT 0,
    `orders` INTEGER NOT NULL DEFAULT 0,

    UNIQUE INDEX `short_form_stats_daily_shortFormId_date_key`(`shortFormId`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `short_form_likes` (
    `id` VARCHAR(191) NOT NULL,
    `shortFormId` VARCHAR(191) NOT NULL,
    `viewerKey` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `short_form_likes_shortFormId_viewerKey_key`(`shortFormId`, `viewerKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `media_transcripts` (
    `id` VARCHAR(191) NOT NULL,
    `sourceType` VARCHAR(191) NOT NULL,
    `sourceId` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `language` VARCHAR(191) NOT NULL DEFAULT 'ko-KR',
    `jobName` VARCHAR(191) NULL,
    `segments` LONGTEXT NULL,
    `error` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `media_transcripts_sourceType_sourceId_key`(`sourceType`, `sourceId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `seller_shortform_settings` (
    `sellerId` VARCHAR(191) NOT NULL,
    `tabEnabled` BOOLEAN NOT NULL DEFAULT false,
    `ytSimulcastEnabled` BOOLEAN NOT NULL DEFAULT false,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`sellerId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `short_form_orders` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `orderItemId` VARCHAR(191) NULL,
    `shortFormId` VARCHAR(191) NOT NULL,
    `shortFormItemId` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NOT NULL,
    `discountRate` DECIMAL(5, 2) NOT NULL,
    `listPrice` DECIMAL(12, 2) NOT NULL,
    `salePrice` DECIMAL(12, 2) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `short_form_orders_shortFormId_idx`(`shortFormId`),
    INDEX `short_form_orders_orderId_idx`(`orderId`),
    INDEX `short_form_orders_sellerId_createdAt_idx`(`sellerId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `live_simulcasts` (
    `liveStreamId` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NOT NULL,
    `broadcastId` VARCHAR(191) NULL,
    `streamId` VARCHAR(191) NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'STARTING',
    `taskRef` TEXT NULL,
    `error` TEXT NULL,
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `endedAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `live_simulcasts_sellerId_idx`(`sellerId`),
    PRIMARY KEY (`liveStreamId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `youtube_quota_usage` (
    `id` VARCHAR(191) NOT NULL,
    `date` VARCHAR(10) NOT NULL,
    `units` INTEGER NOT NULL DEFAULT 0,
    `calls` INTEGER NOT NULL DEFAULT 0,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `youtube_quota_usage_date_key`(`date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `short_form_products` ADD CONSTRAINT `short_form_products_shortFormId_fkey` FOREIGN KEY (`shortFormId`) REFERENCES `short_forms`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

