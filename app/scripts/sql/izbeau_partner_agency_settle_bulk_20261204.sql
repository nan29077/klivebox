-- 셀러다: 파트너 소속 에이전시 · 회원별 정산 확정일 · 에이전시 출금 · 이즈뷰→파트너 벌크 출고 (2026-12-04)
-- 새 표 5개만 만든다. 기존 표·데이터는 전혀 바꾸지 않는다. (이미 있으면 "already exists" 오류로 멈추고 아무것도 바뀌지 않음)
-- ⚠️ 셀러다 전용 DB(서버·DB 분리 후)에만 실행한다. 셀러브릭스 운영 DB 에는 실행하지 않는다.
-- 먼저 izbeau_agency_20261124.sql · izbeau_agency_login_20261128.sql · izbeau_partner_split_20261128.sql 이 실행돼 있어야 한다.

CREATE TABLE `sellerda_partner_agencies` (
    `agencyId` VARCHAR(191) NOT NULL,
    `middleAdminId` VARCHAR(191) NOT NULL,
    `rate` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `createdBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `sellerda_partner_agencies_middleAdminId_idx`(`middleAdminId`),
    PRIMARY KEY (`agencyId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sellerda_partner_agency_orders` (
    `id` VARCHAR(191) NOT NULL,
    `channel` VARCHAR(10) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `agencyId` VARCHAR(191) NOT NULL,
    `middleAdminId` VARCHAR(191) NOT NULL,
    `rate` DECIMAL(5, 2) NOT NULL,
    `fixedFee` DECIMAL(12, 2) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `sellerda_partner_agency_orders_channel_orderId_key`(`channel`, `orderId`),
    INDEX `sellerda_partner_agency_orders_agencyId_idx`(`agencyId`),
    INDEX `sellerda_partner_agency_orders_middleAdminId_idx`(`middleAdminId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sellerda_settle_rules` (
    `targetType` VARCHAR(10) NOT NULL,
    `targetId` VARCHAR(191) NOT NULL,
    `mode` VARCHAR(10) NOT NULL,
    `value` INTEGER NOT NULL,
    `updatedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`targetType`, `targetId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sellerda_agency_payout_requests` (
    `id` VARCHAR(191) NOT NULL,
    `agencyId` VARCHAR(191) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `status` VARCHAR(12) NOT NULL DEFAULT 'REQUESTED',
    `bankName` VARCHAR(191) NULL,
    `accountNumber` VARCHAR(191) NULL,
    `accountHolder` VARCHAR(191) NULL,
    `memo` TEXT NULL,
    `rejectReason` TEXT NULL,
    `requestedBy` VARCHAR(191) NULL,
    `requestedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `processedAt` DATETIME(3) NULL,
    `processedBy` VARCHAR(191) NULL,

    INDEX `sellerda_agency_payout_requests_agencyId_status_idx`(`agencyId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sellerda_bulk_ships` (
    `orderItemId` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `middleAdminId` VARCHAR(191) NOT NULL,
    `stage` VARCHAR(16) NOT NULL DEFAULT 'WAIT_ORDER',
    `poNumber` VARCHAR(100) NULL,
    `b2bCourier` VARCHAR(50) NULL,
    `b2bTracking` VARCHAR(50) NULL,
    `updatedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `sellerda_bulk_ships_middleAdminId_stage_idx`(`middleAdminId`, `stage`),
    INDEX `sellerda_bulk_ships_orderId_idx`(`orderId`),
    PRIMARY KEY (`orderItemId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 파트너 출고·배송비 규칙 시작 시각(이 시각 이후 결제된 주문부터). 원하는 시각으로 바꿔도 된다.
-- 이 줄을 실행하지 않으면 2026-12-15 00:00(KST, 1차 오픈)부터 적용된다.
INSERT INTO `settings` (`key`, `value`, `updatedAt`)
VALUES ('sellerda.partnerShipStartAt', DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ'), CURRENT_TIMESTAMP(3))
ON DUPLICATE KEY UPDATE `key` = `key`;
