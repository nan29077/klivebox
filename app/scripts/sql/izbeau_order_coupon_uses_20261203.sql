-- 2026-12-03 전체 점검 수정: 새 표 1개만 추가합니다(기존 표·데이터는 바뀌지 않음).
-- 셀러다 새 DB 는 scripts/izbeau-db-setup.cjs 가 자동으로 만듭니다. 이 파일은 같은 내용의 참고·수동 실행용입니다.
-- 두 번 실행해도 안전합니다(IF NOT EXISTS).
-- 표가 없어도 주문·결제는 그대로 되고, 결제 전에 무효가 된 주문의 쿠폰을 되돌리는 것만 안 됩니다.

CREATE TABLE IF NOT EXISTS `order_coupon_uses` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `liveCouponId` VARCHAR(191) NULL,
    `userCouponId` VARCHAR(191) NULL,
    `userGameCouponId` VARCHAR(191) NULL,
    `createdUserCoupon` BOOLEAN NOT NULL DEFAULT false,
    `restoredAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `order_coupon_uses_orderId_key`(`orderId`),
    INDEX `order_coupon_uses_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
