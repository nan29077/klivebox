# 모바일 배경·파트너 선택 화면 인수인계 (2026-11-19)

## 적용 범위

- 작업 브랜치: `이즈뷰-컨셉으로-변경`. main 병합 및 운영 셀러브릭스 배포 없음.
- A~E × 3장에 모바일 전용 생성형 사진 15개 적용. PC 배경 사진은 기존 파일 유지.
- 모든 모바일 문구·버튼·카드는 풀스크린 배경 위 오버레이 유지. 사진과 문구를 별도 섹션으로 분리하지 않음.
- 모바일 메인은 `object-fit: cover; object-position: center top`으로 화면을 채움. 인물·제품이 배치된 상단 구도를 유지하고 배경 하단의 여유 공간을 활용함. 흐린 좌우 여백을 없애 사진이 작게 보이는 문제를 수정. 파트너 사진의 원본 비율 표시와 별개로 적용.
- 짧은 휴대폰(높이 700px 이하)은 중복 영문·소개문을 줄이고 카드·여백을 모아 얼굴과 제품을 보호. 고유번호 문자주문 설명과 핵심 기능 제목·버튼은 유지.
- 관리자에서 직접 지정한 모바일/PC 사진 우선순위 유지. 설정 키 추가·수정 없음.
- `/partners`: 셀러·브랜드 선택 카드, 안내 문구·제공 영역·가입 버튼 개편. 기존 두 원본 사진 전체를 원본 비율로 표시. 카드 색상·모서리·글꼴·버튼은 상위 A~E 테마 변수를 그대로 사용.
- `/about`: PC는 인물 중심으로 이미지 높이를 우측 소개문 높이에 맞춤. 모바일은 기존 원본 비율과 contain 유지.

## 변경 파일

- `app/src/components/izbeau/IzbeauHome.tsx`: picture/source로 모바일 전용 사진 선택.
- `app/src/lib/izbeau/media.ts`: 모바일 기본 사진 경로.
- `app/src/components/izbeau/main-story.css`: 사진 전체 표시 및 작은 휴대폰 오버레이 배치.
- `app/src/components/izbeau/about.css`: PC 회사소개 사진 높이.
- `app/src/app/(izbeau)/partners/page.tsx`: 파트너 선택 페이지 구성.
- `app/src/components/izbeau/partners.css`: 5개 테마 공용 파트너 UI.
- `app/public/izbeau/{A,B,C,D,E}/mobile-{0,1,2}-20261119.webp`: 생성 사진 15개.
- `docs/IZBEAU_MOBILE_IMAGE_PROMPTS_20261119.json`: 내장 image_gen 사용, 이미지별 최종 프롬프트·저장 경로·크기·용량.

## 이미지

각 시안 1장은 화장품 라이브, 2장은 의류 라이브, 3장은 식품 라이브와 주문·방송 도구를 촬영한 실사형 사진. 다섯 시안의 조명·공간·색상을 달리함. 이미지 안에 텍스트/로고를 넣지 않고 HTML을 겹침.

원본 생성 결과를 자르지 않고 폭 720px WebP로 변환. 사진당 약 67~155KB, 15개 합계 약 1.59MB. 기존 `wide-*`, `phone-*` 사진 보존.

## 검증

- 운영 DB가 차단된 별도 빌드 폴더에서 최종 Next.js 프로덕션 빌드 통과.
- 메인 최종 확대 수정: A~E × 3장 × 390×676·320×568·360×800·430×932, 로컬 및 독립 정적 미리보기 검사. 카카오 인앱 브라우저처럼 짧은 화면 포함. 신규 모바일 source 선택, cover 및 상단 정렬, 가로 넘침 없음, 버튼 화면 내 표시.
- 파트너 및 회사소개 A~E × 1440×1000·1024×900·390×844·320×568, 로컬 및 정적 미리보기 80페이지 검사: 이미지 로딩 성공·가로 넘침 없음. 파트너 사진 원본 비율 일치. 회사소개 PC 이미지/소개문 높이 차이 1px 이하.
- 모바일 메인 15장, 파트너 5개 테마 PC/모바일 스크린샷 시각 확인.
- 운영 DB·기존 배너/여백 설정·인증/가입 기능 변경 없음.

## 미리보기 및 복귀

- 로컬: `http://localhost:3002/`, 개별 테마 `http://localhost:3002/site-preview?design=A` (A~E).
- 파트너: `http://localhost:3002/partners?design=E` (로컬 미리보기에서 A~E 지정 가능).
- 독립 사이트: `https://sellerbricks-live-platform-review.uncleku77.chatgpt.site`.
- 독립 파트너: `https://sellerbricks-live-platform-review.uncleku77.chatgpt.site/E/partners.html` (A~E).
- 독립 사이트의 직전 게시 버전 10 및 이번 변경 이전 소스 커밋 `4066a24` 보존. 다른 진행 중 작업이 있으므로 reset/강제 덮어쓰기 금지. 복귀는 이번 변경 커밋만 revert하고 충돌을 확인하는 방식으로 수행.
- 운영 셀러브릭스의 원본 main과 복귀 태그는 별도로 유지되어 있음. 이 작업은 운영에 배포되지 않았으므로 운영 복귀 작업은 필요 없음.
