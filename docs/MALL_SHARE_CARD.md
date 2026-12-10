# 브랜드다 폐쇄몰 공유 카드

내장 image_gen 도구로 기존 브랜드다 로고를 참조해 전용 실사형 공유 카드를 생성했다. 별도 API 키나 외부 생성 CLI는 사용하지 않았다.

- 적용 이미지: app/public/mall/share/brandda-20261121.jpg
- 최종 크기: 1200×630, RGB JPEG. 원본을 보존하고 공유용으로 최적화했다.
- 생성 원본: C:/Users/Jeon/.codex/generated_images/01a1f60c-ee01-7142-b2f7-2da7845b7d6e/exec-0c79f701-ed24-4cb2-aed7-e09585e94021.png
- 참조 로고: app/tmp/mall-ui/brandda-logo.png (기존 BRAND:DA 로고의 래스터 렌더)
- 슬로건: 좋은 취향을, 함께 나누다.
- 보조 문구: 뷰티부터 일상까지, 크루만의 특별한 쇼핑

## 적용 방식

폐쇄몰 레이아웃의 generateMetadata에서 전용 Open Graph·Twitter 메타데이터를 제공한다. 로컬/터널에서는 요청한 공개 호스트를, 운영에서는 유효한 NEXT_PUBLIC_APP_URL·AUTH_URL·NEXTAUTH_URL 설정을 우선 사용한다. 이미지 주소는 절대 URL이다. 초대 코드·상품 링크가 몰 홈으로 바뀌지 않도록 og:url을 홈으로 고정하지 않고 부모의 홈 canonical을 해제한다. noindex/nofollow 정책은 유지한다. 로그인 정보·회원 할인율·개인 주문정보는 공유 메타데이터에 사용하지 않는다.

## 참고

- [카카오 스크랩 메시지·Open Graph 안내](https://developers.kakao.com/docs/ko/message-template/common)
- [카카오 미리보기 캐시 안내](https://developers.kakao.com/docs/ko/message-template/faq)
- [Next.js 14 메타데이터 상속](https://nextjs.org/docs/14/app/building-your-application/optimizing/metadata)

실제 카카오 대화방으로 메시지는 전송하지 않는다. 이전 카드가 캐시된 링크는 공개 서버 반영 후 카카오 개발자 도구의 공유 캐시 초기화가 필요할 수 있다.

## 최종 생성 프롬프트

Use case: ads-marketing.
Asset type: finished premium Korean social sharing card for IZ:BEAU BRAND:DA, the private members-only lifestyle shopping mall.
The attached transparent logo is a LOGO REFERENCE, not a background. Reproduce its two-line IZ:BEAU / BRAND:DA lockup accurately with the blue letters, blush pink small accent marks, and matching left alignment. Do not change BRAND into SELLER.
Create a polished complete landscape editorial advertisement with carefully typeset Korean typography and photographic objects. Wide 1.91:1 social card composition. If output canvas is 3:2, treat the central horizontal band from 11% to 89% canvas height as the final 1.91:1 crop: keep ALL logo, text and objects completely within that band with generous safe margins.
Layout: a very pale ice-blue to warm-white seamless studio scene with ample negative space; left 54% has logo near its upper left and an elegant bold Korean headline below; right 46% shows a high-end photorealistic still life of unbranded daily beauty and lifestyle essentials. Arrange a frosted ice-blue skincare pump bottle with cobalt cap, a small blush-pink cream jar, an ivory ceramic cup, a clear glass sphere and one fresh green tea leaf on restrained matte white and pale blush low pedestals. All complete objects comfortably inside the safe area. Soft natural directional daylight, realistic refraction and rich material textures, refined soft shadows, uncluttered luxury department-store art direction.
Brand palette cobalt blue #0050C8, blush pink #FFD2D7, very pale ice blue, clean white, dark navy #14223C. No black background.
Exact Korean headline, two lines, spelled exactly:
"좋은 취향을,"
"함께 나누다."
Use very crisp, confident contemporary Korean sans-serif typography, dark navy with the second line in cobalt blue, clear and legible at chat thumbnail size.
Small supporting line directly below headline, spelled exactly:
"뷰티부터 일상까지, 크루만의 특별한 쇼핑"
Small quiet eyebrow above headline:
"MEMBERS ONLY SELECT SHOP"
No other text. No discount numbers, no made-up brand product labels, no watermark, no borders, no mock phone, no chat UI, no people. This is the finished card image itself, not a screenshot of a card. Carefully balanced premium brand campaign, simple enough to remain beautiful when reduced.

## 검증 결과 (2026-11-21)

- 최종 JPEG를 육안으로 확인했다. 로고·한글 슬로건·보조 문구에 잘림이 없고 블루·핑크 톤과 실사 오브제를 확인했다. 1200×630, 116,720바이트다.
- 공유 주소·기본 포트·프록시·운영 주소 설정·부적절한 URL 처리·서버 헤더 연결 단위 검증 30개 통과.
- 로컬 개발 서버의 /mall, /mall/editors, /mall/brands, /mall/sellers, /mall/products/d1, /mall/join?code=SHARE_CHECK에서 전용 OG 이미지·제목·Twitter 카드·검색 제외를 확인했다. 초대 링크의 코드 보존, 이미지 비회원 HTTP 200 및 image/jpeg 응답, 외부 터널 헤더 적용, 셀러다 기존 공유 이미지 유지까지 합계 85개 점검 통과.
- 앱 TypeScript 검사 오류 0개. 기존 prisma/seed.ts 문제를 검사 대상에서 제외했고 운영 DB 명령은 실행하지 않았다. git diff --check 통과.
- 실제 카카오톡 대화방의 미리보기 표시는 별도로 확인하지 않았다. 공개 주소에 코드·이미지가 반영되어야 외부 서비스가 새 카드를 수집할 수 있다.
- 작업 시작 전에 있던 홈 회원 할인 문구와 CSS 변경은 그대로 보존했다. 이번 공유 카드 작업에 대한 커밋·푸시는 실행하지 않았다.
