-- 방송별 공유 카드 슬로건. 기존 방송은 기본 슬로건을 쓴다.
ALTER TABLE `live_streams` ADD COLUMN `shareSlogan` VARCHAR(30) NULL;
