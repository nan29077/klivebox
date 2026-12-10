# 폐쇄몰 UI 고도화 및 코드 검토 기록

작성일: 2026-11-20 · 작업 브랜치: 이즈뷰-컨셉으로-변경 · 경로: /mall

## Claude 작업 확인

- 871b0d5: 관리자 화면의 핑크·강조 카드·보조 글자 대비 개선.
- e9a52b6: mall_* 별도 모델, 폐쇄몰 상품·목록·검색·상세·장바구니·결제·주문·마이페이지, 관리자 폐쇄몰 관리, 셀러 쿠폰·코드.
- 셀러 코드의 캡틴 소속, 크루 초대, 1단계 수익·포인트, 본인 코드 제외, 결제 대기→결제 완료→구매 확정, 취소·반품의 포인트·재고·수익 회수 구조를 관련 코드와 docs/MALL.md에서 확인.
- 주문 API의 로그인 확인, 서버 가격 재계산, 본인 주문 범위와 관리자 권한, 읽기 전용 미리보기의 저장 차단을 유지.
- 기존 동작상 상품 열람은 가능하고 주문 단계에서 로그인·몰 회원 등록이 필요하다. 회원가 할인은 코드 소속에 따라 적용한다. 이번 UI 작업에서 가입 규칙을 바꾸지 않았다.

## UI 적용 범위

- 블루 #0050C8, 핑크 #FFD2D7, 흰색과 연한 블루 배경을 사용하는 독립 몰 디자인.
- PC 검색 헤더, 모바일 메뉴·카테고리 다이얼로그·하단 내비게이션, 공통 푸터.
- 전용 메인 비주얼, 자동 재생·정지·수동 전환 배너, 크루 혜택, 에디터 픽, 카테고리별 상품 필터, 브랜드 셀렉션, 기획전.
- 상품 카드 관심 저장(현재 브라우저 기기), 옵션이 없는 상품의 빠른 장바구니 담기, 옵션 상품의 상세 진입.
- 상품 목록의 검색·카테고리·가격순·신상품순, 상세 갤러리와 회원가·배송 안내, 모바일 구매 시트의 닫기 버튼과 Esc 지원.
- 장바구니·주문 단계·코드 등록·마이페이지 스타일 정리. 공통 배송지 폼의 주소찾기 버튼을 블루로 수정.
- 기능 아이콘은 lucide 기반의 동일한 둥근 선·두께로 통일. 사진형 카테고리 썸네일은 전용 생성형 일러스트 8종으로 교체.

## 실제 브랜드 예시 상품

7개 공식 브랜드의 실제 상품 22개를 JSON과 로컬 WebP 이미지로 구성했다. 상품명·이미지는 공식 자료를 참고했으며 가격·옵션·진열 순서는 화면 확인용 예시다. 실제 공급·제휴·판매 가격을 의미하지 않는다.

- 데이터: app/src/lib/mall/demo-catalog.json, demo.ts
- 상품 이미지: app/public/mall/products/d1.webp ~ d22.webp
- 예시 데이터는 기존 mallReady() 실패 시 미리보기 경로에서 사용하며 운영 DB에 시드하거나 저장하지 않았다.
- 상품 상세의 sourceUrl로 해당 공식 상품 페이지에 접근할 수 있다.

| ID | 브랜드 | 상품명 | 공식 출처 |
| --- | --- | --- | --- |
| d1 | 토리든 | 다이브인 저분자 히알루론산 세럼 50ml | [상품 페이지](https://www.torriden.com/goods/goods_view.php?goodsNo=2268) |
| d2 | 토리든 | 다이브인 저분자 히알루론산 토너 300ml | [상품 페이지](https://www.torriden.com/goods/goods_view.php?goodsNo=2269) |
| d3 | 토리든 | 다이브인 저분자 히알루론산 크림 80ml (+스킨부스터 30ml) | [상품 페이지](https://www.torriden.com/goods/goods_view.php?goodsNo=2274) |
| d4 | 토리든 | 다이브인 무기자차 마일드 선크림 60ml | [상품 페이지](https://www.torriden.com/goods/goods_view.php?goodsNo=136) |
| d5 | 토리든 | 다이브인 저분자 히알루론산 멀티패드 80매 | [상품 페이지](https://www.torriden.com/goods/goods_view.php?goodsNo=92) |
| d6 | 코스알엑스 | 어드밴스드 더 비타민 씨 23 세럼 | [상품 페이지](https://www.cosrx.co.kr/product/detail.html?product_no=900) |
| d7 | 코스알엑스 | 더 세라마이드 스킨 베리어 모이스처라이저 | [상품 페이지](https://www.cosrx.co.kr/product/detail.html?product_no=898) |
| d8 | 코스알엑스 | 더 레티놀 0.3 크림 | [상품 페이지](https://www.cosrx.co.kr/product/detail.html?product_no=897) |
| d9 | 코스알엑스 | 더 비타민씨 13 세럼 | [상품 페이지](https://www.cosrx.co.kr/product/detail.html?product_no=896) |
| d10 | 코스알엑스 | 더 레티놀 0.1 크림 | [상품 페이지](https://www.cosrx.co.kr/product/detail.html?product_no=895) |
| d11 | 코스알엑스 | 더 레티놀 0.5 오일 | [상품 페이지](https://www.cosrx.co.kr/product/detail.html?product_no=894) |
| d12 | 롬앤 | 더 쥬시 래스팅 틴트 | [상품 페이지](https://www.romand.co.kr/product/detail.html?product_no=958) |
| d13 | 아로마티카 | 로즈마리 스칼프 스케일링 샴푸 180ML | [상품 페이지](https://aromatica.co.kr/product/detail.html?product_no=1408) |
| d14 | 아로마티카 | 로즈마리 스칼프 스케일링 샴푸 바 135G | [상품 페이지](https://aromatica.co.kr/product/detail.html?product_no=1303) |
| d15 | 락앤락 | 메트로 머그 | [상품 페이지](https://www.locknlock.com/kor/product/beverage/on-the-table/metro-mug) |
| d16 | 락앤락 | 메트로 내열유리 머그 & 저그 | [상품 페이지](https://www.locknlock.com/kor/product/beverage/on-the-table/metro-glass) |
| d17 | 오설록 | 세작 80g | [상품 페이지](https://www.osulloc.com/kr/ko/shop/item/teashop/16359) |
| d18 | 오설록 | 세작 40g | [상품 페이지](https://www.osulloc.com/kr/ko/shop/item/teashop/16643) |
| d19 | 오설록 | 제주 순수 녹차 | [상품 페이지](https://www.osulloc.com/kr/ko/shop/item/teashop/5661) |
| d20 | 오설록 | 세작 10입 | [상품 페이지](https://www.osulloc.com/kr/ko/shop/item/teashop/21928) |
| d21 | 오설록 | 제주 호지차 | [상품 페이지](https://www.osulloc.com/kr/ko/shop/item/teashop/22024) |
| d22 | 로지텍 | Pebble Mouse 2 M350s 무선 마우스 | [상품 페이지](https://www.logitech.com/ko-kr/shop/p/pebble-2-m350s-wireless-mouse) |

## 생성 이미지

내장 image_gen 도구를 사용했다. API 키 또는 외부 이미지 생성 CLI는 사용하지 않았다. 최종 적용 파일은 모두 작업 폴더 안에 저장했다.

- 배너: app/public/mall/hero-members.webp, hero-members-mobile.webp
- 카테고리: app/public/mall/categories/{skincare,makeup,body-hair,living,kitchen,food-tea,digital,suncare}.webp
- 카테고리 8종은 투명 배경 원본 시트를 셀 단위로 분리하고 256×256 WebP로 최적화했다. 상품 자체 사진은 실제 브랜드 자료를 사용한다.

### 배너에 사용한 최종 프롬프트

Use case: ads-marketing. Create one premium photorealistic editorial still life photograph for the hero of IZ:BEAU SELLER:DA, a Korean members-only lifestyle shopping mall. Landscape composition 3:2, objects primarily in the right two thirds so the left third is airy. A carefully art-directed sculptural arrangement of unbranded beauty and everyday lifestyle essentials: one tall frosted pale blue skincare bottle, a short white jar with cobalt blue lid, transparent serum bottle, pale blush pink tumbler, folded soft white cotton, clear glass sphere and a subtle fresh green branch. On low round matte white and pale pink pedestals against a seamless ice blue studio background. Strong authentic glass refraction, beautiful soft directional daylight, long gentle shadows, high-end department store campaign photography. Palette cobalt #0050C8, blush #FFD2D7, white, very light icy blue. Chic and restrained, tangible material textures, generous negative space, realistic high-end studio photography. No text, no letters, no logos, no watermarks, no people, no packaging claims. This is a general lifestyle campaign image, not a specific branded product photo.

### 카테고리에 사용한 최종 프롬프트

Create a production-ready transparent PNG icon sprite sheet for IZ:BEAU SELLER:DA, a premium Korean private shopping mall. Exactly EIGHT icons in a perfectly regular 4-column by 2-row grid on a transparent canvas, no grid lines, no tile background. Canvas wide 2:1 aspect ratio. Each icon is centered in its equal cell, generous padding, every icon fits comfortably inside central 62% of its cell, no overlap between cells. Style: elegant minimal flat vector-like icon illustration with smooth rounded monoline cobalt blue #0050C8 outlines of identical weight, soft blush pink #FFD2D7 accent fills, pale ice blue fills and sparse pure white fills. Friendly refined contemporary Korean commerce brand icon system. Completely flat 2D, beautifully clear at 64px, not photos, not realistic, no heavy gradients, no shadows, no 3D, no platform, no badges, no frames. Exact reading-order subjects: top-left skincare glass serum dropper bottle with a single small water droplet; top-second makeup lipstick with cap beside it; top-third body and hair shampoo pump bottle with a simple small comb; top-right living and home a compact lounge chair with a pink cushion. Bottom-left kitchen and tumbler a reusable travel mug with a lid; bottom-second food and tea a simple ceramic tea cup with a small tea leaf; bottom-third digital appliances a pair of minimalist wireless over-ear headphones; bottom-right sun care a sunscreen squeeze tube with a small sun. Shapes must be materially different and instantly recognizable, consistent composition scale and rounded strokes in all eight. No words, no letters, no numbers, no brand names, no logos, no watermark. Transparent background throughout, retain clean anti-aliased edges.

## 검증 및 한계

- PC Chrome과 iPhone 16(393×852) 화면에서 메인·카테고리·상품 상세·옵션 시트·장바구니를 확인.
- 상품 카드 장바구니 담기와 카트 수량 표시, 카테고리 진열, 모바일 옵션 시트 열기 확인.
- HTTP: /mall, 상품 목록·카테고리·검색·가격순·신상품순·상세 2종·장바구니·코드 등록·결제 화면 200.
- /mall/my, /admin/mall, /seller/mall의 비로그인 접근은 로그인 페이지로 307.
- 장바구니 상품 조회 API 200(예시 3개), 비회원 주문 생성 API 401.
- 기존 prisma/seed.ts를 제외한 애플리케이션·API·관리자·검사 스크립트 TypeScript 검사 통과. 전체 tsc에는 기존 seed.ts의 @prisma/client 가져오기와 과거 공동구매 스키마 관련 오류가 남아 있어 해당 시드는 변경하지 않았다.
- 이번 작업은 디자인·미리보기 검증이며 운영 DB 스키마 반영, 시드 실행, 실결제·취소, DB 통합 시뮬레이션 및 프로덕션 빌드는 실행하지 않았다.

## 다음 작업 시 주의

코드·화면·기능 변경은 이즈뷰-컨셉으로-변경 브랜치에서 이어간다. 운영 DB 준비·PG 연동·독립 도메인 등 기존 미완료 운영 작업은 docs/MALL.md를 따른다.

## 추가 요청: 폐쇄몰 브랜드 로고

폐쇄몰의 헤더·푸터 로고를 IZ:BEAU / BRAND:DA(이즈뷰 브랜드다)로 변경했다. 기존 이즈뷰 심벌·핑크 기호·블루 DA를 유지하고 BRAND 글자는 벡터 경로로 제작했다. 윗줄과 아랫줄의 왼쪽 시작점도 맞췄다. 몰의 화면 명칭·접근성 이름·페이지 제목을 브랜드다 몰로 정리했다. 몰 외부의 이즈뷰셀러다 로고와 셀러 코드·초대·결제·정산 규칙은 그대로 유지했다.

- 전용 컴포넌트: app/src/components/mall/MallLogo.tsx
- 로고 자산: app/public/mall/logo-brandda-light.svg, logo-brandda-dark.svg


## 추가 요청: 문의 접수 및 관리자 처리

- 오른쪽 하단에 라이브·문의하기를 세로 배치했다. PC에서는 문의 패널, 모바일에서는 하단 시트를 사용한다.
- 문의 유형 선택, 주문번호, 개인정보 동의, 접수번호 복사, 문의 내역·답변 확인을 제공한다. 계정 문의는 로그인 사용자에게만, 비회원 문의는 현재 기기에 저장한 비밀 접수 토큰으로만 조회한다. 서버에는 토큰 해시만 보관한다.
- 최고 관리자 문의하기에 `폐쇄몰 문의` 탭을 추가했다. 상태 변경·답변·검색을 제공하고 사이드바에 신규 문의 수를 반영한다. 기존 일반 문의와 구분한다.
- 기존 JSON 문의함 저장 구조를 유지하며 잠금·임시 파일 교체로 동시 접수 손실을 방지한다. 읽기 전용 미리보기는 별도 .izbeau-preview 문의함을 사용한다. 메일 발송을 수행하거나 발송했다고 표시하지 않는다.

## 추가 요청: 셀러다 자체 송출 라이브

- /mall/live에 라이브 허브를 구성했다. platform=IVS, status=LIVE이며 활성 계정인 셀러의 자체 송출만 노출한다. 외부 플랫폼 방송이나 가짜 방송을 섞지 않는다. 송출 키·RTMP 주소 등 비공개 필드는 조회·직렬화하지 않는다.
- PC는 큰 플레이어·셀러/상품 정보·방송 카드 구성과 좌우 화살표·키보드 전환을 제공한다. 네이버 쇼핑라이브의 진행 중 라이브/탐색 구성을 참고하되 앱의 블루·핑크 톤을 적용했다. 참고: https://help.naver.com/service/21349/contents/14553?lang=ko&osType=COMMONOS
- 모바일은 세로 스크롤 스냅으로 방송을 넘기며 활성 방송 플레이어만 재생한다. 방송이 2개 이상일 때 첫 진입 안내 `위로 올려 보세요`를 표시한다.
- 기존 /live/[code]/watch에도 from=mall 진입 시 PC 좌우 전환·모바일 세로 제스처·안내 오버레이를 연결했다. 채팅·상품 구매 화면을 유지한다.
- 목록은 15초마다 갱신하며 기존 IVS 플레이어를 재사용한다. 미리보기에서는 시청자 수 갱신 API를 호출하지 않는다. 방송이 없으면 대기 화면을 표시한다.

## 최종 검증 및 보관 상태

- app/scripts/mall-tests/mall-ui-regression.cjs: 43개 검증 통과. 문의 입력·동의·권한, 비회원 토큰, 관리자 답변, 병렬 저장, IVS 전용 조회·비공개 필드 제외, 좌우 순환·세로 제스처, 방송 카드 및 빈 상태를 검증했다. 테스트 자료는 app/tmp/mall-ui에만 저장한다.
- 최종 앱 TypeScript 검사 통과(기존 prisma/seed.ts 오류 제외). git diff --check 통과.
- 최종 HTTP 확인: /mall, /mall/live, /mall/products/d12, /live/mall-ui-check/watch?from=mall 200. /api/mall/live 200이며 readonlyPreview=true, 현재 진행 중 방송 0개. 비회원 문의 조회 401, 관리자 문의 조회 403, 관리자 문의 화면은 로그인으로 307. 잘못된 문의 요청은 400.
- 실제 방송이 없는 시점이므로 실제 송출 영상의 방송 간 전환은 실행하지 못했다. 테스트 데이터 기반 컴포넌트·전환 로직 검증을 수행했다.
- 기존 메인·상품·장바구니 UI는 PC/모바일 Chrome에서 확인했다. 문의·라이브를 추가한 뒤 브라우저 자동제어가 현재 URL을 판별하지 못해 안전 검사에서 중단되었다. 이후 추가 화면은 코드·HTTP·컴포넌트 검증으로 확인했으며 브라우저 자동제어를 재시도하거나 우회하지 않았다.
- 운영 DB 변경·시드·실결제·실제 문의 접수·외부 메시지 전송은 수행하지 않았다.
- 최종 사용자 지시에 따라 커밋·스테이징·푸시를 하지 않았다. 이즈뷰-컨셉으로-변경 브랜치에서 Claude 작업 이후의 변경 파일을 작업 트리에 보관한다. 기존 HEAD: e9a52b670dc2ce199e08208445ce5752cd86588c.


## 2026-11-21 추가 요청 및 최종 점검

- 상단 메뉴: 홈 → 전체 상품 → 에디터 추천 → 신상품 → 브랜드 셀렉션 → 크루 혜택 → 라이브 → 라이브 셀러. 상단의 카테고리 항목을 제거하고 별도 카테고리 서랍은 유지했다.
- /mall/sellers: 실제 승인·활성 셀러 목록, 검색, 전체·기타 포함 12개 카테고리(PC 2줄/모바일 3줄). 카드 보기는 모바일 2개·PC 5개, 리스트 보기는 프로필·정보·이동 버튼이 정렬된 가로 행으로 제공한다.
- 프로필: 직접 등록한 shopLogo / User.avatar / User.image 중 실제 사진을 우선한다. 기본 이미지·미등록·404 등 로드 실패 시 30종 셀러 캐릭터를 ID 기반으로 다양하게 배정한다. 캐시된 404가 hydration 전에 발생한 경우도 naturalWidth 검사로 대응한다. 기존 업로드 주소와 DB 저장값은 변경하지 않았다.
- 자체 송출 상태: platform=IVS, status=LIVE인 셀러만 필터와 ON AIR에 포함한다. 외부 플랫폼·수동 라이브·미리보기 예시 방송은 이 상태에 포함하지 않는다. 공개 전용 API /api/mall/sellers를 15초마다 갱신하며 서버 캐시 TTL은 5초이다.
- 셀러 선택은 기존 /live/[code] 라이브 커머스 채널로 연결한다. 진행 방송·예정 방송·기존 채널 순으로 연결하고 첫 방송 미등록 시 준비 안내를 제공한다.
- 하단 라이브 셀러 아이콘을 lucide Podcast로 변경했다. 앱 공통의 둥근 선·stroke 1.6을 사용한다. Claude가 정리한 하단 메뉴 순서와 메인 카드 여백·마이페이지 예시·코드 회원 구매 제한을 보존했다.
- 기존 채널·시청 페이지·IVS 영상 로딩은 SellerdaLoader로 통일했다.
- 좋은 브랜드, 가까이 카드에는 토리든·롬앤·오설록 실사형 생성 연출컷을 적용했다. 각 960×640 WebP이며 총 약 139KB이다. 원본 비율을 유지해 제품 윗부분이 잘리지 않는다. 정확한 프롬프트·참조·원본·적용 경로: docs/MALL_BRAND_PHOTOS.md.
- 자동 회귀 검증: 문의·라이브 43개 + 셀러 탐색·프로필·메뉴·반응형·자체 송출·공개 API·브랜드·Claude 계산 및 예시 방송 운영 차단 82개, 총 125개 통과.
- 앱 TypeScript 검사 통과(기존 prisma/seed.ts 제외). git diff --check 통과. 운영 DB 쓰기·스키마 반영·시드·실결제·실제 문의 전송은 하지 않았다. 기존 DB 기반 시뮬레이션 79/88항목은 로컬 MySQL 테스트 DB가 없어 이번 실행에 포함하지 않았다.
- HTTP: /mall, /mall/sellers, /mall/live, /mall/products/d12, /mall/cart, /live/mall-ui-check 및 /watch 모두 200. 셀러 API 200(실제 셀러 14명, 실제 자체 송출 중 0명). 브랜드 이미지 3개 200. 비회원 /api/mall/me 401.
- 이번 화면 점검은 PC Chrome과 iPhone 16(393×852) 에뮬레이션에서 카드 5개/2개, 행 리스트, 12개 카테고리, 자체 송출 필터 0명 상태, 업로드 실패 시 캐릭터 표시, 하단 Podcast 아이콘과 브랜드 연출컷 3종을 확인했다. 이전 점검의 브라우저 URL 안전 검사 중단과 별도로 이번 점검은 정상 완료했다.
- 현재 실제 자체 송출 방송이 없어 실송출 재생·방송 간 이동 통합 확인은 수행하지 못했다. 테스트 방송 fixture로 렌더링·선택·상태 조건을 검증했다.
- Claude 작업 진행 중이라는 최종 사용자 설명에 따라 미완성 변경이 포함되지 않도록 커밋·푸시를 아직 하지 않았다. 작업 완료 여부에 대한 질문은 진행 중이며 완료 시 전체 변경을 전용 브랜치에 묶을 수 있도록 app/tmp/mall-ui/review-manifest.json에 현재 소스·자산 해시 목록을 보관한다.
- app/_to_delete/_sync_src.tgz는 동기화 임시 아카이브(약 66MB)로 소스·이미지 원본의 중복 파일이며 최종 커밋 대상에서 제외한다. 운영 .env, 인증값, 생성된 Prisma 클라이언트, 테스트 임시 자료도 기존 ignore 규칙대로 제외한다.


## 2026-11-21 Claude 완료 후 통합 커밋 검증

- 사용자가 Claude 작업 완료를 확인하고 전용 브랜치 커밋·푸시를 요청했다. 이전 커밋 대기 상태를 해제하고 Claude·Codex의 전체 최종 변경을 통합한다.
- 최종 추가 확인: /mall/lives 방송 모아보기, 회원별 라이브 진입 분기, 셀러 초대 알림톡·수신 동의 팔로워 선정·중복 전화번호 제거·24시간 제한·미리보기 차단, 쿠폰 링크의 간편 로그인 및 자동 연결, 알림톡 목적·템플릿 등록.
- 회귀 검증: 문의·라이브 43개 + 셀러·프로필·메뉴·반응형·계산·상태 API·브랜드·운영 예시 방송 차단 82개 + 최종 초대·라이브 진입 30개 = 155개 모두 통과.
- 앱 TypeScript 검사 통과(기존 prisma/seed.ts 제외), Prisma validate 및 git diff --check 통과.
- HTTP: /mall, /mall/lives, /mall/live, /mall/sellers, /mall/products/d12, /mall/join?code=CHECK, 셀러·라이브 API 200. 비로그인 셀러 초대 API GET/POST 403.
- 운영 DB 변경·시드·실결제·알림톡 발송은 실행하지 않았다. 초대 로직 검증은 모든 DB·발송 엔진을 모의 객체로 대체했다.
- 앱 소스·스키마/DDL·테스트·미리보기 영상·생성 이미지·운영 분리 견본/문서를 포함한다. _to_delete의 임시 동기화 압축파일 2개는 .gitignore로 제외하며 삭제하지 않는다. 실제 .env·개인 키·생성 클라이언트·임시 검증 자료는 기존 ignore대로 제외한다.
