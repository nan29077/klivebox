# Claude 인수인계: 셀러다 라이브·라이브 셀러 목록 UI (2026-11-24)

## 작업 범위

- 폴더: E:/프로젝트/sellerbricks/app-izbeau
- 브랜치: 이즈뷰-컨셉으로-변경
- 사용자는 브랜드 상품·쇼룸 페이지처럼 넓은 PC 화면과 이를 최적화한 모바일 화면, 카드형·리스트형 전환을 요청함.
- 파일 수정만 수행. 커밋·푸시·main 병합·실서버 배포·SSH·운영 DB 명령·환경 파일 수정 없음. 바이브릭스 작업 폴더 변경 없음.
- 기존 다른 Claude 작업과 앞선 18개 메인 영상 배너 변경은 유지. 본 목록은 앞선 HOME_VIDEO_HANDOFF_20261124.md의 파일과 별도이므로 이후 사용자 지침에 따라 함께 검토해야 함.

## 적용 내용

1. /live, /sellers 두 루트만 PublicPageGate에서 IzbeauShell 공통 헤더·푸터로 표시. 기존 480~560px 모바일 폭 제한과 양옆 배경을 제거. /live/[code], /live/[code]/watch, 셀러샵 및 다른 공개 경로는 기존 분기 유지. pathname 대신 기존 useSelectedLayoutSegments 판단을 유지하고 children도 한 번만 렌더링.
2. 공통 콘텐츠 폭 최대 1440px/92%, 모바일 좌우 16px. 블루 #0050c8, 연분홍 배경, 로즈 핑크 ON AIR, 기존 셀러다 로고·헤더와 lucide 아이콘 사용.
3. 셀러 목록은 PC 5열, 중간 화면 4/3열, 모바일 2열 카드. 리스트형은 가로 행으로 프로필·이름·카테고리·소개·구독/상품 수·셀러샵/라이브 링크를 구성. 작은 카드로 축소하는 방식이 아님.
4. 셀러 검색(이름·카테고리·무드·태그), 줄바꿈 카테고리, 전체/방송 중 필터, 인기·신규·이름 정렬. 조회 시 승인 셀러·인플루언서 제외 조건과 실제 LIVE 스트림 판정 유지. user.avatar를 기존 조회에 추가하고 sellerProfileImage로 실제 등록 이미지 우선 처리.
5. 라이브 목록은 PC 4열/중간 3열/모바일 2열 카드, 실제 가로 리스트 지원. 검색·카테고리·시청자/시작순 정렬·20초 자동 갱신·수동 새로고침 제공.
6. 기존 시청 동작 유지: 로그인 시 /live/코드/watch, 비로그인 시 /live/코드, 예시 방송은 /live. 카드의 셀러 이름/프로필은 라이브 대문으로 이동. 검색 결과의 실제 라이브 링크·외부 링크·셀러샵 이동과 링크 미설정 안내 유지. 외부 링크는 http/https만 허용.
7. 라이브 코드/셀러 검색어 sessionStorage 복원 유지. 요청 취소·역순 응답 방지, 로딩·빈 결과·검색 실패·목록 실패·재시도 안내. 네트워크 갱신 실패 시 이전 방송 목록 유지.
8. 두 페이지 보기 방식은 별도 localStorage 키로 기억. 프로필은 정상 등록 사진을 우선 사용하고 404 시 셀러 캐릭터로 대체. SSR 중 먼저 실패한 이미지도 마운트 후 감지하는 DirectoryImage를 이 두 페이지에만 적용. 전역 SafeImage는 수정하지 않음.

## 확인 결과

- 앱 src 전체 TypeScript noEmit 검사 2회 통과. 검사 설정: app/tmp/hero-video-20261123/tsconfig-check.json (src 전체, tmp/.next/Prisma seed 제외). 이번 검사 시점에는 이전에 보고한 구독 기능 오류도 검출되지 않음. 이 작업에서 해당 구독 파일/Prisma는 변경하지 않았음.
- node scripts/check-discovery.cjs 통과: 경로 분기·검색/태그/방송 필터·원본 데이터 불변·회원/비회원/예시 시청 링크·외부 URL 검증. DB 호출 없음.
- node scripts/check-home-video.cjs, node scripts/check-izbeau.cjs 모두 통과. 기존 18개 배너·설정 저장/충돌 검증 유지.
- 격리 Next.js 미리보기에서 실제 PublicPageGate·Shell·셀러/라이브 클라이언트를 사용, 샘플 응답만 제공. 운영 env·DB·인증 정보 없이 실행.
- 1440×900 PC: 공통 헤더와 넓은 본문, 셀러 5열/라이브 4열 카드 및 가로 리스트 확인.
- 393×852, 320×568 모바일: 2열 카드 및 가로 리스트, 검색·보기·정렬 버튼 범위 확인. 320px에서는 제어 버튼 폭을 추가로 조정하여 왼쪽 잘림 없이 표시.
- 셀러 샘플 15명 → 방송 중 5명 → 뷰티 3명 → 킹언니 검색 1명, 결과 없음·초기화 확인. 실제 등록 사진 유지·강제 404 프로필의 캐릭터 대체 확인.
- 라이브 샘플 12개 → 뷰티 2개, 코드 live-0 검색 1명, 링크 /live/live-0 확인. 셀러 목록으로 이동 후 뒤로가기로 검색어와 결과 복원.
- 빈 방송 목록, 강제 API 500, 검색 API 500, 라이브 링크 미설정 모달과 닫기, 재시도 안내 확인. 강제 404/500은 QA 테스트 응답이며 제품 코드에 추가하지 않았음.
- 실제 운영 DB 데이터/로그인/실서버 배포는 검증하지 않음. 인증별 링크 정책은 공용 순수 함수 회귀 검사로 확인.

## 포함 파일 (10개)

작업 폴더 기준 경로. git add -A / git add . / git add -u / commit -a 등은 쓰지 않고 이후 사용자의 Git 규칙에 따라 명시적으로 검토할 것.

- app/src/components/izbeau/PublicPageGate.tsx
- app/src/app/(public)/sellers/page.tsx
- app/src/components/shared/SellerSearchClient.tsx
- app/src/app/(public)/live/page.tsx
- app/src/components/izbeau/DirectoryUI.tsx
- app/src/components/izbeau/LiveDirectory.tsx
- app/src/components/izbeau/directory.css
- app/src/lib/izbeau/discovery.ts
- app/scripts/check-discovery.cjs
- docs/DIRECTORY_UI_HANDOFF_20261124.md

## 제외

app/tmp/directory-ui-20261124 전체는 착수 시 변경 보존본·샘플 데이터·격리 미리보기·타입 검사 출력이며 커밋 제외. 운영 DB·Prisma 스키마·API route·환경 파일·공용 SafeImage·메인 배너 파일은 이 요청에서 수정하지 않았음.
