-- 셀러다: 에이전시 여러 파트너 소속 · 파트너/에이전시 라이브 채널(동시 방송) · 진행 셀러 출연 수수료 (2026-12-08)
-- 새 표 6개만 만든다. 기존 표의 칸·데이터는 바꾸지 않는다(예전 파트너 소속 에이전시 연결은 새 표로 '복사'만 한다).
-- 여러 번 실행해도 안전하다(IF NOT EXISTS · INSERT IGNORE).
-- ⚠️ 셀러다 전용 DB(sellerda)에만 실행한다. 셀러브릭스 DB 에는 실행하지 않는다.
-- 먼저 izbeau_partner_agency_settle_bulk_20261204.sql 이 실행돼 있어야 한다(sellerda_partner_agencies 표).

-- CreateTable
CREATE TABLE IF NOT EXISTS `sellerda_agency_partners` (
    `id` VARCHAR(191) NOT NULL,
    `agencyId` VARCHAR(191) NOT NULL,
    `middleAdminId` VARCHAR(191) NOT NULL,
    `rate` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `status` VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    `code` VARCHAR(20) NULL,
    `origin` VARCHAR(12) NOT NULL DEFAULT 'AGENCY',
    `isHome` BOOLEAN NOT NULL DEFAULT false,
    `requestedBy` VARCHAR(191) NULL,
    `decidedAt` DATETIME(3) NULL,
    `decidedBy` VARCHAR(191) NULL,
    `rejectReason` VARCHAR(300) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `sellerda_agency_partners_code_key`(`code`),
    INDEX `sellerda_agency_partners_middleAdminId_status_idx`(`middleAdminId`, `status`),
    UNIQUE INDEX `sellerda_agency_partners_agencyId_middleAdminId_key`(`agencyId`, `middleAdminId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `sellerda_live_hosts` (
    `hostType` VARCHAR(10) NOT NULL,
    `hostId` VARCHAR(191) NOT NULL,
    `maxConcurrent` INTEGER NOT NULL DEFAULT 5,
    `personalLiveDefault` BOOLEAN NOT NULL DEFAULT true,
    `appearRateDefault` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `updatedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`hostType`, `hostId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `sellerda_live_host_sellers` (
    `hostType` VARCHAR(10) NOT NULL,
    `hostId` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NOT NULL,
    `personalLive` BOOLEAN NULL,
    `appearRate` DECIMAL(5, 2) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `sellerda_live_host_sellers_sellerId_idx`(`sellerId`),
    PRIMARY KEY (`hostType`, `hostId`, `sellerId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `sellerda_live_channel_slots` (
    `sellerId` VARCHAR(191) NOT NULL,
    `hostType` VARCHAR(10) NOT NULL,
    `hostId` VARCHAR(191) NOT NULL,
    `slotNo` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `sellerda_live_channel_slots_hostType_hostId_slotNo_key`(`hostType`, `hostId`, `slotNo`),
    PRIMARY KEY (`sellerId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `sellerda_live_appearances` (
    `liveStreamId` VARCHAR(191) NOT NULL,
    `appearSellerId` VARCHAR(191) NOT NULL,
    `hostType` VARCHAR(10) NOT NULL,
    `hostId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `sellerda_live_appearances_appearSellerId_idx`(`appearSellerId`),
    PRIMARY KEY (`liveStreamId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE IF NOT EXISTS `sellerda_appearance_orders` (
    `orderId` VARCHAR(191) NOT NULL,
    `liveStreamId` VARCHAR(191) NOT NULL,
    `channelSellerId` VARCHAR(191) NOT NULL,
    `appearSellerId` VARCHAR(191) NOT NULL,
    `hostType` VARCHAR(10) NOT NULL,
    `hostId` VARCHAR(191) NOT NULL,
    `rate` DECIMAL(5, 2) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sellerda_appearance_orders_appearSellerId_idx`(`appearSellerId`),
    INDEX `sellerda_appearance_orders_hostType_hostId_idx`(`hostType`, `hostId`),
    PRIMARY KEY (`orderId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 예전 '파트너 소속 에이전시'(파트너 1곳) 연결을 새 연결 표로 복사 — 승인 완료 · 파트너가 등록 · 기본 코드 = 그 파트너 소속
INSERT IGNORE INTO `sellerda_agency_partners` (`id`, `agencyId`, `middleAdminId`, `rate`, `status`, `code`, `origin`, `isHome`, `requestedBy`, `decidedAt`, `decidedBy`, `createdAt`, `updatedAt`)
SELECT CONCAT('pa_', `agencyId`), `agencyId`, `middleAdminId`, `rate`, 'APPROVED', NULL, 'PARTNER', true, `createdBy`, `createdAt`, `createdBy`, `createdAt`, CURRENT_TIMESTAMP(3)
FROM `sellerda_partner_agencies`;

-- 확인용: 아래 두 숫자가 같으면 복사 완료
SELECT (SELECT COUNT(*) FROM `sellerda_partner_agencies`) AS old_links, (SELECT COUNT(*) FROM `sellerda_agency_partners` WHERE `origin` = 'PARTNER') AS copied_links;
