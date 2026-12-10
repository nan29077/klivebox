-- 셀러다: 파트너 배분 비율 · 파트너 추가 수수료 (2026-11-28)
-- 새 표 3개만 만든다. 기존 표·데이터는 전혀 바꾸지 않는다. (이미 있으면 "already exists" 오류로 멈추고 아무것도 바뀌지 않음)
-- 셀러브릭스 코드는 이 표를 쓰지 않는다. 셀러다 DB 에만 실행한다.
-- 표가 없을 때도 셀러다는 기본값(파트너 몫 0%, 추가 수수료 3% 판매가 기준)으로 계산한다. 설정 저장은 표가 있어야 된다.

CREATE TABLE `sellerda_partner_split` (
    `middleAdminId` VARCHAR(191) NOT NULL,
    `partnerRate` DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
    `bonusRate` DECIMAL(5, 2) NULL,
    `bonusBase` VARCHAR(10) NULL,
    `updatedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    PRIMARY KEY (`middleAdminId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sellerda_partner_seller_split` (
    `sellerId` VARCHAR(191) NOT NULL,
    `middleAdminId` VARCHAR(191) NOT NULL,
    `partnerRate` DECIMAL(5, 2) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sellerda_partner_seller_split_middleAdminId_idx`(`middleAdminId`),
    PRIMARY KEY (`sellerId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sellerda_order_item_split` (
    `orderItemId` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `middleAdminId` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(10) NOT NULL,
    `partnerRate` DECIMAL(5, 2) NOT NULL,
    `bonusRate` DECIMAL(5, 2) NOT NULL,
    `bonusBase` VARCHAR(10) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sellerda_order_item_split_orderId_idx`(`orderId`),
    INDEX `sellerda_order_item_split_middleAdminId_idx`(`middleAdminId`),
    PRIMARY KEY (`orderItemId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
