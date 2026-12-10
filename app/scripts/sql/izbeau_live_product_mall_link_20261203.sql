-- 2026-12-03 라이브·상품관리·송장·폐쇄몰올리기 수정(A~F)용 DB 변경
-- ※ 컬럼 추가만 있어요(지우는 것 없음). 배포 전에 실행하세요. 여러 번 실행하면 "이미 있음" 오류가 나는데 그건 정상이에요.
-- ※ __db_push.bat(--accept-data-loss)는 쓰지 마세요.

-- ① 새 칸 3개
ALTER TABLE `live_stream_products` ADD COLUMN `isVisible` BOOLEAN NOT NULL DEFAULT true;      -- 방송별 상품 노출 스위치
ALTER TABLE `products` ADD COLUMN `requireSellerApproval` BOOLEAN NOT NULL DEFAULT false;      -- 셀러 판매 승인 받기
ALTER TABLE `mall_products` ADD COLUMN `linkedProductId` VARCHAR(191) NULL;                   -- 폐쇄몰에도 올리기 연결
CREATE UNIQUE INDEX `mall_products_linkedProductId_key` ON `mall_products`(`linkedProductId`);

-- ② 확인: 아래 결과에 3칸이 모두 보이면 OK
SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS
 WHERE TABLE_SCHEMA = DATABASE()
   AND ((TABLE_NAME='live_stream_products' AND COLUMN_NAME='isVisible')
     OR (TABLE_NAME='products' AND COLUMN_NAME='requireSellerApproval')
     OR (TABLE_NAME='mall_products' AND COLUMN_NAME='linkedProductId'));

-- ③ 승인 대기 중인 상품 담기 신청 → 바로 판매로 자동 승인 (반려된 건은 그대로)
--   먼저 몇 건인지 확인
SELECT COUNT(*) AS auto_approve_count FROM seller_shop_products ssp JOIN products p ON p.id = ssp.productId
 WHERE ssp.isApproved = 0 AND ssp.rejectionReason IS NULL AND (p.sellerId IS NULL OR p.sellerId <> ssp.sellerId);
UPDATE seller_shop_products ssp JOIN products p ON p.id = ssp.productId
   SET ssp.isApproved = 1, ssp.isActive = 1
 WHERE ssp.isApproved = 0 AND ssp.rejectionReason IS NULL AND (p.sellerId IS NULL OR p.sellerId <> ssp.sellerId);

-- ④ 송장관리로 저장된 택배사 이름을 코드로 맞추기(일반 주문 orders)
--   먼저 어떤 값이 있는지 확인
SELECT deliveryCourier, COUNT(*) FROM orders WHERE deliveryCourier IS NOT NULL GROUP BY deliveryCourier;
UPDATE orders SET deliveryCourier = 'CJ'        WHERE deliveryCourier = 'CJ대한통운';
UPDATE orders SET deliveryCourier = 'EPOST'     WHERE deliveryCourier = '우체국택배';
UPDATE orders SET deliveryCourier = 'LOTTE'     WHERE deliveryCourier = '롯데택배';
UPDATE orders SET deliveryCourier = 'HANJIN'    WHERE deliveryCourier = '한진택배';
UPDATE orders SET deliveryCourier = 'LOGEN'     WHERE deliveryCourier = '로젠택배';
UPDATE orders SET deliveryCourier = 'KYUNGDONG' WHERE deliveryCourier = '경동택배';
UPDATE orders SET deliveryCourier = 'CU'        WHERE deliveryCourier = 'CU편의점택배';
UPDATE orders SET deliveryCourier = 'GS25'      WHERE deliveryCourier = 'GS25편의점택배';
UPDATE orders SET deliveryCourier = 'DAESIN'    WHERE deliveryCourier = '대신택배';
UPDATE orders SET deliveryCourier = 'ILYANG'    WHERE deliveryCourier = '일양로지스';
