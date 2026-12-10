-- ============================================================================
-- 셀러브릭스 → 이즈뷰셀러다(SELLER:DA) DB 문구 교체 (실서버 적용하는 날 1회 실행)
-- 작성: 2026-11-19 · 브랜치: 이즈뷰-컨셉으로-변경
--
-- ⚠ 운영 DB 전용 절차. 이즈뷰 브랜치를 main 에 합친 뒤, 배포 직전에 실행한다.
-- ⚠ 실행 방법: npx prisma db execute --file scripts/sql/izbeau_rename_sellerda.sql --schema prisma/schema.prisma
--    (prisma db push 는 쓰지 않는다)
-- ⚠ 1단계(백업) → 2단계(교체) 순서. 되돌릴 때는 맨 아래 [되돌리기] 를 실행한다.
--
-- 바꾸는 범위: 최고관리자가 관리하는 문구만.
--   settings(사이트 설정·약관·정책·푸터·고객센터), footer_contents(약관 페이지),
--   notices(공지), popups·banners(제목)
-- 바꾸지 않는 것: 셀러·브랜드가 직접 쓴 글(상품 설명, 라이브 공지, 챗봇 문구), 주문·정산 기록,
--   이메일 주소·도메인(sellerbricks.co.kr 등 — 도메인 변경 때 따로 처리)
-- 공지일·시행일 등 날짜 문구는 건드리지 않는다(이름만 교체).
-- ============================================================================

-- ─── 0단계: 미리보기 (몇 건이 바뀌는지 확인용, 실행해도 아무것도 바뀌지 않음) ───
-- SELECT 'settings' t, COUNT(*) n FROM settings WHERE value LIKE '%셀러브릭스%' OR value LIKE '%Sellerbricks%'
-- UNION ALL SELECT 'footer_contents', COUNT(*) FROM footer_contents WHERE title LIKE '%셀러브릭스%' OR content LIKE '%셀러브릭스%'
-- UNION ALL SELECT 'notices', COUNT(*) FROM notices WHERE title LIKE '%셀러브릭스%' OR content LIKE '%셀러브릭스%'
-- UNION ALL SELECT 'popups', COUNT(*) FROM popups WHERE title LIKE '%셀러브릭스%'
-- UNION ALL SELECT 'banners', COUNT(*) FROM banners WHERE title LIKE '%셀러브릭스%' OR subtitle LIKE '%셀러브릭스%' OR subtitle LIKE '%SELLERBRICKS%';

-- ─── 1단계: 백업 (바뀔 행만 복사해 둔다) ───
CREATE TABLE IF NOT EXISTS bak_20261119_settings AS
  SELECT * FROM settings WHERE value LIKE '%셀러브릭스%' OR value LIKE '%Sellerbricks%' OR value LIKE '%SellerBricks%';
CREATE TABLE IF NOT EXISTS bak_20261119_footer_contents AS
  SELECT * FROM footer_contents WHERE title LIKE '%셀러브릭스%' OR content LIKE '%셀러브릭스%';
CREATE TABLE IF NOT EXISTS bak_20261119_notices AS
  SELECT * FROM notices WHERE title LIKE '%셀러브릭스%' OR content LIKE '%셀러브릭스%';
CREATE TABLE IF NOT EXISTS bak_20261119_popups AS
  SELECT * FROM popups WHERE title LIKE '%셀러브릭스%';
CREATE TABLE IF NOT EXISTS bak_20261119_banners AS
  SELECT * FROM banners WHERE title LIKE '%셀러브릭스%' OR subtitle LIKE '%셀러브릭스%' OR subtitle LIKE '%SELLERBRICKS%' OR subtitle LIKE '%Sellerbricks%';

-- ─── 2단계: 교체 ───
-- 한글 문구(약관·정책·고지·고객센터)는 '이즈뷰셀러다', 영문 표기는 'SELLER:DA'
UPDATE settings SET value = REPLACE(value, '셀러브릭스', '이즈뷰셀러다')
  WHERE value LIKE '%셀러브릭스%';
UPDATE settings SET value = REPLACE(REPLACE(value, 'Sellerbricks. All rights reserved', 'SELLER:DA. All rights reserved'), 'SellerBricks', 'SELLER:DA')
  WHERE value LIKE '%Sellerbricks. All rights reserved%' OR value LIKE BINARY '%SellerBricks%';
UPDATE footer_contents SET title = REPLACE(title, '셀러브릭스', '이즈뷰셀러다'), content = REPLACE(content, '셀러브릭스', '이즈뷰셀러다')
  WHERE title LIKE '%셀러브릭스%' OR content LIKE '%셀러브릭스%';
UPDATE notices SET title = REPLACE(title, '셀러브릭스', '이즈뷰셀러다'), content = REPLACE(content, '셀러브릭스', '이즈뷰셀러다')
  WHERE title LIKE '%셀러브릭스%' OR content LIKE '%셀러브릭스%';
UPDATE popups SET title = REPLACE(title, '셀러브릭스', '이즈뷰셀러다')
  WHERE title LIKE '%셀러브릭스%';
UPDATE banners SET title = REPLACE(title, '셀러브릭스', '이즈뷰셀러다'),
  subtitle = REPLACE(REPLACE(REPLACE(subtitle, '셀러브릭스', '이즈뷰셀러다'), 'SELLERBRICKS', 'SELLER:DA'), 'Sellerbricks', 'SELLER:DA')
  WHERE title LIKE '%셀러브릭스%' OR subtitle LIKE '%셀러브릭스%' OR subtitle LIKE '%SELLERBRICKS%' OR subtitle LIKE '%Sellerbricks%';

-- 예전 기본 꿀벌 장식 설정값은 코드에서 더 이상 읽지 않는다(항상 꺼짐). 값은 남겨 둔다.

-- ─── 확인 (0이면 완료) ───
-- SELECT COUNT(*) FROM settings WHERE value LIKE '%셀러브릭스%';
-- SELECT COUNT(*) FROM footer_contents WHERE content LIKE '%셀러브릭스%';

-- ─── [되돌리기] 필요할 때만, 주석을 풀어 실행 ───
-- UPDATE settings s JOIN bak_20261119_settings b ON b.`key` = s.`key` SET s.value = b.value;
-- UPDATE footer_contents f JOIN bak_20261119_footer_contents b ON b.id = f.id SET f.title = b.title, f.content = b.content;
-- UPDATE notices n JOIN bak_20261119_notices b ON b.id = n.id SET n.title = b.title, n.content = b.content;
-- UPDATE popups p JOIN bak_20261119_popups b ON b.id = p.id SET p.title = b.title;
-- UPDATE banners n JOIN bak_20261119_banners b ON b.id = n.id SET n.title = b.title, n.subtitle = b.subtitle;
-- 백업 테이블은 전환이 안정된 뒤 대표 확인 후 삭제한다.
