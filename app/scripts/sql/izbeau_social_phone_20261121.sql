-- 간편로그인 확인 번호 표 추가 (2026-11-21)
-- 카카오·네이버가 로그인 때 알려 준 휴대폰 번호를 회원이 고칠 수 있는 users.phone 과 따로 기록한다.
-- 새 표 1개만 만든다. 기존 표·데이터는 전혀 바꾸지 않는다. (이미 있으면 "already exists" 오류로 멈추고 아무것도 바뀌지 않음)

-- CreateTable
CREATE TABLE `social_verified_phones` (
    `userId` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(191) NOT NULL,
    `provider` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `social_verified_phones_phone_idx`(`phone`),
    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
