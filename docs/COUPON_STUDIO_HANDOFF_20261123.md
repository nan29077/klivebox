# 폐쇄몰 쿠폰 제작과 사용 추적 인수인계

2026년 11월 23일 Codex가 두 서비스에 쿠폰 디자인 10종, 수신자 전용 발급, 최고관리자의 초대·구매 추적을 구현했다. 수정만 완료했으며 커밋·푸시·main 병합·실서버 배포는 하지 않았다.

## 작업 폴더와 브랜치

| 서비스 | 폴더 | 전용 브랜치 |
| --- | --- | --- |
| 셀러다와 브랜드다 | E:/프로젝트/sellerbricks/app-izbeau | 이즈뷰-컨셉으로-변경 |
| 셀러브릭스와 바이브릭스 | E:/프로젝트/sellerbricks/app-sellerbricks-extra | 셀러브릭스-추가작업 |

이즈뷰 브랜치를 main에 병합하지 않는다. 후속 Git 작업은 사용자가 Claude에게 요청할 때 기존 규칙대로 진행한다. 두 작업 폴더 사이 파일을 덮어 복사하지 않는다.

## 화면과 사용 방법

셀러·인플루언서의 기존 폐쇄몰 쿠폰·코드 페이지에 ‘나만의 쿠폰 디자인’을 추가했다. 같은 SellerMallCodes를 사용하는 기존 바이어 화면에도 함께 표시된다. 기존 코드 생성·초대 알림톡·회원 관리 기능은 유지한다.

시안은 시그니처, 리본 기프트, 미니멀 티켓, 블룸 레터, 오빗 클럽, 아틀리에, 소프트 웨이브, 클래식 패스, 스파클 모먼트, 프라이빗 가든의 10종이다. 브랜드다는 블루 계열, 바이브릭스는 브라운·허니·아이보리 계열로 표시한다. SVG 코드로 그려 사용자 문구를 즉시 반영하며 외부 이미지 서비스가 필요 없다.

1. 시안 선택 후 제목·초대 메시지·하단 문구를 입력한다.
2. 사용 중인 본인 코드를 선택하고 받는 분 휴대폰 번호와 등록 기간을 지정한다.
3. ‘한 분 전용 쿠폰 발급하기’를 누른다. 할인율은 본사·셀러별 설정에서 읽으며 입력값으로 바꿀 수 없다.
4. 발급된 쿠폰을 1080×1440 PNG로 저장하거나 전용 링크를 복사해 직접 전달한다. 실제 알림톡·문자 자동 발송은 하지 않는다.
5. 미등록 쿠폰은 회수할 수 있다. 이미 등록한 회원의 혜택은 기존 회원가 관리에서 처리한다.

등록 기간은 1~30일이며 원본 코드의 종료일을 넘기지 않는다. 기존 활성 초대가 있는 동일 수신자에게는 중복 발급하지 않는다. 미리보기·읽기 전용 환경에서는 실제 발급·회수를 막고 시안만 확인할 수 있다.

## 타인 공유와 사용 제한

새 디자인 쿠폰은 반드시 MallPersonalInvite의 수신자 번호에 묶인 1회용 토큰을 사용한다. 이미지·QR·링크에 여러 명이 쓰는 원본 코드를 넣지 않는다. 공개 조회 응답에는 수신자 전화번호·사용자 계정 ID·원본 코드를 포함하지 않는다.

A가 받은 이미지를 B·C·D·E에게 전달하는 행위 자체를 기술적으로 막는 것은 아니다. 전달받은 다른 번호의 사용자가 실제 등록하는 것을 서버에서 차단한다. 기존 /api/mall/join은 요청 본문의 번호가 아니라 서버가 확인한 SMS·소셜 인증 번호를 사용한다. 번호 일치, 기존 회원 번호 중복, 1회 소진, 원본 코드 상태·수량 제한을 기존 트랜잭션에서 검사한다.

core.ts의 개인 초대 updateMany 한 곳에 expiresAt > 현재 시각 조건을 추가했다. 미리 확인한 뒤 회수되거나 만료된 쿠폰도 최종 소진 시점에 다시 막는다. 사용·회원 생성이 실패하면 토큰·선착순 인원도 함께 롤백된다.

기존 일반 코드는 여러 명이 가입하는 초대 코드이며 이번에 그 정책을 일괄 변경하지 않았다. 엄격한 수신자 지정은 새 디자인 쿠폰과 기존 1인 전용 초대에 적용된다. 이 쿠폰의 ‘1회’는 신규 회원 등록 횟수이며, 등록 후 회원 구매 혜택은 기존 정책을 따른다.

## 최고관리자 분석

폐쇄몰 관리에 ‘쿠폰·초대 분석’ 탭을 추가했다. 기존 기본 탭인 주문 화면은 유지한다.

- 발급·사용 이력: 디자인 쿠폰과 기존 개인 초대를 함께 조회한다. 발급 숍·발급자·계정 유형·수신 번호 일부·등록 회원·발급일·등록일·만료·상태·구매 성과를 표시한다.
- 원본 코드별 성과: 일반 코드의 가입 회원 수, 개인 초대 발급 수, 누적 코드 사용, 결제 건수와 매출을 조회한다.
- 구매 내역: 쿠폰·코드별 주문 번호, 상태, 결제 여부·금액을 페이지별로 확인한다.
- 발급자·숍·코드 검색, 등록 상태 필터, 20개 단위 페이지 이동, 현재 페이지 CSV 저장을 제공한다.
- 쿠폰 이미지 저장 요청과 링크 복사 횟수를 기록한다. 이는 앱에서 확인한 전달 준비 이력이며 앱 밖의 실제 전달 완료를 의미하지 않는다.
- 분석 API와 주문 상세는 최고관리자 인증을 먼저 검사한다. 셀러 발급·회수·준비 이력은 본인 코드·쿠폰으로 제한한다.

매출은 해당 발급자에게 귀속된 결제 완료 주문의 실결제액이며 배송비를 포함한다. 미결제·취소·반품 완료 주문은 매출에서 제외하고 취소·반품 금액은 따로 표시한다. 개인 초대 성과는 그 초대 등록 이후의 주문만 포함한다. 주문 상세에는 이력 확인을 위해 미결제·취소·반품도 표시한다. 상단 매출 지표와 CSV는 현재 페이지 범위임을 화면에 명시했다.

## 저장 구조와 운영 DB

새 테이블·컬럼·SQL·Prisma 스키마 변경은 없다.

- 기존 MallPersonalInvite: 수신자·발급자·원본 코드·만료·사용자·사용 시각.
- 기존 Setting의 mall.coupon.design.<초대ID>: 시안·문구·발급자 기록·이미지 저장 요청/링크 복사 집계와 최근 준비 이력.
- 기존 Setting의 mall.coupon.request.<셀러ID>.<요청ID>: 재시도 중복 발급 방지.
- 기존 MallMember·MallOrder: 코드 귀속과 매출·주문 추적.

발급은 Serializable 트랜잭션으로 처리하고 120비트 암호학적 랜덤 토큰을 쓴다. 응답을 못 받아 같은 요청을 다시 보내도 한 번만 발급한다. 본 기능은 운영 DB 명령·실제 계정 발급·외부 발송 없이 개발 및 검증했다. .env와 MALL_TEST_ACCOUNTS는 변경하지 않았다.

바이브릭스의 읽기 전용 확인 경로는 lib/mall/preview, 브랜드다는 lib/izbeau/readonly를 각각 사용한다. 계정 유형은 기존 getMallAccount 도우미를 재사용한다. 배포 전 기존 몰 테이블과 기존 계정 기능의 준비 상태, Prisma 클라이언트 생성 상태를 별도로 확인해야 한다.

## 변경 파일

두 폴더 각각 소스·테스트 16개와 문서 2개다. 정확한 경로와 해시는 COUPON_STUDIO_REVIEW_20261123.json의 files에 있다.

신규 파일 13개:

- app/src/lib/mall/coupon-design.ts
- app/src/lib/mall/coupon-studio.ts
- app/src/components/mall/SellerCouponStudio.tsx
- app/src/components/mall/CouponArtwork.tsx
- app/src/components/mall/CouponLanding.tsx
- app/src/components/mall/coupon-studio.css
- app/src/components/admin/mall/CouponAnalyticsTab.tsx
- app/src/components/admin/mall/CouponOrderDialog.tsx
- app/src/app/(mall)/mall/coupon/[token]/page.tsx
- app/src/app/api/seller/mall/coupon-studio/route.ts
- app/src/app/api/admin/mall/coupon-studio/route.ts
- app/src/app/api/mall/coupon/[token]/route.ts
- app/scripts/mall-tests/mall-coupon-studio-regression.cjs

기존 파일 3개는 작업 전 내용을 유지하면서 필요한 연결만 추가했다.

- app/src/components/mall/SellerMallCodes.tsx: 제작 컴포넌트 import와 표시 한 곳.
- app/src/components/admin/mall/MallAdmin.tsx: 분석 탭 import와 탭 한 개. 기본 주문 탭은 유지.
- app/src/lib/mall/core.ts: 개인 초대 최종 소진 조건에 유효기간 검사 한 곳.

## 검증

두 서비스 각각 새 쿠폰 시뮬레이션 107항목과 기존 회귀 검사 231항목, 합계 338항목이 통과했다. 최종 앱 타입 검사도 두 서비스 모두 오류 0개다. 타입 검사는 기존 seed 스크립트와 app/tmp 미리보기 복사본을 제외했다. 정확한 확인 시각·결과는 리뷰 JSON의 checks에 있다.

새 검사는 A의 쿠폰을 다른 번호로 등록, 사용 완료 후 B·C·D·E 재사용, 동시 1회 등록, 확인 후 소진 직전 만료, 회수, 중복 발급 재시도, 다른 셀러 접근, 중간 저장 실패 롤백, 공개 응답의 번호·원본 코드 비노출, CSV 수식 주입 방지, 미결제·취소·반품 및 다른 셀러 매출 제외, 최고관리자 권한을 실제 모듈로 검사한다. DB는 모의 객체이며 외부 발송은 호출하지 않는다.

Chrome PC 및 iPhone 16 크기 393×852 에뮬레이션에서 실제 컴포넌트를 가짜 데이터로 렌더링해 10종 선택, 문구 수정, 발급 완료, QR 표시, PNG 저장, 관리자 성과·탭 전환·주문 상세를 확인했다. 실제 휴대폰 기기의 SMS 인증·카카오톡 전달은 별도 확인 대상이다.

저장한 최종 PNG는 1080×1440이며 알파 채널 전체가 255인 불투명 이미지다. QR 주변 여백을 확보하고 사용자 문구를 SVG에서 이스케이프한다. 로컬 UI 점검 서버 3176·3177은 점검 후 종료했다.

재검증 명령은 각 작업 폴더의 app에서 실행한다.

```powershell
node scripts/mall-tests/mall-coupon-studio-regression.cjs
node scripts/mall-tests/mall-media-regression.cjs
node scripts/mall-tests/mall-ui-regression.cjs
node scripts/mall-tests/mall-seller-regression.cjs
node scripts/mall-tests/mall-final-regression.cjs
```

## Claude 병행 작업과 후속 확인

Claude가 동시에 변경한 계정·상품·정산·스키마 등은 덮어쓰지 않았다. 기존 SellerMallCodes와 MallAdmin은 추가한 import·컴포넌트·탭을 제거하면 작업 전 내용과 일치한다. core.ts에는 위 개인 초대 최종 조건 한 곳만 Codex가 보강했으며 Claude의 추가 변경도 그대로 유지했다. 작업 중 기존 파일의 후속 변경이 관찰됐으므로 리뷰 JSON의 concurrentChanges와 현재 git diff를 대조해야 한다.

이번 변경에 새 SQL이 없다는 사실을 Claude의 다른 스키마·SQL 작업에 적용해서는 안 된다. 다른 작업의 DB 변경은 별도 검토 대상이며, 이 인수인계만으로 실행하지 않는다.

Claude는 자신의 작업과 이번 18개 경로를 누락 없이 검토하되, 최종 통합본의 검사도 다시 진행한다. 커밋·푸시·배포는 사용자의 후속 요청에 따르며 각 전용 브랜치를 유지한다. .env·node_modules·app/tmp·원본 다운로드·로컬 PNG는 커밋하지 않는다. 충돌이나 잠금 문제가 있으면 기존 사용자 규칙대로 멈추고 보고한다.
