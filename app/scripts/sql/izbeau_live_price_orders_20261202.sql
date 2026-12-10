-- 2026-12-02 방송 특가 결제 반영: 새 표 1개만 추가합니다(기존 표·데이터는 바뀌지 않음).
-- 셀러다 새 DB 는 scripts/izbeau-db-setup.cjs 가 자동으로 만듭니다. 이 파일은 같은 내용의 참고·수동 실행용입니다.
-- 표가 없어도 주문·결제는 그대로 되고, 방송 특가 구매 기록만 남지 않습니다.

CREATE TABLE IF NOT EXISTS `live_price_orders` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `orderItemId` VARCHAR(191) NULL,
    `liveStreamId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `variantId` VARCHAR(191) NULL,
    `sellerId` VARCHAR(191) NOT NULL,
    `listPrice` DECIMAL(12, 2) NOT NULL,
    `salePrice` DECIMAL(12, 2) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `live_price_orders_orderId_idx`(`orderId`),
    INDEX `live_price_orders_liveStreamId_idx`(`liveStreamId`),
    INDEX `live_price_orders_sellerId_createdAt_idx`(`sellerId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
