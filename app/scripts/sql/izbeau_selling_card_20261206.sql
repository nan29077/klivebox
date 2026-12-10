-- 셀러다 셀링카드 + 라방 구매 전환율 보완 (2026-12-06 낮)
-- 셀러다 전용 DB 에서만 실행. 칸 추가 1개·새 표 2개 — 지우거나 바꾸는 SQL 없음.
-- 앞의 izbeau_admin_kpi_20261206.sql 을 먼저 실행한 뒤 실행. ALTER 는 최초 1회만("Duplicate column" 이면 멈추고 확인).
-- 새 코드를 실서버에 올리기 전에 먼저 실행해야 함(칸이 없으면 주문 조회가 실패).

-- 라방 구매 전환율 보완 ①: 방송 화면에서 담아 결제한 주문의 방송(특가가 없어도)
ALTER TABLE `orders` ADD COLUMN `liveStreamId` VARCHAR(191) NULL;

-- 셀링카드(최고관리자 작성, 셀러 전용 게시본)
CREATE TABLE IF NOT EXISTS `selling_cards` (
    `id` VARCHAR(191) NOT NULL,
    `productKind` VARCHAR(10) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `data` LONGTEXT NOT NULL,
    `sources` TEXT NULL,
    `publishedData` LONGTEXT NULL,
    `publishedAt` DATETIME(3) NULL,
    `publishedBy` VARCHAR(191) NULL,
    `updatedBy` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `selling_cards_publishedAt_idx`(`publishedAt`),
    UNIQUE INDEX `selling_cards_productKind_productId_key`(`productKind`, `productId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 셀링카드 AI 사용 기록(월 사용 한도·기록 보기)
CREATE TABLE IF NOT EXISTS `selling_card_ai_logs` (
    `id` VARCHAR(191) NOT NULL,
    `productKind` VARCHAR(10) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `model` VARCHAR(100) NOT NULL,
    `ok` BOOLEAN NOT NULL DEFAULT false,
    `error` TEXT NULL,
    `images` INTEGER NOT NULL DEFAULT 0,
    `files` INTEGER NOT NULL DEFAULT 0,
    `webSearch` BOOLEAN NOT NULL DEFAULT false,
    `inputTokens` INTEGER NULL,
    `outputTokens` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `selling_card_ai_logs_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
