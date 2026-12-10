-- 주문서 알림톡 발송 이력
--
-- 같은 주문서에 알림톡을 반복 발송하면 구매자가 스팸으로 느끼고
-- 카카오 채널이 차단될 수 있다. 마지막 발송 시각과 횟수를 남겨
-- 목록에서 "보냄"을 표시하고 재발송 시 확인을 받는다.
--
-- 값을 추가만 하므로 기존 데이터에 영향이 없다(전부 NULL / 0 으로 시작).

ALTER TABLE `social_orders`
  ADD COLUMN `alimtalkSentAt` DATETIME(3) NULL AFTER `paidAt`,
  ADD COLUMN `alimtalkSentCount` INT NOT NULL DEFAULT 0 AFTER `alimtalkSentAt`;
