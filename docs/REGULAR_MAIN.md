# 일반형 메인

최고 관리자 계정에서 **사이트 관리 → 메인 콘셉트 관리 → 일반형**을 선택한다. 시안을 고른 뒤 PC와 모바일 미리보기에서 메뉴를 확인하고 **메인 콘셉트 적용**을 누른다. 기존 스크롤형과 두 건물형도 같은 화면에서 다시 선택할 수 있다.

- 설정은 기존 `klivebox.mainConcept`의 `layout`과 `regular`에 저장한다. 새 테이블이나 데이터 이관은 필요 없다.
- 건물형 버전 2의 1층부터 루프탑까지 8개 메뉴와 안내, 검색, FAQ 데이터를 공유한다. 일반형은 `/building-tour/[floor]`에서 표시한다. 명시적인 건물형 `design` 링크는 기존 디자인을 유지한다.
- 미리보기는 최고 관리자만 열 수 있다. 미리보기 안에서 소개 페이지와 셀러 검색을 오갈 때 선택한 시안을 유지한다. 회원가입, 실제 몰, 상품, 방송 등은 기존 서비스로 연결된다.
- 일반형 시안의 이미지는 `app/public/klivebox/regular/{id}/`에 있다. 각 폴더에 PC용 about, 모바일용 portrait, 관리용 thumb와 아래 메뉴 이미지 8개를 WebP로 저장한다.
- 전용 로컬 개발 서버에서 `node --env-file=.env scripts/check-regular.cjs --quick`으로 첫 시안의 미리보기만 검사한다. 기본 실행은 전체 시안을 검사하고 네온 시티로 일시 변경해 비로그인 화면을 검증한 다음 기존 설정을 복원한다. `--screenshots`를 붙이면 app/tmp에 화면을 기록한다.

## 생성 이미지 제작 기록

내장 이미지 생성 도구로 콘셉트마다 대표 사진과 장면 시트를 한 장씩 생성했다. 대표 사진에서 인물과 제품을 중심으로 모바일용 구도를 따로 추출했다. 장면 시트는 왼쪽 위부터 행 순서로 live-sellers, group-sellers, products, brand-mall, coupon, seller-support, roof, 미사용, studio에 대응한다. 각 장면의 테두리를 제외하고 분리했다. 아래 공통 프롬프트의 {scene}에 시안별 문구를 넣었다.

### 대표 사진

Use case: ads-marketing, realistic high-end editorial photography for Korean LIVE COMMERCE and GROUP BUYING platform. Create ONE stunning 16:9 widescreen full bleed cinematic campaign photograph. {scene} Candid mid-broadcast smiling expression, clear face, natural anatomy. Show the streaming setup: smartphone on a tabletop tripod and glowing circular ring light clearly visible beside the presenter on the RIGHT. Medium-wide shot. Strict art direction: keep the presenter centered at 65% from left with face near 32% from top, products at chest level. Leave entire LEFT 42 percent as calm negative space of softly defocused studio wall for future copy. Contemporary authentic Korean live commerce editorial, layered depth, tactile details. No collage. No typography, labels, UI, logos, watermarks, flowers or decorative foliage.

### 장면 시트

Use case: ads-marketing, realistic high-end editorial photography for Korean LIVE COMMERCE and GROUP BUYING platform. Create ONE precise 3 by 3 photographic contact sheet, landscape 3:2 overall, highest resolution. 9 equal landscape rectangular panels edge to edge. No gaps, borders or dividers. Each tile is a DIFFERENT full-bleed shot in this same setting and palette with Korean adults at work. Character and product reference for the whole series: {scene} Top row left to right: 1. presenter streaming product demo to smartphone on tripod next to a ring light, 2. two happy coworkers grouping orders with shopping bags and several cardboard boxes, 3. closeup product selection still life on counter. Middle row: 4. wide view of boutique showroom with curated products on shelves, 5. closeup of hands holding a blank gift coupon ticket with perforations and envelope, 6. smiling support rep wearing a headset at laptop. Bottom row: 7. new seller packing their first parcel at desk, 8. close up of wrapping paper and ribbon, 9. two hosts talking in a creative live commerce studio. Center subjects within each tile, varied angles. No typography, labels, UI, logos, watermarks, flowers or decorative foliage.

### 시안별 문구

#### spring

Spring Blossom: luminous blush pink and ivory lifestyle studio, airy morning window light. Korean woman in a pink cardigan enthusiastically presenting a pastel skincare bottle to her streaming phone. Pink and ivory beauty samples on counter.

#### ocean

Summer Ocean: bright poolside blue and white striped coastal resort pop-up studio, turquoise sea. Korean male host in a sky blue camp shirt demonstrating a small portable fan to his streaming phone. Summer goods on counter.

#### autumn

Autumn Mood: warm amber light streaming into a walnut kitchen studio. Korean woman in a rust apron holding a ceramic pour-over kettle and explaining it to the camera. Matching coffee tools on counter.

#### snow

Winter Snow: pearl white and pale blue alpine concept studio, snowy city outside. Korean woman with bob cut in blue sweater holding up folded luxury knitwear to her streaming phone, cashmere scarves on counter.

#### noir

Black Luxury: cinematic black marble fragrance atelier, gold rim lights, low key. Elegant Korean man in black suit showing a sculptural amber perfume bottle to his streaming phone. Brass and black perfume display.

#### white

Minimal White: white gallery with crisp diagonal shadows and frosted acrylic, minimal design magazine aesthetic. Stylish Korean woman in white shirt with tied hair testing white over-ear headphones and talking to her phone camera. White tech accessories on counter.

#### green

Natural Green: sage green sunlit organic grocer, wood and linen, vegetable crates. Korean woman in olive apron showing fresh produce from a group-buy box to her phone camera, oranges and vegetables on counter.

#### neon

Neon City: futuristic ultraviolet and cyan lighting, Seoul skyline at night, live streaming studio. Young adult Korean male host in purple streetwear demonstrating a portable Bluetooth speaker to his phone camera. Tech gadgets on counter.

#### pop

Pop Trend: tangerine orange set, hot pink and cobalt playful sculptural props, punchy street style photography. Young adult Korean woman host in a sporty yellow jacket holding up a colorful sneaker and presenting it to streaming phone. Colorful sneakers on counter.

#### navy

Modern Premium: elegant navy showroom overlooking skyscrapers at blue hour, champagne brass details. Professional Korean woman in navy blazer presenting a tan luxury leather handbag to her streaming phone. Leather accessories on counter.
