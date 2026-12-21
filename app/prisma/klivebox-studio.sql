-- CreateTable
CREATE TABLE `klive_devices` (
    `hostUserId` VARCHAR(191) NULL,
    `id` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `accessHash` CHAR(64) NOT NULL,
    `refreshHash` CHAR(64) NOT NULL,
    `accessUntil` DATETIME(3) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `klive_devices_accessHash_key`(`accessHash`),
    UNIQUE INDEX `klive_devices_refreshHash_key`(`refreshHash`),
    INDEX `klive_devices_sellerId_expiresAt_idx`(`sellerId`, `expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `klive_pairs` (
    `id` VARCHAR(191) NOT NULL,
    `sellerId` VARCHAR(191) NOT NULL,
    `liveId` VARCHAR(191) NULL,
    `codeHash` CHAR(64) NOT NULL,
    `claimHash` CHAR(64) NULL,
    `name` VARCHAR(191) NULL,
    `approved` BOOLEAN NOT NULL DEFAULT false,
    `expiresAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `klive_pairs_codeHash_key`(`codeHash`),
    UNIQUE INDEX `klive_pairs_claimHash_key`(`claimHash`),
    INDEX `klive_pairs_sellerId_expiresAt_idx`(`sellerId`, `expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `klive_projects` (
    `sellerId` VARCHAR(191) NOT NULL,
    `scope` VARCHAR(191) NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `body` LONGTEXT NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`sellerId`, `scope`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `klive_leases` (
    `sellerId` VARCHAR(191) NOT NULL,
    `deviceId` VARCHAR(191) NOT NULL,
    `liveId` VARCHAR(191) NOT NULL,
    `nonce` VARCHAR(191) NOT NULL,
    `streamId` VARCHAR(191) NULL,
    `applied` INTEGER NOT NULL DEFAULT -1,
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiresAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `klive_leases_liveId_key`(`liveId`),
    PRIMARY KEY (`sellerId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
