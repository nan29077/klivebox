-- 폐쇄몰 추가 변경 (2026-11-21): 전화번호 1개당 몰 회원 1명 · 회원가 해제 · 1인 전용 초대
-- 이미 mall_* 테이블을 만든 DB에만 실행한다(처음 만드는 DB는 izbeau_mall_tables_20261120.sql 하나로 충분).
-- 기존 데이터는 지우거나 바꾸지 않고, 열 5개·표 1개·고유 인덱스 1개만 더한다. (기존 회원 phone 은 모두 비어 있어 고유 인덱스 충돌 없음)

-- AlterTable
ALTER TABLE `mall_members` ADD COLUMN `benefitRevokeReason` VARCHAR(191) NULL,
    ADD COLUMN `benefitRevokedAt` DATETIME(3) NULL,
    ADD COLUMN `benefitRevokedBy` VARCHAR(191) NULL,
    ADD COLUMN `phone` VARCHAR(191) NULL,
    ADD COLUMN `phoneSource` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `mall_personal_invites` (
    `id` VARCHAR(191) NOT NULL,
    `token` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NOT NULL,
    `codeId` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(191) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `usedAt` DATETIME(3) NULL,
    `usedByUserId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `mall_personal_invites_token_key`(`token`),
    INDEX `mall_personal_invites_sellerId_createdAt_idx`(`sellerId`, `createdAt`),
    INDEX `mall_personal_invites_phone_idx`(`phone`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `mall_members_phone_key` ON `mall_members`(`phone`);

