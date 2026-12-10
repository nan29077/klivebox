# Claude 인수인계: 이즈뷰셀러다 메인 영상 5페이지

## 작업 범위와 Git 상태

- 작업 폴더: E:/프로젝트/sellerbricks/app-izbeau
- 전용 브랜치: 이즈뷰-컨셉으로-변경
- 확인한 HEAD: 8cecb60 (이 작업으로 커밋을 만들지 않음)
- 본 작업은 파일 수정만 수행했다. 커밋·푸시·main 병합·배포·서버 접속·운영 DB 명령·환경 파일 수정 없음.
- 셀러브릭스/바이브릭스 작업 폴더는 수정하지 않았다. 병행 중인 Claude 작업 파일을 덮어쓰거나 되돌리지 않았다.
- 이후 커밋·푸시는 사용자 승인 범위와 기존 Git 안전 규칙을 따른다. 이 브랜치는 main에 합치지 않는다. git add -A / git add . / git add -u / commit -a 등을 사용하지 않는다.

## 구현

1. 공개 메인 페이지의 사진 배너를 실제 영상 5페이지로 구성. 각 장면 12초, 기본 자동 전환 12초, 화살표·페이지 점·키보드·기존 좌우 스와이프 유지.
2. 이름·국가 없이 영상별 슬로건 적용. PC는 왼쪽 문구와 오른쪽 영상의 흰색 그라데이션을 옅게 연결. PC 영상 가장자리 페더링.
3. 모바일 전용 720×1120 영상과 배치 제공. 760px 이하에서 모바일 파일만 사용. 541~700px 높이의 짧은 휴대폰은 보조 설명을 숨기고 핵심 슬로건·버튼을 확보.
4. 활성 배너 하나만 video 요소를 생성. 다른 페이지 영상은 재생하지 않음. 무음·인라인·반복 재생, 재생/일시정지, 실패 시 포스터와 재생 버튼. 메뉴·숨김 탭·화면 밖에서는 일시정지. 동작 줄이기 설정은 자동 영상 재생을 억제하고 수동 재생 가능.
5. 관리자 메인 배너 편집에 영상 사용 여부·PC/모바일 동영상·포스터·상단 문구 필드 추가. 기존 문구·노출·순서·사진 선택 기능 유지. 영상 사용 해제 시 사진 표시.
6. 기존 사진 3개 저장 설정은 읽을 때 5개 영상 설정으로 호환 처리. 기존 순서·노출 여부·사진·연결 버튼은 유지하고 새 영상용 슬로건으로 교체, 2개 장면 추가. DB에 직접 쓰지 않음. 이미 새 형식으로 저장한 설정은 재변환하지 않아 관리자 수정 문구를 유지.
7. 과거 home.slides 3개 스키마와 landing.css는 변경하지 않음. 신규 영상 스타일은 home-video.css에 한정.

## 사용 영상

| 장면 | 원본 | 시작(초) | 슬로건 |
|---|---|---:|---|
| studio | 20260814_220940.mp4 | 4 | 좋은 상품이 / 생생한 이야기로. |
| expo | 20261009_135611.mp4 | 0.5 | 브랜드와 크리에이터, / 현장에서 연결되다. |
| beauty | 20261026_201009.mp4 | 2 | 써 보고 느낀 매력, / 라이브로 더 가까이. |
| creators | 20261109_203136.mp4 | 1 | 함께 나누는 취향, / 더 커지는 가능성. |
| retail | 2026_04_23 22_13.mp4 | 4 | 매장의 생동감을 / 화면 너머 고객에게. |

사용자가 제공한 원본만 사용. 원본 폴더 E:/프로젝트/sellerbricks/이즈뷰 동영상은 수정하지 않음.

## 이 작업의 포함 파일 (31개)

아래 경로는 작업 폴더 기준. 이후 병행 작업이 있으면 별도 변경 목록도 사용자 지침에 따라 검토한다.

- app/src/components/admin/LandingEditor.tsx
- app/src/components/izbeau/IzbeauHome.tsx
- app/src/components/izbeau/HomeBannerVideo.tsx
- app/src/components/izbeau/home-video.css
- app/src/lib/izbeau/config.ts
- app/src/lib/izbeau/banner.ts
- app/src/lib/izbeau/home-video.ts
- app/scripts/check-izbeau.cjs
- app/scripts/check-home-video.cjs
- app/public/izbeau/home-video/v1/studio-desktop.mp4
- app/public/izbeau/home-video/v1/studio-desktop.jpg
- app/public/izbeau/home-video/v1/studio-mobile.mp4
- app/public/izbeau/home-video/v1/studio-mobile.jpg
- app/public/izbeau/home-video/v1/expo-desktop.mp4
- app/public/izbeau/home-video/v1/expo-desktop.jpg
- app/public/izbeau/home-video/v1/expo-mobile.mp4
- app/public/izbeau/home-video/v1/expo-mobile.jpg
- app/public/izbeau/home-video/v1/beauty-desktop.mp4
- app/public/izbeau/home-video/v1/beauty-desktop.jpg
- app/public/izbeau/home-video/v1/beauty-mobile.mp4
- app/public/izbeau/home-video/v1/beauty-mobile.jpg
- app/public/izbeau/home-video/v1/creators-desktop.mp4
- app/public/izbeau/home-video/v1/creators-desktop.jpg
- app/public/izbeau/home-video/v1/creators-mobile.mp4
- app/public/izbeau/home-video/v1/creators-mobile.jpg
- app/public/izbeau/home-video/v1/retail-desktop.mp4
- app/public/izbeau/home-video/v1/retail-desktop.jpg
- app/public/izbeau/home-video/v1/retail-mobile.mp4
- app/public/izbeau/home-video/v1/retail-mobile.jpg
- app/public/izbeau/home-video/v1/README.md
- docs/HOME_VIDEO_HANDOFF_20261123.md

## 검증

- node scripts/check-home-video.cjs: 영상 5개·기존 설정 호환·직접 수정 유지·URL 검증·사진 복귀·20개 미디어 존재·faststart 통과. DB 호출 없음.
- node scripts/check-izbeau.cjs: 기존 권한·설정 저장·버전 충돌 회귀 검사 통과. DB 모킹. 새 스키마의 직렬화 순서를 고려하여 API가 반환한 실제 version으로 재저장 검증.
- 앱 src 전체 TypeScript noEmit 검사 통과. 임시 tsconfig로 src만 검사하며 Prisma seed 및 tmp/.next 산출물은 제외. 운영 DB 접근 없음.
- 격리 Next.js 미리보기에서 실제 IzbeauHome·Shell·CSS를 컴파일하고 1440×900, 393×852, 320×568 화면 점검. 운영 환경 파일·인증·DB 없이 실행.
- PC 5개, 모바일 5개 각각 실제 재생(readyState 4, paused false) 및 해당 해상도 확인. 활성 video 요소 1개, 무음 확인.
- 재생/일시정지, 5→1 전환, 키보드 화살표, 모바일 메뉴를 열 때 일시정지 확인. PC/모바일 가로 넘침 없음. 브라우저 콘솔 error 없음.
- 영상 10개 HTTP Range 206 및 video/mp4 응답 확인. 전체 프레임 디코딩·faststart·1초/8초 프레임 차이 검사 수행.
- landing.css SHA256 유지: 16f0b5a3548d2001348ee76afa5523dc0bc82107385bb761ec9d1668de412cf0.

## 제외·배포 시 확인

- app/tmp/hero-video-20261123 전체: 원본 점검용 썸네일·연락판·메타데이터·격리 미리보기·타입 검사 설정 등 임시 산출물. 커밋 제외.
- 원본 MP4 폴더, node_modules 연결, .next, 로그, 환경 파일은 포함하지 않는다.
- 실서버 배포를 진행하지 않았으므로 배포 이후 실제 저장된 설정에서 5개 페이지 노출, 모바일 Safari 자동 재생 정책, 운영 정적 파일 응답은 후속 확인 필요. 브라우저가 자동 재생을 제한하면 포스터와 수동 재생으로 대응.
