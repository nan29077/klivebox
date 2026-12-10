-- 2026-11-06 가입 상담 (헤더 [상담 신청] + 최고관리자 문의 관리 > 가입 상담)
-- 기존 도입문의 테이블(inquiries)에 칸 추가 + 상담 메모·상태 이력 테이블 신설.
-- db push 대신 이 파일만 적용한다: 운영 DB 에 공동구매 테이블 정리가 남아 있어 db push 가 DROP 을 실행하기 때문.
-- 적용: (app\app 폴더에서) npx prisma db execute --file prisma/manual/2026-11-06_signup_consult.sql --schema prisma/schema.prisma
-- ※ 기존 도입문의 건은 status 가 'NEW'(신규)로 들어간다.

ALTER TABLE `inquiries` ADD COLUMN `channelUrl` VARCHAR(500) NULL,
    ADD COLUMN `interest` VARCHAR(20) NULL,
    ADD COLUMN `privacyAgreedAt` DATETIME(3) NULL,
    ADD COLUMN `status` VARCHAR(20) NOT NULL DEFAULT 'NEW',
    ADD COLUMN `statusChangedAt` DATETIME(3) NULL;

CREATE TABLE `inquiry_notes` (
    `id` VARCHAR(191) NOT NULL,
    `inquiryId` VARCHAR(191) NOT NULL,
    `authorId` VARCHAR(191) NULL,
    `authorName` VARCHAR(191) NULL,
    `content` TEXT NULL,
    `statusFrom` VARCHAR(20) NULL,
    `statusTo` VARCHAR(20) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `inquiry_notes_inquiryId_createdAt_idx`(`inquiryId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE INDEX `inquiries_status_createdAt_idx` ON `inquiries`(`status`, `createdAt`);
CREATE INDEX `inquiries_contact_idx` ON `inquiries`(`contact`);

ALTER TABLE `inquiry_notes` ADD CONSTRAINT `inquiry_notes_inquiryId_fkey` FOREIGN KEY (`inquiryId`) REFERENCES `inquiries`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- [선택] 예전 도입문의를 "신규"에서 빼고 싶을 때만 맨 앞 "-- " 를 지우고 함께 실행 (사이드바 신규 배지가 예전 건수로 커지는 것 방지)
-- UPDATE `inquiries` SET `status` = 'CLOSED', `statusChangedAt` = NOW(3) WHERE `createdAt` < '2026-11-06';
