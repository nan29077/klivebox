# 원페이지·공통 브랜드 테마 v2 인수인계

## 완료 범위

- 기준: Claude 완료 커밋 `bae0beb`. 작업 브랜치 `이즈뷰-컨셉으로-변경`.
- 복귀 태그 `before-onepage-20261119`를 기준 커밋에 생성. 기존 main·운영 서비스·운영 DB 변경 없음.
- 메인은 세로 3장 전환에서 **배너 한 영역 + 통계 + 작은 푸터**로 변경. 휠/위아래 키를 가로채지 않음. 짧은 모바일에서는 자연 스크롤 허용.
- 세 가지 배너: 플랫폼 소개 / 상품·방송 공간 / 셀러 지원. 제목·보조 문구 축약, 버튼은 사진 위 오버레이.
- A~E는 사진 프리셋으로 유지. 배너별로 독립 선택하고 PC·모바일 사진을 함께 연결. 업로드 이미지가 있으면 프리셋보다 우선.
- 좌우 버튼·좌우 키·모바일 스와이프. 6초 자동 전환(관리자 3~15초), 일시정지. 호버·포커스·메뉴/정보 팝업·백그라운드 탭·움직임 줄이기 설정을 고려.
- 통계 기본값 200+ / 2,000+ / 100+는 예시 수치이며 안내 문구 유지.

## 톤앤매너

이즈뷰 공개 메인·상품·쇼룸·로그인·회사소개를 브라우저 CSS로 확인: 연분홍 `#FFD2D7`, 파랑 `#0050C8`, 연파랑 `#D4E4FF`, 로즈 `#9B3060`. 화이트·진한 글자 중심. 로즈골드는 실제 대표 색상으로 확인되지 않아 얇은 장식 선에만 절제된 색 사용.

- 공개 메인/서브/로그인/파트너 안내의 버튼·선택 상태·기본 배경·글꼴 통일.
- 관리자 공통 레이아웃에만 `iz-admin-theme` 적용. 기존 `brand-*` 팔레트의 전역 변경 없음. 최고관리자·셀러·브랜드·중간관리자·노드가 사용하는 공통 사이드바/버튼/아이콘에 적용되며, 계정별 특수 화면의 세부 디자인은 Claude가 이어서 점검 가능.
- 기존 이즈뷰 로고 형태와 SELLER:DA 시그니처 유지. DA 파랑, +/물방울 핑크로 통일. 공통 로고 SVG/PNG, 파비콘 SVG/ICO/PNG, 앱 아이콘, 공유 카드 추가.
- 페이지 이동 로딩은 공통 `:DA` 파비콘과 기존 두근거림 유지. PC 최대 72px, 모바일 최대 48px. 약관 팝업 링크는 페이지 이동 로딩을 시작하지 않음.
- 카카오·네이버 고유 색상 및 성공/오류 의미 색상 유지.

## 설정 구조와 관리자

새 Setting 키는 다음 두 개이며 새 테이블은 없다.

| 키 | 내용 |
|---|---|
| `izbeau.home.banners.v2` | 배너 3개(종류·순서·노출·사진 프리셋·PC/모바일 이미지·문구·버튼), 자동 전환·시간, 통계·안내 문구 |
| `izbeau.navigation.v2` | 메뉴 이름·주소·순서·노출, 최대 6개 |

- 기존 `izbeau.home.slides`, `izbeau.design.active` 및 Banner/여백 데이터 보존. 기존 값 덮어쓰기나 DB 마이그레이션 없음.
- 최고관리자 사이트 관리: 메인 배너 관리 / 메뉴 관리 / 로고 / 쇼룸 / 회사소개 / 파트너 안내 / 공개 푸터 / 브랜드 상품. Claude의 상품 노출·가격 설정 편집 기능 유지.
- PC 상단 메뉴와 모바일 오른쪽 메뉴 공용. 기본: 브랜드 상품·쇼룸·이용안내·회사소개. 파트너 가입·로그인·역할별 대시보드/로그아웃은 별도 계정 메뉴 유지.
- 저장 전 PC·모바일 iframe 미리보기: 같은 출처/부모 창에서 온 설정만 스키마 검증 후 반영. iframe 준비 알림으로 초기 전달 누락 방지. 미리보기에 저장 API 사용하지 않음.
- 실제 저장 권한은 기존 SUPER_ADMIN 검사 유지. 버전 원문 비교로 동시 편집 충돌 409 유지. 로컬에서는 `.izbeau-preview/settings.json`에만 저장.

## 하단 정보 팝업

- 사업자정보는 기존 FooterSettings 사용.
- 약관·개인정보·배송/반품은 기존 FooterContent와 SupportContent의 내용 및 기본값을 재사용.
- 공지사항은 활성 공지만 읽기 전용으로 조회(최근 최대 30개).
- `/izbeau-info/[slug]`는 팝업 본문 전용(약관·개인정보·배송·공지). 검색 색인 제외. 기존 페이지와 로그인 흐름 유지.
- dialog의 제목·닫기·Escape·배경 클릭·포커스·스크롤 잠금 복구 적용. 팝업을 열어도 메인 URL 유지.

## 변경 파일

- 메인/공통: `IzbeauHome.tsx`, `IzbeauShell.tsx`, `IzbeauPreview.tsx`, `FooterPopover.tsx`, `landing.css`, `brand-theme.css`.
- 관리자: `IzbeauSiteManager.tsx`, `LandingEditor.tsx`, `izbeau-admin-theme.css`, `(dashboard)/layout.tsx`.
- 설정: `lib/izbeau/config.ts`, `banner.ts`, `metadata.ts`.
- 공개 페이지: `site-preview/page.tsx`, `(izbeau)/about/page.tsx`, `(izbeau)/products/page.tsx`, `izbeau-info/[slug]/*`, `(public)/support/[slug]/SupportContent.tsx`.
- 공유: `BrandLogo.tsx`, `SellerdaLoader.tsx`, `sellerda-loading.css`, `NavigationProgress.tsx`, `ProductImage.tsx`, `PublicPageGate.tsx`, 루트 layout/아이콘.
- 자산: `public/izbeau/signature/brand-*`, `logo-brand-*`, `favicon/brand*`, `share/brand-v2-20261119.jpg`, 루트 favicon/Apple/app PNG.
- 검증 과정의 최소 보완: `orderCleanup.ts`는 Prisma **타입 import** 경로만 현재 generated client로 정정. 주문·가격·정산 로직 변경 없음. PublicPageGate 경로 조각 null 처리. ProductImage는 hydration 전에 끝난 캐시 404도 기본 이미지로 대체.
- 테스트: `app/scripts/check-izbeau.cjs`에 v2 스키마/프리셋/기존 설정 보존 검증 추가.

## 검증 결과와 한계

- 운영 접속 정보가 없는 별도 빌드 폴더에서 Next.js 프로덕션 빌드 통과.
- 앱 소스 타입 검사 통과. 전체 저장소 타입 검사에는 기존 `prisma/seed*.ts`의 과거 Prisma import/스키마 불일치가 남아 있어, 앱 검사에서는 해당 시드 폴더 제외. 시드 파일은 변경·실행하지 않음.
- 로컬: 5개 프리셋 × 3배너 × 5개 화면 크기 = 75개 화면 검사. 독립 정적 사이트도 동일한 75개 화면 검사.
- 주요 서브페이지 120개 화면에서 공통 색상·로고·가로 넘침 확인. 로컬 상품 사진 파일이 없어서 발생한 이미지 실패는 공통 대체 이미지 처리 보완 후 10개 상품 화면 재검증 통과.
- 자동 전환·정지·단일 배너·가로 스와이프·휠 비전환·메뉴 Escape·정보 팝업·스크롤 복구·저장 전 편집 미리보기·비로그인 저장 차단·이미지 업로드 형식 검사.
- 실제 지연된 페이지 전환에서 새 로딩 아이콘 PC 72px/모바일 48px 표시 및 완료 후 제거 확인.
- `check-izbeau.cjs`, `check-izbeau-readonly.cjs` 통과: 설정 권한·검증·충돌, 합성 계정 비밀번호/소셜/MFA, 운영 DB 쓰기/원시 SQL 차단. 실제 비밀번호·인증번호·결제·문자/알림톡 발송 테스트 없음.
- 실제 계정별 관리자 전체 업무 흐름은 계정 로그인 없이 검증하지 못했으며, 공통 테마와 설정 편집 UI 및 권한 분기는 별도로 검증.

## 미완료 / 별도 승인 대기

- 셀러 사람 캐릭터는 요청대로 헤드셋 시안 A/B/C 세 개만 생성해 표시. **30종 제작·랜덤 적용·기본 아바타 코드 변경은 하지 않았음.** 현재 프로필 사진 우선 규칙 그대로 유지. 시안 방향 승인 후 별도 진행.
- 운영 반영 및 main 병합 미실행. 개발서버와 DB 없는 독립 정적 미리보기만 반영.

## 복귀와 확인 주소

- 개발: `http://localhost:3002/` / 관리자 편집 UI 확인용(저장 불가): `/izbeau-preview/site`.
- 실제 최고관리자 사이트 관리: 로그인 후 `/admin/banners`.
- 독립 미리보기: `https://sellerbricks-live-platform-review.uncleku77.chatgpt.site/E/`.
- 새 설정이 없으면 코드 기본값으로 표시하며, 운영 DB에는 v2 키를 저장하지 않았음.
- 이번 변경만 취소하려면 해당 커밋을 독립 브랜치에서 revert. 이후 작업을 보존하기 위해 reset/강제 덮어쓰기 금지. `before-onepage-20261119`는 원페이지 개편 이전 Claude 완료 상태, 기존 `before-izbeau`/main은 최초 셀러브릭스 복귀 기준으로 구분.
- 독립 미리보기 직전 버전 12 보존. 미리보기 사이트에는 실제 로그인·DB·결제 연결 없음.
- 독립 미리보기 버전 13 게시 성공. 원본 소스 `6eaee3fd3b971d13d9418a835c1c371d448749bc`.
