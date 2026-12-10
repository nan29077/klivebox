-- 2026-08-31 게임 오버레이 토큰
--
-- 공개 게임 상태 API 가 퀴즈 정답·선착순 키워드·박스 확률을 인증 없이
-- 그대로 내보내던 결함을 막기 위한 컬럼. OBS 브라우저 소스는 로그인 세션을
-- 실을 수 없으므로, 셀러가 복사해 붙여넣는 오버레이 주소에 이 열쇠를 담는다.
-- 열쇠가 있는 요청에만 정답을 포함한 전체 설정을 내려보낸다.
--
-- 값을 추가만 하는 ALTER 다. 기존 행의 데이터는 바뀌지 않는다.

ALTER TABLE `games` ADD COLUMN `overlayToken` VARCHAR(64) NULL;
CREATE UNIQUE INDEX `games_overlayToken_key` ON `games`(`overlayToken`);
