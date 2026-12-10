-- 송장관리 (2026-12-02) — 새 표 4개만 추가. 기존 표·칸은 바꾸지 않는다.
-- 보통은 schema.prisma 를 반영하는 표준 절차(migrate diff 로 DROP 없는지 확인 → db push)로 만들어진다.
-- 이 파일은 같은 내용을 SQL 로 확인·직접 실행할 때 쓰는 참고용이다(IF NOT EXISTS 라 두 번 실행해도 안전).

CREATE TABLE IF NOT EXISTS `shipping_courier_contracts` (
  `id` VARCHAR(191) NOT NULL,
  `ownerUserId` VARCHAR(191) NOT NULL,
  `courierCode` VARCHAR(30) NOT NULL,
  `courierName` VARCHAR(50) NULL,
  `nickname` VARCHAR(100) NULL,
  `customerCode` VARCHAR(100) NULL,
  `senderName` VARCHAR(100) NULL,
  `senderPhone` VARCHAR(50) NULL,
  `senderZip` VARCHAR(10) NULL,
  `senderAddress` VARCHAR(255) NULL,
  `freightType` VARCHAR(20) NULL,
  `boxQty` INTEGER NOT NULL DEFAULT 1,
  `templateKey` VARCHAR(100) NULL,
  `isDefault` BOOLEAN NOT NULL DEFAULT false,
  `memo` VARCHAR(255) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `shipping_courier_contracts_ownerUserId_idx`(`ownerUserId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `shipping_export_templates` (
  `id` VARCHAR(191) NOT NULL,
  `ownerUserId` VARCHAR(191) NOT NULL,
  `kind` VARCHAR(20) NOT NULL,
  `courierCode` VARCHAR(30) NULL,
  `name` VARCHAR(100) NOT NULL,
  `columns` TEXT NOT NULL,
  `sourceFileName` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `shipping_export_templates_ownerUserId_idx`(`ownerUserId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `shipping_export_marks` (
  `id` VARCHAR(191) NOT NULL,
  `ownerUserId` VARCHAR(191) NOT NULL,
  `sourceRef` VARCHAR(80) NOT NULL,
  `templateName` VARCHAR(100) NULL,
  `exportedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `shipping_export_marks_ownerUserId_sourceRef_key`(`ownerUserId`, `sourceRef`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `shipping_package_trackings` (
  `id` VARCHAR(191) NOT NULL,
  `purchaseOrderId` VARCHAR(191) NOT NULL,
  `courier` VARCHAR(50) NOT NULL,
  `trackingNo` VARCHAR(50) NOT NULL,
  `updatedBy` VARCHAR(191) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `shipping_package_trackings_purchaseOrderId_key`(`purchaseOrderId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
