-- 2026-11-09 방문 통계 (최고관리자 > 통계)
-- 새 테이블 3개만 만든다. 기존 테이블은 건드리지 않는다 (DROP/ALTER 없음).
-- db push 대신 이 파일만 적용한다: 운영 DB 에 공동구매 테이블 정리가 남아 있어 db push 가 DROP 을 실행하기 때문.
-- 적용: (app\app 폴더에서) npx prisma db execute --file prisma/manual/2026-11-09_site_analytics.sql --schema prisma/schema.prisma
-- ※ 순서는 상관없다. 이 파일을 실행하기 전에 코드가 먼저 배포돼도 사이트는 정상 동작하고, 통계만 쌓이지 않는다.

CREATE TABLE `analytics_sessions` (
    `id` VARCHAR(36) NOT NULL,
    `visitorId` VARCHAR(36) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `isNew` BOOLEAN NOT NULL DEFAULT false,
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lastSeenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `pageViews` INTEGER NOT NULL DEFAULT 1,
    `source` VARCHAR(40) NOT NULL,
    `referrerHost` VARCHAR(191) NULL,
    `referrerUrl` VARCHAR(500) NULL,
    `utmSource` VARCHAR(100) NULL,
    `utmMedium` VARCHAR(100) NULL,
    `utmCampaign` VARCHAR(100) NULL,
    `landingPath` VARCHAR(500) NOT NULL,
    `landingType` VARCHAR(20) NOT NULL,
    `shopSlug` VARCHAR(191) NULL,
    `device` VARCHAR(10) NOT NULL,
    `inApp` VARCHAR(20) NULL,

    INDEX `analytics_sessions_startedAt_idx`(`startedAt`),
    INDEX `analytics_sessions_visitorId_idx`(`visitorId`),
    INDEX `analytics_sessions_shopSlug_startedAt_idx`(`shopSlug`, `startedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `analytics_page_views` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `sessionId` VARCHAR(36) NOT NULL,
    `visitorId` VARCHAR(36) NOT NULL,
    `path` VARCHAR(500) NOT NULL,
    `pageType` VARCHAR(20) NOT NULL,
    `shopSlug` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `analytics_page_views_createdAt_idx`(`createdAt`),
    INDEX `analytics_page_views_sessionId_idx`(`sessionId`),
    INDEX `analytics_page_views_shopSlug_createdAt_idx`(`shopSlug`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `analytics_daily` (
    `day` DATE NOT NULL,
    `dim` VARCHAR(20) NOT NULL,
    `dimKey` VARCHAR(255) NOT NULL,
    `visitors` INTEGER NOT NULL DEFAULT 0,
    `sessions` INTEGER NOT NULL DEFAULT 0,
    `pageViews` INTEGER NOT NULL DEFAULT 0,
    `extra` INTEGER NOT NULL DEFAULT 0,
    `bounces` INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY (`day`, `dim`, `dimKey`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
