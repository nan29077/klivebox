-- 2026-12-24 AI 비서(말로 상품 등록)·방송 전용 상품. 칸 추가만 하고 기존 상품은 바뀌지 않는다.
-- AlterTable
ALTER TABLE `products` ADD COLUMN `isLiveOnly` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `isVoiceRegistered` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `nameCardDesign` INTEGER NULL;
