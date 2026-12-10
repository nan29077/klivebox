# 프로필 캐릭터 및 공식 CI 인수인계 (2026-11-19)

## 적용 범위

- 셀러: 헤드셋·마이크를 착용한 사람 캐릭터 30종 (`public/avatars/sellers/v2/`).
- 구매자·브랜드·노드·중간관리자·최고관리자: 마이크·헤드셋이 없는 같은 일러스트 계열 50종 (`public/avatars/accounts/v2/`).
- 모두 개별 생성한 512×512 WebP. 프롬프트와 파일별 규격은 `SELLER_30_AVATAR_PROMPTS_20261119.json`, `ACCOUNT_50_AVATAR_PROMPTS_20261119.json`에 기록.
- 실제 제공된 이즈뷰 로고 형태를 사용. 공식 블루 `#0050c8`, 핑크 `#ffd2d7`로 공개 헤더·로그인·대시보드 로고, 시그니처, 파비콘, 로딩 아이콘, 공유 이미지 갱신.

## 배정과 사진 우선순위

- 공개 비밀번호 가입, 노드/중간관리자의 셀러 생성, 관리자/노드/중간관리자의 브랜드·중간관리자 생성 시 `User.avatar`에 한 번 무작위 배정한다.
- 프로필 사진 없는 신규 소셜 가입도 한 번 배정한다. 기존 소셜 계정의 사진을 변경하지 않는다.
- 사진 표시 우선순위: 직접 등록한 샵·브랜드 로고 → 직접 등록한 사용자 사진 → 소셜 프로필 사진 → 저장된 기본 캐릭터 → ID 기반 고정 폴백.
- 화면 렌더링에서는 무작위 선택하지 않는다. 재접속·새로고침에도 배정 결과가 유지된다.
- 구매자에서 셀러로 승인될 때 기본 캐릭터만 셀러 캐릭터로 전환한다. 이미 셀러인 계정의 기존 배정, 직접 등록한 사진, 소셜 사진은 보존한다.
- 관리자·노드는 공개 가입 시 권한을 부여하지 않는다. 기존 역할 전환 방식은 유지하며, 사진 없는 기존 계정은 ID 기반 공통 캐릭터로 표시한다.
- 과거 기본 캐릭터 경로 52개는 새 경로로 표시 변환하고, 같은 이름의 호환 PNG도 유지한다. 기존 계정 DB를 일괄 수정하지 않는다.
- 기존 아바타 제외 목록은 유지한다. 공통 선택 목록은 중복 없이 총 80종이다.

## 주요 코드

- `src/lib/sellerAvatars.ts`, `accountAvatars.ts`: 풀·무작위 배정·레거시 변환·사진 우선순위.
- `src/lib/defaults.ts`, `avatars.ts`, `avatarUtils.ts`: 기존 export 이름 호환.
- `src/lib/auth.ts`, `api/auth/register`, `api/admin/sellers/approve` 및 계정 생성 API: 배정 시점.
- 대시보드 레이아웃·셀러 설정·셀러샵·구매자 내 정보/설정·SafeImage·AvatarPicker: 실제 표시.
- `components/izbeau/official-brand.css`, `IzbeauShell.tsx`, `BrandLogo.tsx`, `SellerdaLoader.tsx`: 공식 CI와 캐시 버전.
- `public/izbeau/izbeau-original-mark.svg`: 제공된 로고 원형을 투명 마스크로 사용. 기존 저장 설정의 `/izbeau/izbeau.jpg`도 자동 호환한다. 별도 사용자 로고 URL은 유지한다.
- `/izbeau-preview/avatars`: 로컬 미리보기 모드에서만 열리는 80종 갤러리. 운영 모드에서는 404.

## 안전 및 되돌리기

- 신규 Setting 키 없음. Prisma 스키마·테이블 변경 없음. 운영 DB 쓰기·회원 생성·문자/알림톡/결제 실행 없음.
- 작업 브랜치 `이즈뷰-컨셉으로-변경`만 사용. main 병합·운영 서버 배포 없음.
- 호환 PNG의 이전 원본과 변경 전 로고는 Git 이전 커밋에 보존된다. 원페이지 이전 기준은 `before-onepage-20261119` 태그. 기존의 다른 미커밋 수정은 보존한다.
- 향후 실제 서비스 반영 후 생성된 계정의 `avatar` 값은 코드 롤백으로 삭제하지 않는다. 구버전과의 공존을 위해 새 정적 이미지 파일은 유지하는 것이 좋다.

## 검증

- `node scripts/check-profile-avatars.cjs`: 80개 고유 파일, 역할별 풀, 과거 경로, 가입·승인, 권한 주입 방지, 사진 우선순위를 모의 DB로 검사.
- `node scripts/check-izbeau.cjs`, `check-izbeau-readonly.cjs`: 설정 권한·저장 충돌·기존 로그인·관리자 OTP·운영 DB 쓰기 차단 회귀 검사.
- 별도 더미 DB 설정 빌드 복사본에서 앱 타입 검사 및 프로덕션 빌드. 실제 DB에 접속하지 않는 빌드 중 기존 DB 조회 경고와 동적 라우트 경고는 남지만 빌드는 성공한다.
- 모바일·PC·와이드의 공식 로고 15개 조합 및 80종 갤러리 로딩·규격·가로 넘침 확인.

## 후속 담당자 참고

결제·정산·가격 권한·예약 로직은 변경하지 않았다. 운영 DB를 대상으로 기존 회원 캐릭터를 일괄 덮어쓰지 말 것. 캐릭터는 계정 생성 시 저장하고 개인 사진을 우선하는 원칙을 유지할 것.

## 이번 커밋 파일 목록

- `app/public/apple-touch-icon.png`
- `app/public/avatars/accounts/v2/account-01.webp`
- `app/public/avatars/accounts/v2/account-02.webp`
- `app/public/avatars/accounts/v2/account-03.webp`
- `app/public/avatars/accounts/v2/account-04.webp`
- `app/public/avatars/accounts/v2/account-05.webp`
- `app/public/avatars/accounts/v2/account-06.webp`
- `app/public/avatars/accounts/v2/account-07.webp`
- `app/public/avatars/accounts/v2/account-08.webp`
- `app/public/avatars/accounts/v2/account-09.webp`
- `app/public/avatars/accounts/v2/account-10.webp`
- `app/public/avatars/accounts/v2/account-11.webp`
- `app/public/avatars/accounts/v2/account-12.webp`
- `app/public/avatars/accounts/v2/account-13.webp`
- `app/public/avatars/accounts/v2/account-14.webp`
- `app/public/avatars/accounts/v2/account-15.webp`
- `app/public/avatars/accounts/v2/account-16.webp`
- `app/public/avatars/accounts/v2/account-17.webp`
- `app/public/avatars/accounts/v2/account-18.webp`
- `app/public/avatars/accounts/v2/account-19.webp`
- `app/public/avatars/accounts/v2/account-20.webp`
- `app/public/avatars/accounts/v2/account-21.webp`
- `app/public/avatars/accounts/v2/account-22.webp`
- `app/public/avatars/accounts/v2/account-23.webp`
- `app/public/avatars/accounts/v2/account-24.webp`
- `app/public/avatars/accounts/v2/account-25.webp`
- `app/public/avatars/accounts/v2/account-26.webp`
- `app/public/avatars/accounts/v2/account-27.webp`
- `app/public/avatars/accounts/v2/account-28.webp`
- `app/public/avatars/accounts/v2/account-29.webp`
- `app/public/avatars/accounts/v2/account-30.webp`
- `app/public/avatars/accounts/v2/account-31.webp`
- `app/public/avatars/accounts/v2/account-32.webp`
- `app/public/avatars/accounts/v2/account-33.webp`
- `app/public/avatars/accounts/v2/account-34.webp`
- `app/public/avatars/accounts/v2/account-35.webp`
- `app/public/avatars/accounts/v2/account-36.webp`
- `app/public/avatars/accounts/v2/account-37.webp`
- `app/public/avatars/accounts/v2/account-38.webp`
- `app/public/avatars/accounts/v2/account-39.webp`
- `app/public/avatars/accounts/v2/account-40.webp`
- `app/public/avatars/accounts/v2/account-41.webp`
- `app/public/avatars/accounts/v2/account-42.webp`
- `app/public/avatars/accounts/v2/account-43.webp`
- `app/public/avatars/accounts/v2/account-44.webp`
- `app/public/avatars/accounts/v2/account-45.webp`
- `app/public/avatars/accounts/v2/account-46.webp`
- `app/public/avatars/accounts/v2/account-47.webp`
- `app/public/avatars/accounts/v2/account-48.webp`
- `app/public/avatars/accounts/v2/account-49.webp`
- `app/public/avatars/accounts/v2/account-50.webp`
- `app/public/avatars/sellers/v2/seller-01.webp`
- `app/public/avatars/sellers/v2/seller-02.webp`
- `app/public/avatars/sellers/v2/seller-03.webp`
- `app/public/avatars/sellers/v2/seller-04.webp`
- `app/public/avatars/sellers/v2/seller-05.webp`
- `app/public/avatars/sellers/v2/seller-06.webp`
- `app/public/avatars/sellers/v2/seller-07.webp`
- `app/public/avatars/sellers/v2/seller-08.webp`
- `app/public/avatars/sellers/v2/seller-09.webp`
- `app/public/avatars/sellers/v2/seller-10.webp`
- `app/public/avatars/sellers/v2/seller-11.webp`
- `app/public/avatars/sellers/v2/seller-12.webp`
- `app/public/avatars/sellers/v2/seller-13.webp`
- `app/public/avatars/sellers/v2/seller-14.webp`
- `app/public/avatars/sellers/v2/seller-15.webp`
- `app/public/avatars/sellers/v2/seller-16.webp`
- `app/public/avatars/sellers/v2/seller-17.webp`
- `app/public/avatars/sellers/v2/seller-18.webp`
- `app/public/avatars/sellers/v2/seller-19.webp`
- `app/public/avatars/sellers/v2/seller-20.webp`
- `app/public/avatars/sellers/v2/seller-21.webp`
- `app/public/avatars/sellers/v2/seller-22.webp`
- `app/public/avatars/sellers/v2/seller-23.webp`
- `app/public/avatars/sellers/v2/seller-24.webp`
- `app/public/avatars/sellers/v2/seller-25.webp`
- `app/public/avatars/sellers/v2/seller-26.webp`
- `app/public/avatars/sellers/v2/seller-27.webp`
- `app/public/avatars/sellers/v2/seller-28.webp`
- `app/public/avatars/sellers/v2/seller-29.webp`
- `app/public/avatars/sellers/v2/seller-30.webp`
- `app/public/avatars/관리자_1.png`
- `app/public/avatars/관리자_2.png`
- `app/public/avatars/관리자_3.png`
- `app/public/avatars/관리자_4.png`
- `app/public/avatars/관리자_5.png`
- `app/public/avatars/남성구매회원_1.png`
- `app/public/avatars/남성구매회원_10.png`
- `app/public/avatars/남성구매회원_11.png`
- `app/public/avatars/남성구매회원_12.png`
- `app/public/avatars/남성구매회원_13.png`
- `app/public/avatars/남성구매회원_2.png`
- `app/public/avatars/남성구매회원_3.png`
- `app/public/avatars/남성구매회원_4.png`
- `app/public/avatars/남성구매회원_5.png`
- `app/public/avatars/남성구매회원_6.png`
- `app/public/avatars/남성구매회원_7.png`
- `app/public/avatars/남성구매회원_8.png`
- `app/public/avatars/남성구매회원_9.png`
- `app/public/avatars/라이브셀러_1.png`
- `app/public/avatars/라이브셀러_10.png`
- `app/public/avatars/라이브셀러_2.png`
- `app/public/avatars/라이브셀러_3.png`
- `app/public/avatars/라이브셀러_4.png`
- `app/public/avatars/라이브셀러_5.png`
- `app/public/avatars/라이브셀러_6.png`
- `app/public/avatars/라이브셀러_7.png`
- `app/public/avatars/라이브셀러_8.png`
- `app/public/avatars/라이브셀러_9.png`
- `app/public/avatars/브랜드사_1.png`
- `app/public/avatars/브랜드사_2.png`
- `app/public/avatars/브랜드사_3.png`
- `app/public/avatars/브랜드사_4.png`
- `app/public/avatars/브랜드사_5.png`
- `app/public/avatars/브랜드사_6.png`
- `app/public/avatars/여성구매회원_1.png`
- `app/public/avatars/여성구매회원_10.png`
- `app/public/avatars/여성구매회원_11.png`
- `app/public/avatars/여성구매회원_12.png`
- `app/public/avatars/여성구매회원_13.png`
- `app/public/avatars/여성구매회원_2.png`
- `app/public/avatars/여성구매회원_3.png`
- `app/public/avatars/여성구매회원_4.png`
- `app/public/avatars/여성구매회원_5.png`
- `app/public/avatars/여성구매회원_6.png`
- `app/public/avatars/여성구매회원_7.png`
- `app/public/avatars/여성구매회원_8.png`
- `app/public/avatars/여성구매회원_9.png`
- `app/public/avatars/중간관리자_1.png`
- `app/public/avatars/중간관리자_2.png`
- `app/public/avatars/중간관리자_3.png`
- `app/public/avatars/중간관리자_4.png`
- `app/public/avatars/중간관리자_5.png`
- `app/public/favicon.ico`
- `app/public/favicon.png`
- `app/public/icon-192.png`
- `app/public/icon-512.png`
- `app/public/izbeau/favicon/brand-16.png`
- `app/public/izbeau/favicon/brand-180.png`
- `app/public/izbeau/favicon/brand-192.png`
- `app/public/izbeau/favicon/brand-32.png`
- `app/public/izbeau/favicon/brand-48.png`
- `app/public/izbeau/favicon/brand-512.png`
- `app/public/izbeau/favicon/brand-64.png`
- `app/public/izbeau/favicon/brand.ico`
- `app/public/izbeau/favicon/brand.svg`
- `app/public/izbeau/izbeau-official-reference-20261119.jpg`
- `app/public/izbeau/izbeau-original-mark.svg`
- `app/public/izbeau/logo-brand-dark.png`
- `app/public/izbeau/logo-brand-dark.svg`
- `app/public/izbeau/logo-brand-light.png`
- `app/public/izbeau/logo-brand-light.svg`
- `app/public/izbeau/share/brand-official-20261119.jpg`
- `app/public/izbeau/signature/brand-dark.svg`
- `app/public/izbeau/signature/brand-light.svg`
- `app/scripts/check-izbeau-readonly.cjs`
- `app/scripts/check-profile-avatars.cjs`
- `app/src/app/(dashboard)/layout.tsx`
- `app/src/app/(public)/my/page.tsx`
- `app/src/app/(public)/my/settings/page.tsx`
- `app/src/app/(public)/shop/[slug]/page.tsx`
- `app/src/app/api/admin/brands/route.ts`
- `app/src/app/api/admin/middle-admins/route.ts`
- `app/src/app/api/admin/sellers/approve/route.ts`
- `app/src/app/api/auth/register/route.ts`
- `app/src/app/api/middle/brands/route.ts`
- `app/src/app/api/middle/sellers/route.ts`
- `app/src/app/api/my/overview/route.ts`
- `app/src/app/api/node/brands/route.ts`
- `app/src/app/api/node/middle-admins/route.ts`
- `app/src/app/api/node/sellers/route.ts`
- `app/src/app/api/seller/settings/route.ts`
- `app/src/app/icon.png`
- `app/src/app/izbeau-preview/avatars/page.tsx`
- `app/src/app/layout.tsx`
- `app/src/components/izbeau/IzbeauShell.tsx`
- `app/src/components/izbeau/official-brand.css`
- `app/src/components/seller/SettingsClient.tsx`
- `app/src/components/shared/AvatarPicker.tsx`
- `app/src/components/shared/BrandLogo.tsx`
- `app/src/components/shared/SafeImage.tsx`
- `app/src/components/shared/SellerdaLoader.tsx`
- `app/src/lib/accountAvatars.ts`
- `app/src/lib/auth.ts`
- `app/src/lib/avatarUtils.ts`
- `app/src/lib/avatars.ts`
- `app/src/lib/defaults.ts`
- `app/src/lib/izbeau/config.ts`
- `app/src/lib/izbeau/metadata.ts`
- `app/src/lib/sellerAvatars.ts`
- `app/src/lib/sellerLive.ts`
- `docs/ACCOUNT_50_AVATAR_PROMPTS_20261119.json`
- `docs/PROFILE_AVATARS_OFFICIAL_CI_HANDOFF_20261119.md`
- `docs/SELLER_30_AVATAR_PROMPTS_20261119.json`

독립 정적 미리보기: https://sellerbricks-live-platform-review.uncleku77.chatgpt.site/avatars.html (실제 가입·로그인·DB 연동 없음).
