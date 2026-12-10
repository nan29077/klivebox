-- MO 평생번호 (유입 전용) — 추가(additive) 변경만, 기존 데이터 삭제 없음
--
-- 실행 전 반드시 확인:
--   npx prisma migrate diff --from-schema-datasource prisma/schema.prisma \
--     --to-schema-datamodel prisma/schema.prisma --script | Select-String "DROP"
--   → 아무것도 안 나오면 안전. DROP 이 보이면 중단.

ALTER TABLE `seller_profiles`
  ADD COLUMN `moNumber`      VARCHAR(30) NULL,
  ADD COLUMN `moEnabled`     BOOLEAN     NOT NULL DEFAULT true,
  ADD COLUMN `moMtTemplate`  TEXT        NULL,
  ADD COLUMN `moBannedWords` TEXT        NULL;

CREATE UNIQUE INDEX `seller_profiles_moNumber_key` ON `seller_profiles`(`moNumber`);

CREATE TABLE `mo_messages` (
  `id`                VARCHAR(191) NOT NULL,
  `sellerId`          VARCHAR(191) NOT NULL,
  `toNumber`          VARCHAR(30)  NOT NULL,
  `fromPhone`         VARCHAR(30)  NOT NULL,
  `body`              TEXT         NOT NULL,
  `providerMessageId` VARCHAR(191) NULL,
  `blocked`           BOOLEAN      NOT NULL DEFAULT false,
  `blockReason`       VARCHAR(100) NULL,
  `ytPosted`          BOOLEAN      NOT NULL DEFAULT false,
  `ytSkipReason`      VARCHAR(100) NULL,
  `mtSent`            BOOLEAN      NOT NULL DEFAULT false,
  `mtSkipReason`      VARCHAR(100) NULL,
  `mtSentAt`          DATETIME(3)  NULL,
  `receivedAt`        DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  UNIQUE INDEX `mo_messages_sellerId_providerMessageId_key`(`sellerId`, `providerMessageId`),
  INDEX `mo_messages_sellerId_receivedAt_idx`(`sellerId`, `receivedAt`),
  INDEX `mo_messages_sellerId_fromPhone_mtSentAt_idx`(`sellerId`, `fromPhone`, `mtSentAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `mo_messages`
  ADD CONSTRAINT `mo_messages_sellerId_fkey`
  FOREIGN KEY (`sellerId`) REFERENCES `seller_profiles`(`id`)
  ON DELETE CASCADE ON UPDATE CASCADE;

-- 자체 채팅/오버레이에서 "문자" 배지를 달기 위한 구분 컬럼
ALTER TABLE `live_chat_messages`
  ADD COLUMN `isSms` BOOLEAN NOT NULL DEFAULT false;
