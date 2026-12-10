-- 2026-09-05  간편상품 배송비 · 구매수량 · 주문서 금액 내역 · PG 구분
--
-- 왜 필요한가
--   1) 간편상품에 배송비 항목이 아예 없어 셀러가 배송비를 받지 못하고 있었다.
--   2) 구매 수량에 상한이 없어 한 사람이 재고 전부를 담을 수 있었다.
--   3) 주문서에 amount(총액) 하나뿐이라 배송비가 얼마였는지 되짚을 수 없었다.
--   4) 결제 PG 가 여러 곳이 되면 취소를 어디로 보낼지 판단할 근거가 필요하다.
--
-- 안전성
--   전부 '컬럼 추가' 다. 기존 행의 값은 하나도 바뀌지 않고, 지우는 것도 없다.
--   새 컬럼은 모두 NULL 이거나 기존 동작과 같은 기본값을 갖는다.
--   같은 파일을 두 번 실행하면 "Duplicate column name" 오류가 나며 아무것도 바뀌지 않는다
--   (그 경우 이미 반영된 것이므로 그냥 넘어가면 된다).
--
-- 적용 후 반드시 `npx prisma generate` 를 돌려야 한다.

-- ─────────────────────────────────────────────────────────────
-- 1. 간편상품 — 배송비와 1인 최대 구매수량
-- ─────────────────────────────────────────────────────────────

-- 배송비. 0 이면 배송비 없음(기존 상품은 전부 0 이라 지금과 동작이 같다).
ALTER TABLE `seller_quick_products`
  ADD COLUMN `shippingFee` DECIMAL(12,2) NOT NULL DEFAULT 0;

-- 단독 배송 여부. true 면 다른 상품과 배송비가 합쳐지지 않고
-- 조건부 무료 대상에서도 빠진다(냉장·대형·산지직송용).
ALTER TABLE `seller_quick_products`
  ADD COLUMN `shipSeparately` TINYINT(1) NOT NULL DEFAULT 0;

-- 1인 최대 구매수량. 방송 판매는 1개가 기본이다.
-- ★ 기존 상품도 1 이 되므로, 여러 개를 팔던 상품이 있으면 셀러가 값을 올려 줘야 한다.
--   (현재 등록된 간편상품은 2건뿐이라 영향 범위가 작다)
ALTER TABLE `seller_quick_products`
  ADD COLUMN `maxQty` INT NOT NULL DEFAULT 1;

-- ─────────────────────────────────────────────────────────────
-- 2. 셀러 설정 — 조건부 무료배송 기준액
-- ─────────────────────────────────────────────────────────────

-- NULL 이면 조건부 무료 없음(기존 셀러 전부 해당 — 지금과 동작이 같다).
ALTER TABLE `seller_profiles`
  ADD COLUMN `freeShippingThreshold` INT NULL;

-- ─────────────────────────────────────────────────────────────
-- 3. 주문서 — 금액 내역 · PG 구분 · 유입 경로
-- ─────────────────────────────────────────────────────────────

-- amount(총액) 안에서 상품금액과 배송비가 각각 얼마였는지.
-- 옛 주문서는 NULL 이고, 그 경우 amount 전체를 상품금액으로 본다.
ALTER TABLE `social_orders`
  ADD COLUMN `productAmount` DECIMAL(12,2) NULL;
ALTER TABLE `social_orders`
  ADD COLUMN `shippingFee` DECIMAL(12,2) NULL;

-- 어느 PG 로 결제됐는지. NULL 이면 기존 건이므로 시드페이로 본다.
-- SEEDPAY | HECTO | COMPAY
ALTER TABLE `social_orders`
  ADD COLUMN `pgProvider` VARCHAR(20) NULL;

-- 유입 경로. SHOP(셀러샵) | MO(문자 회신 링크). NULL 이면 SHOP 으로 본다.
ALTER TABLE `social_orders`
  ADD COLUMN `orderChannel` VARCHAR(20) NULL;

-- 주문 당시 진행 중이던 방송. 조건부 무료배송의 '같은 방송' 판정에 쓴다.
ALTER TABLE `social_orders`
  ADD COLUMN `liveStreamId` VARCHAR(191) NULL;
