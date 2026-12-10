-- 셀러샵 주문서 취소 처리 — 추가(additive) 변경만, 기존 데이터 삭제 없음
--
-- 카드 결제 주문서: 셀러 요청 → 관리자 승인(시드페이 취소 API) → COMPLETED / 반려 시 REJECTED
-- 계좌 입금 주문서: 결제 연동이 없어 셀러가 환불 후 직접 COMPLETED 로 기록
--
-- 실행 전 확인:
--   npx prisma migrate diff --from-schema-datasource prisma/schema.prisma \
--     --to-schema-datamodel prisma/schema.prisma --script | Select-String "DROP"
--   → 아무것도 안 나오면 안전.

ALTER TABLE `social_orders`
  ADD COLUMN `cancelStatus`       VARCHAR(20)   NULL,
  ADD COLUMN `cancelRequestedAt`  DATETIME(3)   NULL,
  ADD COLUMN `cancelRequestedBy`  VARCHAR(191)  NULL,
  ADD COLUMN `cancelReason`       TEXT          NULL,
  ADD COLUMN `cancelApprovedAt`   DATETIME(3)   NULL,
  ADD COLUMN `cancelProcessedBy`  VARCHAR(191)  NULL,
  ADD COLUMN `cancelRejectReason` TEXT          NULL,
  ADD COLUMN `cancelAmount`       DECIMAL(12,2) NULL,
  ADD COLUMN `cancelledAt`        DATETIME(3)   NULL;

CREATE INDEX `social_orders_orderType_cancelStatus_idx`
  ON `social_orders`(`orderType`, `cancelStatus`);
