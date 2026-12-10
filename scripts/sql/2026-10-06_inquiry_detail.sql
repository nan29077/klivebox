-- 2026-10-06  도입문의 상세내용 + 접수 위치
--
-- 도입문의 양식에 "문의 내용"(선택 입력) 칸을 추가하고,
-- 어느 버튼(이즈뷰셀러다 하단 / 메인 배너 / 셀러샵 하단)과 어느 셀러샵을 통해
-- 들어왔는지 남긴다. 최고관리자 문의관리 > 도입문의에서 문의별로 펼쳐 본다.
--
-- 값을 추가만 하는 ALTER 다. 기존 행은 NULL 이라 지금과 동작이 같다.

ALTER TABLE `inquiries`
  ADD COLUMN `message`  TEXT NULL,
  ADD COLUMN `source`   VARCHAR(30) NULL,
  ADD COLUMN `pagePath` VARCHAR(255) NULL,
  ADD COLUMN `shopSlug` VARCHAR(191) NULL,
  ADD COLUMN `shopName` VARCHAR(191) NULL;
