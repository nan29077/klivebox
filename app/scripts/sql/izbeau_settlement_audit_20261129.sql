-- 이즈뷰 전용. 주문 쓰기를 일시 중지한 상태에서 스키마 반영 후 이력 대조를 마치고 새 앱을 전환한다.
-- 아래 UPDATE는 이즈뷰 전용 데이터셋을 전제로 한다. 여러 서비스 주문이 섞인 DB에서는 그대로 실행할 수 없다.
-- 공유 DB라면 운영 담당자가 주문·지급 자료의 서비스 범위를 검증하고 해당 범위로 제한한 뒤 진행한다.
ALTER TABLE orders
  ADD COLUMN agencyIdSnap VARCHAR(191) NULL,
  ADD COLUMN agencyRateSnap DECIMAL(5,2) NULL,
  ADD COLUMN agencyBaseSnap VARCHAR(10) NULL,
  ADD INDEX orders_agencyIdSnap_paidAt_idx (agencyIdSnap, paidAt);
ALTER TABLE mall_orders
  ADD COLUMN agencyIdSnap VARCHAR(191) NULL,
  ADD COLUMN agencyRateSnap DECIMAL(5,2) NULL,
  ADD INDEX mall_orders_agencyIdSnap_paidAt_idx (agencyIdSnap, paidAt);
ALTER TABLE mall_agency_payouts ADD COLUMN recoveredFee DECIMAL(14,2) NULL;

-- 기존 주문: 주문 뒤 소속·요율이 변경된 건은 현재 값으로 덮어쓰지 않는다.
-- 당시 지급 내역·원장이 필요한 건은 아래 조회에 남긴다. NULL=미확인, 0=미소속 또는 적립 없음.
START TRANSACTION;
UPDATE orders o
LEFT JOIN seller_profiles sp ON sp.id = o.sellerId
LEFT JOIN mall_seller_tags tag ON tag.userId = sp.userId
LEFT JOIN test_accounts test ON test.userId = sp.userId
SET o.agencyRateSnap = 0
WHERE o.agencyRateSnap IS NULL AND (tag.userId IS NULL OR tag.createdAt > o.createdAt OR test.createdAt <= o.createdAt
  OR (tag.agencyId IS NULL AND tag.updatedAt <= o.createdAt));

UPDATE orders o
JOIN seller_profiles sp ON sp.id = o.sellerId
JOIN mall_seller_tags tag ON tag.userId = sp.userId AND tag.updatedAt <= o.createdAt
JOIN mall_agencies a ON a.id = tag.agencyId
LEFT JOIN settings r ON r.`key` = 'fee.agency.sellerdaRate'
LEFT JOIN settings b ON b.`key` = 'fee.agency.sellerdaBase'
LEFT JOIN mall_agency_payouts p ON p.agencyId = a.id AND p.channel = 'SELLERDA'
  AND p.month = DATE_FORMAT(DATE_ADD(o.paidAt, INTERVAL 9 HOUR), '%Y-%m')
SET o.agencyIdSnap = a.id, o.agencyRateSnap = COALESCE(p.rate, a.sellerdaRate, CAST(r.value AS DECIMAL(5,2)), 2),
    o.agencyBaseSnap = IF(b.value = 'SUPPLY', 'SUPPLY', 'SALE')
WHERE o.agencyRateSnap IS NULL AND (p.id IS NOT NULL OR
  (a.updatedAt <= o.createdAt AND (a.sellerdaRate IS NOT NULL OR r.updatedAt IS NULL OR r.updatedAt <= o.createdAt)))
  AND (b.updatedAt IS NULL OR b.updatedAt <= o.createdAt);

UPDATE mall_orders o
LEFT JOIN seller_profiles sp ON sp.id = o.captainSellerId
LEFT JOIN mall_seller_tags tag ON tag.userId = sp.userId
LEFT JOIN test_accounts test ON test.userId = sp.userId
LEFT JOIN mall_order_attributions attr ON attr.orderId = o.id
SET o.agencyRateSnap = 0
WHERE o.agencyRateSnap IS NULL AND (tag.userId IS NULL OR tag.createdAt > o.createdAt OR test.createdAt <= o.createdAt
  OR (tag.agencyId IS NULL AND tag.updatedAt <= o.createdAt) OR o.entryType IS NULL OR o.entryType <> 'SELLER' OR attr.isTest = 1);

UPDATE mall_orders o
JOIN seller_profiles sp ON sp.id = o.captainSellerId
JOIN mall_seller_tags tag ON tag.userId = sp.userId AND tag.updatedAt <= o.createdAt
JOIN mall_agencies a ON a.id = tag.agencyId
LEFT JOIN settings r ON r.`key` = 'fee.agency.mallRate'
LEFT JOIN mall_agency_payouts p ON p.agencyId = a.id AND p.channel = 'MALL'
  AND p.month = DATE_FORMAT(DATE_ADD(o.paidAt, INTERVAL 9 HOUR), '%Y-%m')
SET o.agencyIdSnap = a.id, o.agencyRateSnap = COALESCE(p.rate, a.mallRate, CAST(r.value AS DECIMAL(5,2)), 2)
WHERE o.agencyRateSnap IS NULL AND (p.id IS NOT NULL OR
  (a.updatedAt <= o.createdAt AND (a.mallRate IS NOT NULL OR r.updatedAt IS NULL OR r.updatedAt <= o.createdAt)));

COMMIT;

-- 이 결과는 당시 소속·수수료·기준을 확인한 후에만 보완한다. 기존 지급 기록은 보존한다.
SELECT 'SELLERDA' AS channel, id AS orderId, sellerId, createdAt FROM orders WHERE agencyRateSnap IS NULL
UNION ALL
SELECT 'MALL', id, captainSellerId, createdAt FROM mall_orders WHERE agencyRateSnap IS NULL;
