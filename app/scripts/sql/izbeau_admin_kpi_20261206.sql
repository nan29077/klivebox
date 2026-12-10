-- 셀러다 최고관리자 핵심 지표 8개 (2026-12-06)
-- 셀러다 전용 DB 에서만 실행. 칸 추가(ALTER ADD COLUMN)·새 표 만들기·빈 승인 시각 채우기뿐 — 지우거나 바꾸는 SQL 없음.
-- ALTER 는 최초 1회만 실행(이미 실행했으면 "Duplicate column" 오류 → 멈추고 확인).
-- 새 코드를 실서버에 올리기 전에 먼저 실행해야 함(칸이 없으면 주문·상품 조회가 실패).

-- 02 신규 셀러 유입: 셀러 승인 시각
ALTER TABLE `seller_profiles` ADD COLUMN `approvedAt` DATETIME(3) NULL;

-- 08 이즈뷰 마진율: 이즈뷰 원가(1개당)와 주문 시점 원가 스냅샷
ALTER TABLE `products` ADD COLUMN `izbeauCostPrice` DECIMAL(12, 2) NULL;
ALTER TABLE `order_items` ADD COLUMN `izbeauCostSnap` DECIMAL(12, 2) NULL;
ALTER TABLE `mall_products` ADD COLUMN `izbeauCostPrice` DECIMAL(12, 2) NULL;
ALTER TABLE `mall_order_items` ADD COLUMN `izbeauCostSnap` DECIMAL(12, 2) NULL;

-- 05 라방 구매 전환율: 주문한 브라우저의 시청자 키 + 방송별 시청자 기록
ALTER TABLE `orders` ADD COLUMN `viewerKey` VARCHAR(64) NULL;
ALTER TABLE `social_orders` ADD COLUMN `viewerKey` VARCHAR(64) NULL;

CREATE TABLE IF NOT EXISTS `live_viewer_logs` (
    `id` VARCHAR(191) NOT NULL,
    `liveStreamId` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NOT NULL,
    `viewerKey` VARCHAR(64) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `firstSeenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lastSeenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `live_viewer_logs_sellerId_firstSeenAt_idx`(`sellerId`, `firstSeenAt`),
    INDEX `live_viewer_logs_firstSeenAt_idx`(`firstSeenAt`),
    UNIQUE INDEX `live_viewer_logs_liveStreamId_viewerKey_key`(`liveStreamId`, `viewerKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 이미 승인된 셀러의 승인 시각 = 가입일 (대표 결정 2026-12-06). 여러 번 실행해도 안전(비어 있는 것만 채움)
UPDATE `seller_profiles` SET `approvedAt` = `createdAt` WHERE `isApproved` = 1 AND `approvedAt` IS NULL;
