# Claude 인수인계: 셀러다 메인 18개 영상·분홍색 라이브 버튼 (2026-11-24)

이 문서는 HOME_VIDEO_HANDOFF_20261123.md의 5개 영상 작업에 이어진 추가 요청이다. 현재 배너 동작과 적용 파일은 이 문서를 우선한다. 이전 미커밋 배너 자산도 누락하지 않도록 두 작업을 합친 목록을 제공한다.

## 범위·금지 사항

- 폴더: E:/프로젝트/sellerbricks/app-izbeau, 브랜치: 이즈뷰-컨셉으로-변경.
- 수정만 완료. 커밋·푸시·main 병합·실서버 배포·SSH·운영 DB 명령·환경 파일 변경 없음. 바이브릭스 작업 폴더 수정 없음.
- 현재 Claude의 다른 변경이 많이 존재한다. 그 작업을 되돌리거나 포함 범위를 임의로 줄이지 않는다. 이번 배너 작업에서는 구독·결제·상품·라이브 미니 플레이어 로직·Prisma 스키마를 수정하지 않았다.
- 사용자 규칙대로 이즈뷰 브랜치를 main에 합치지 않는다. 추후 커밋·푸시 등은 Claude가 사용자 지침과 기존 Git 규칙에 따라 진행한다. git add -A / git add . / git add -u / commit -a 금지.

## 요청과 구현 결과

- 사용자 폴더 C:/Users/Jeon/Desktop/이즈뷰 동영상의 18개 MP4를 모두 확인. 파일 해시 18개 모두 고유. 기존 배너에 사용한 원본 5개는 중복 등록하지 않고 나머지 13개를 추가해 총 18개 배너. 이전 E: 원본 폴더의 같은 이름 파일과 18개 모두 동일한 해시.
- 각 원본에서 12초를 선정하여 웹용으로 인코딩. MP4 18개, JPG 18개, 영상 총 약 33.4 MiB. 24fps H.264 Main, 무음, faststart, 회전·원본 비율 유지. 원본은 건드리지 않음.
- PC는 빈 배경 대신 이전·현재·다음 영상 3개를 함께 표시. 761~1099px 화면은 2개, 모바일 760px 이하는 1개 표시. 실제 활성 장면에 필요한 영상만 생성하고 재생.
- 18개 장면을 좌우 버튼·기존 스와이프·키보드로 넘김. 기본 12초 자동 전환. 직접 넘기면 자동 전환은 기존처럼 정지하며 재시작 버튼 제공. 마지막↔처음 이동이나 먼 페이지 이동은 긴 트랙 이동 대신 짧게 전환.
- 페이지 버튼은 현재 장면 주변 최대 5개만 보여 작은 화면의 가로 넘침 방지. 전체 페이지 수는 01/18 형태로 표시.
- Claude가 반영한 글자 없는 영상 배너·숫자 통계·하단 캡틴/상품/라이브 버튼 구성 유지. 이름·국가·인플루언서 정보를 임의로 넣지 않음.
- 메인 시작 줄의 라이브 버튼만 분홍색 #c7356b + 흰색 글자/아이콘으로 적용. 흰 글자 가독성을 위해 브랜드 연분홍 계열을 진하게 조정. hover/열림 상태는 #ad285a. 다른 페이지 버튼은 변경하지 않음.
- 관리자 배너 편집을 18개 항목에 맞춰 동적 표시. 기존 3장/5장 저장 설정은 읽을 때 누락된 장면을 한 번만 추가. 기존 제목·노출·순서·버튼·업로드/외부 영상 주소 유지. 내장 v1 주소만 v2로 갱신. DB에 직접 쓰지 않음.
- MainLiveFab.tsx, main-live-fab.css, home-start.css, 기존 home-video.css는 착수 시 해시와 동일. 신규 home-gallery.css로 메인에만 스타일 적용.

## 검증 결과

- check-home-video.cjs: 18개 기본 설정·구 3장/5장 확장·관리자 URL/문구 보존·중복 방지·18개 원본 해시·갤러리 이웃 영상·5개 페이지 버튼 범위·파일/faststart 확인 통과.
- check-izbeau.cjs: 권한·입력 검증·전체 설정 저장·충돌 버전 처리 회귀 검사 통과. DB 모킹이며 실제 DB 호출 없음.
- 변경 소스 TypeScript 구문 검사 통과. 전체 앱 src noEmit 검사에서는 배너 파일 진단 없음. 단 아래 별도 구독 기능 오류 15건으로 전체 타입 검사는 실패.
- 격리 Next.js 미리보기(운영 env/DB 없이) 컴파일·화면 동작 확인. 기본 PC 화면에서 3개, 900×800에서 2개, 393×852 및 320×568에서 1개 재생. 가로 넘침 없음.
- PC와 모바일에서 각각 18개 기본 영상을 한 바퀴 순환하며 모두 실제 재생 확인(고유 src 18개, readyState 4, paused false). 자동 페이지 전환도 관찰.
- 재생/정지, 메뉴 열 때 정지, 마지막→처음 전환 확인. 라이브 버튼 computedStyle 분홍색 rgb(199,53,107)·흰색 rgb(255,255,255), 브라우저 console error 없음.
- MP4 18개 전체 프레임 디코딩, 1초/8초 프레임 차이, moov 선행 faststart, HTTP Range 206·video/mp4 전부 통과.
- 실제 운영 데이터/로그인/실서버 배포는 수행하지 않았으므로 후속 배포 시 운영 저장 설정과 실제 iPhone Safari에서 확인 필요.

## 별도 확인 필요: 구독 기능 타입 오류

전체 검사 명령: app 폴더에서 node node_modules/typescript/bin/tsc --project tmp/hero-video-20261123/tsconfig-check.json --noEmit (src 전체, tmp/.next/Prisma seed 제외).

- app/src/app/api/admin/subscriptions/route.ts: 19, 25행의 l 매개변수 implicit any (2건).
- app/src/lib/subscription.ts: Prisma Client에 sellerSubscription / sellerSubscriptionLog가 없어 생기는 TS2339 10건 + 185,207,208행의 h/r 매개변수 implicit any 3건 (총 13건).
- 위 15건은 이번 배너 변경 파일 밖이며 수정하지 않았음. Prisma generate, migrate, DB 조작도 실행하지 않았음. Claude가 진행한 구독 작업과 생성된 Prisma 타입의 일치 여부를 별도로 확인할 것.

## 누락 방지 파일 목록

정확한 전체 73개 경로는 docs/HOME_VIDEO_REVIEW_FILES_20261124.json의 allBannerFiles에 있다. 이번 추가 요청 파일 50개는 thisRequestFiles로 별도 제공. 경로는 작업 폴더 기준이다.

- 코드/검사: 11개.
- app/src/components/izbeau/IzbeauHome.tsx
- app/src/components/izbeau/HomeBannerVideo.tsx
- app/src/components/izbeau/HomeBannerGallery.tsx
- app/src/components/izbeau/home-video.css
- app/src/components/izbeau/home-gallery.css
- app/src/components/admin/LandingEditor.tsx
- app/src/lib/izbeau/home-video.ts
- app/src/lib/izbeau/config.ts
- app/src/lib/izbeau/banner.ts
- app/scripts/check-home-video.cjs
- app/scripts/check-izbeau.cjs
- app/public/izbeau/home-video/v1/: 이전 작업의 20개 미디어 + README 보존.
- app/public/izbeau/home-video/v2/: 이번 작업의 18개 MP4 + 18개 JPG + catalog.json + README. 전부 포함.
- docs/HOME_VIDEO_HANDOFF_20261123.md, docs/HOME_VIDEO_HANDOFF_20261124.md, docs/HOME_VIDEO_REVIEW_FILES_20261124.json.

app/tmp/hero-video-20261123, app/tmp/hero-video-20261124는 원본 점검·인코딩 메타데이터·격리 미리보기·검사 자료로 커밋 제외. 원본 동영상·node_modules·환경 파일·.next·로그도 제외. 이 배너 목록 외 Claude 작업은 그 작업의 별도 인수인계/변경 목록을 함께 검토할 것.
