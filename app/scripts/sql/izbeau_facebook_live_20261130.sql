-- 2026-11-30 Facebook 라이브 연동: 새 표 2개만 추가합니다(기존 표·데이터는 바뀌지 않음).
-- izbeau-db-setup.cjs 가 자동으로 넣으므로 셀러다는 보통 따로 실행할 필요 없음.
-- 표가 없어도 앱은 멈추지 않고 Facebook 연동만 '준비 중'으로 보입니다.

CREATE TABLE IF NOT EXISTS `facebook_connections` (
    `sellerId` VARCHAR(191) NOT NULL,
    `mode` VARCHAR(10) NOT NULL DEFAULT 'SERVICE',
    `ownAppId` VARCHAR(64) NULL,
    `ownAppSecret` TEXT NULL,
    `userToken` TEXT NULL,
    `userTokenExp` DATETIME(3) NULL,
    `pageId` VARCHAR(64) NULL,
    `pageName` VARCHAR(191) NULL,
    `pageToken` TEXT NULL,
    `maskName` BOOLEAN NOT NULL DEFAULT false,
    `botSend` BOOLEAN NOT NULL DEFAULT false,
    `connectedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`sellerId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;


CREATE TABLE IF NOT EXISTS `facebook_live_sync` (
    `liveStreamId` VARCHAR(191) NOT NULL,
    `videoId` VARCHAR(64) NULL,
    `lastCommentAt` DATETIME(3) NULL,
    `syncedAt` DATETIME(3) NULL,
    `backoffUntil` DATETIME(3) NULL,
    `forward` BOOLEAN NOT NULL DEFAULT true,
    `lastError` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`liveStreamId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
