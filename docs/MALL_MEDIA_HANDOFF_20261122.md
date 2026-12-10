# 폐쇄몰 영상과 바이브릭스 배너 인수인계

2026년 11월 22일 Codex 작업 결과다. 두 몰의 예시 라이브와 숏폼 영상을 분리하고, 바이브릭스 기본 배너를 교체했다. 수정만 완료했으며 커밋·푸시·main 병합·실서버 배포는 진행하지 않았다. Claude는 기존 작업과 함께 검토한 뒤 사용자 요청에 따라 후속 Git 작업을 진행한다.

## 폴더와 브랜치

| 구분 | 작업 폴더 | 전용 브랜치 | main 병합 |
| --- | --- | --- | --- |
| 이즈뷰 브랜드다·셀러다 | E:/프로젝트/sellerbricks/app-izbeau | 이즈뷰-컨셉으로-변경 | 절대 금지 |
| 바이브릭스·셀러브릭스 | E:/프로젝트/sellerbricks/app-sellerbricks-extra | 셀러브릭스-추가작업 | 후속 배포 요청 시 이 브랜치만 대상 |

서로 다른 작업 폴더의 파일을 덮어 복사하거나 이즈뷰 브랜치를 main에 합치지 않는다. 커밋 제목·본문은 한국어이며 형식은 type: 한국어설명이다.

## 구현한 내용

두 몰 모두 라이브 5개와 숏폼 5개에 서로 다른 촬영 원본을 연결했다. 라이브는 스킨케어 3개와 티웨어 2개, 숏폼은 코스메틱·스킨케어·패션·데일리 케어 영상 5개다. 10개의 원본 ID와 영상 내용 해시가 모두 다르다. 라이브 5개는 새로 확보한 영상이고 숏폼 5개는 기존 실사 스톡 영상을 독립 경로로 재편집했다.

H.264 Main, yuv420p, 540×960, 25fps, faststart MP4로 통일하고 실제 영상의 장면으로 JPG 표지를 만들었다. 영상은 무음이다. 숏폼 재생 시간도 실제 파일에 맞춰 각각 10·7·15·10·17초로 정리했다. 제목과 예시 채널 이름도 장면과 맞췄다.

실제 셀러가 송출하는 IVS 라이브와 실제 업로드 숏폼의 조회·우선순위·회원 진입 정책은 수정하지 않았다. 교체 대상은 예시 데이터다. 예시 표시와 실제 방송·상품·후기가 아니라는 설명을 유지한다. 기존 /mall/live-demo/live-1.mp4 등의 파일은 다른 VOD 참조가 있어 삭제하지 않았다.

바이브릭스에만 생성 배너 3종과 PC·모바일 6개 WebP를 적용했다. 브라운·허니·아이보리 정물 사진이며 배너 문구·링크는 유지했다. 기본·미리보기 배너가 대상이고 관리자 등록 배너는 기존 우선순위를 유지한다. 브랜드다의 기존 배너와 CSS·배너 정의는 그대로다.

## Codex가 수정하거나 추가한 파일

정확한 파일 목록과 SHA256은 같은 폴더의 MALL_MEDIA_REVIEW_FILES_20261122.json 중 codexFiles를 확인한다. 경로는 Git 작업 폴더 기준이다.

공통 변경 파일:

- app/src/lib/mall/live-demo.ts
- app/src/lib/shortform/demo.ts
- app/src/lib/mall/demo-media.json
- app/scripts/mall-tests/mall-seller-regression.cjs
- app/scripts/mall-tests/mall-media-regression.cjs
- app/public/mall/live-demo/v2/ 안 live-1부터 live-5까지 MP4·JPG 각 5개와 README.md
- app/public/mall/short-demo/v2/ 안 short-1부터 short-5까지 MP4·JPG 각 5개와 README.md
- docs/MALL_MEDIA_HANDOFF_20261122.md
- docs/MALL_MEDIA_REVIEW_FILES_20261122.json

바이브릭스에만 추가되는 파일:

- app/src/lib/mall/demo.ts
- app/src/components/mall/mall.css
- app/public/mall/banners/buybricks-curation-desktop.webp
- app/public/mall/banners/buybricks-curation-mobile.webp
- app/public/mall/banners/buybricks-beauty-desktop.webp
- app/public/mall/banners/buybricks-beauty-mobile.webp
- app/public/mall/banners/buybricks-crew-desktop.webp
- app/public/mall/banners/buybricks-crew-mobile.webp
- docs/BUYBRICKS_BANNERS_20261122.md

mall-seller-regression.cjs는 기존 Claude 수정에 JSON 예시 데이터 모의 객체 한 줄만 추가했다. 기존 Claude 메뉴 순서 변경은 보존했다.

## Claude 기존 변경과 추가 병행 작업

작업 시작 당시 두 폴더에는 다음 12개 파일의 미커밋 변경이 있었다. 테스트 파일에서 Codex의 모의 객체 한 줄을 제외하면 12개 모두 시작 당시 SHA256과 일치한다.

- app/scripts/mall-tests/mall-seller-regression.cjs
- app/src/app/(dashboard)/seller/mall/page.tsx
- app/src/components/admin/mall/MallAdmin.tsx
- app/src/components/mall/MallFloatingActions.tsx
- app/src/components/mall/MallHeader.tsx
- app/src/components/mall/MallLiveHub.tsx
- app/src/components/mall/MallLiveMiniPlayer.tsx
- app/src/components/mall/MallShorts.tsx
- app/src/components/mall/mall-mini-player.css
- app/src/components/mall/mall-shorts.css
- app/src/components/mall/mall-support.css
- app/src/components/mall/SellerMallGuide.tsx

작업 중 정산·관리자·상품·스키마 관련 변경과 새 파일이 두 폴더에 추가됐다. Codex는 이 추가 파일을 수정하지 않았다. 기록 시점 전체 변경 목록은 MALL_MEDIA_REVIEW_FILES_20261122.json의 workingTreeSnapshot과 otherChanges를 확인한다. 이는 자동 스테이징 허용 목록이 아니다. 현재 git status를 다시 확인해 Claude 본인 작업과 대조하고 누락 없이 별도로 검토해야 한다.

특히 app/prisma/schema.prisma와 app/scripts/sql 아래 SQL 등은 별도 작업에 속한다. 이번 영상 작업에 DB 변경이 없다는 사실로 다른 작업의 스키마 변경까지 안전하다고 판단하지 않는다. 운영 DB 명령이나 SQL을 이 인수인계만으로 실행하지 않는다.

## 검증 결과

- 두 폴더 각각 회귀 검사 231항목 통과: 미디어 72, 문의·라이브 UI 43, 셀러·메뉴·반응형 83, 초대·라이브 진입 33.
- 별도 로컬 미리보기 두 개에서 HTTP 154항목 통과: 피드 5개씩, 화면 응답, 영상 Range 요청 206, 정확한 파일 바이트, JPG 표지와 배너 응답.
- 영상 10개 전체 디코딩 성공. 각 6개 시점의 프레임 변화와 실제 재생 시간을 확인했다. 두 작업 폴더의 미디어 해시는 동일하다.
- Chrome PC와 iPhone 16 크기 393×852 에뮬레이션에서 바이브릭스 배너·미니 플레이어를 확인했다. 라이브·숏폼 실제 프레임 재생, 탭 전환, 다음 영상 이동을 확인했다. 브랜드다 모바일·PC 배너가 기존 디자인인 것도 확인했다. 실제 iPhone 기기 검증은 별도다.
- 최종 소스 타입 검사: prisma/seed.ts와 임시 미리보기 복사본을 제외하고 브랜드다 오류 0개. 바이브릭스는 src/lib/orderCleanup.ts의 기존 Prisma.OrderWhereInput TS2694 오류 1개가 남는다. 미디어 소스만 HEAD로 되돌린 가상 검사에도 같은 오류가 확인됐다. 기본 @prisma/client와 프로젝트 생성 클라이언트 환경을 후속 검토해야 하며, 해당 코드는 수정하지 않았다.
- Codex 변경 파일 대상 git diff --check 통과. 브랜드다 전체 작업 폴더 검사에서는 다른 작업의 admin/middle-settlements/page.tsx에 CRLF 관련 trailing whitespace가 보고됐다. 다른 작업 파일을 자동 정리하지 않았다.

로컬 미리보기는 .env를 복사하지 않고 DB 주소를 127.0.0.1:9의 접속 불가 테스트 주소로 고정한 별도 앱에서 진행했다. 운영 DB·PG·메일·알림톡·실서버를 호출하지 않았다. 전체 운영 빌드와 실서버 정상 여부는 이번 검증 범위에 포함되지 않는다. 병행된 정산·스키마 변경 전체의 기능 통합 검증은 Claude가 후속으로 진행해야 한다.

각 app 폴더에서 재실행 가능한 검증:

```powershell
node scripts/mall-tests/mall-media-regression.cjs
node scripts/mall-tests/mall-ui-regression.cjs
node scripts/mall-tests/mall-seller-regression.cjs
node scripts/mall-tests/mall-final-regression.cjs
```

## 출처와 생성 이미지 기록

실사 영상은 Pexels 스톡 영상이다. [Pexels 사용 조건](https://www.pexels.com/license/)에 맞춰 사용하며 실제 브랜드·등장인물의 제휴나 추천으로 표현하지 않는다. 원본 ID·촬영자·출처는 demo-media.json과 각 영상 폴더 README.md에 남겼다.

바이브릭스 생성 배너의 정확한 프롬프트·내장 image_gen 생성 방식·원본 PNG 경로는 바이브릭스 docs/BUYBRICKS_BANNERS_20261122.md를 확인한다. 최종 배포 자산은 프로젝트의 WebP 6개이며 원본 PNG는 Git에 추가하지 않는다.

## Claude 후속 커밋과 배포 절차

1. 각 폴더에서 현재 브랜치·git status·diff를 다시 읽고 이 문서의 파일 목록과 본인 작업을 대조한다. 병행 작업이 남아 있으므로 현재 전체 변경을 무조건 이번 미디어 작업으로 분류하지 않는다.
2. 오류·충돌이 나면 즉시 중단하고 사용자에게 원문을 보고한다. 임의 해결·파일 덮어쓰기·강제 푸시를 하지 않는다.
3. 운영 DB 변경 명령을 실행하지 않는다. prisma db push, migrate reset/dev, --accept-data-loss, db execute, seed 및 SQL 적용은 이번 요청 범위가 아니다.
4. 검토가 끝난 정확한 경로만 git add한다. git add -A와 git add .은 사용하지 않는다. 한글 제목·본문으로 각 전용 브랜치에서 별도 커밋한다.
5. 사용자 후속 요청에 따라 각 브랜치를 pull·push하되 이즈뷰-컨셉으로-변경은 main에 절대 병합하지 않는다.
6. 실서버 배포 요청 시 셀러브릭스-추가작업만 main에 합친다. 현재 서버 상태와 배포 스크립트를 먼저 확인하고, PM2 online과 실제 웹 응답 정상까지 확인한 뒤 배포 완료로 보고한다. 과거 배포 중 npm ci 지연·SSH 연결 불가 이력이 있으므로 기존 상태를 추정하지 않는다.

커밋 제목 예시:

- feat: 브랜드다 라이브·숏폼 예시 영상 분리와 폐쇄몰 화면 정리
- feat: 바이브릭스 예시 영상·브라운 배너와 폐쇄몰 화면 정리

정산 등 별도 작업을 함께 커밋한다면 최종 범위에 맞춰 제목·본문을 다시 작성한다.

## 로컬 전용 파일

app/tmp/mall-media 아래 원본 다운로드·도구·별도 미리보기·검증 결과는 Git에 넣지 않는다. node_modules, .env, 빌드 캐시, 임시 생성물을 추가하지 않는다. 바이브릭스 app/node_modules는 로컬 검증을 위해 기존 app/app/node_modules를 가리키는 junction으로 연결했다. package.json·lock 파일은 변경하지 않았다.

작업 시작 기준과 최종 보존 확인 결과는 바이브릭스 app/tmp/mall-media/baseline.json 및 final-preservation.json에 있다. 검사 중 만든 임시 파일을 운영 배포에 포함하지 않는다.
