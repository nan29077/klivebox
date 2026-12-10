-- 2026-10-29 셀러 고객센터 운영시간 칸 추가 (SellerProfile.csHours)
-- 고객센터 전화번호는 User.phone(계정 연락처) 을 그대로 쓰므로 칸을 따로 만들지 않는다.
-- db push 대신 이 파일만 적용한다: 운영 DB 에 공동구매 테이블 정리가 남아 있어 db push 가 DROP 을 실행하기 때문.
ALTER TABLE `seller_profiles` ADD COLUMN `csHours` VARCHAR(191) NULL;
