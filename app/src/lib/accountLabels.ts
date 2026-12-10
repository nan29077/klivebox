// 서비스별 명칭 (K 라이브 박스 ↔ K 라이브 박스는 이 파일만 다르다)
// 2026-11-23 소속 구조: 총판(구 노드) / 파트너(K 라이브 박스: 중간관리자) / 바이어(K 라이브 박스: 브랜드사)
export const DISTRIBUTOR_LABEL = "총판"; // K 라이브 박스: 총판
export const MIDDLE_LABEL = "파트너"; // 인플루언서 협회·MCN — K 라이브 박스: 중간관리자
export const PARTNER_LABEL = MIDDLE_LABEL;
export const BRAND_LABEL = "바이어"; // 브랜드사 — K 라이브 박스: 브랜드사
export const MALL_NAME = "K 브랜드몰"; // K 라이브 박스: 바이브릭스
export const SELLER_SERVICE_NAME = "K 라이브 박스"; // K 라이브 박스: K 라이브 박스
// 코드 없이 구매자로 가입하려 할 때 안내 (2026-11-22 확정 문구)
export const INVITE_ONLY_MESSAGE = `${MALL_NAME}는 초대받은 회원만 이용할 수 있어요. 셀러에게 받은 쿠폰·추천 링크로 가입해 주세요.`;
// 2026-11-23 셀러를 따르는 회원 명칭 — K 라이브 박스: 크루 / K 라이브 박스: 팬 (기능은 같고 이름만 다르다)
export const CREW_LABEL = "크루"; // K 라이브 박스: 팬
// 2026-11-23 브랜드사(바이어) 계정 사용 여부 — K 라이브 박스·K 브랜드몰은 본사가 상품을 직접(또는 API로) 등록하므로 끈다
export const BRAND_ACCOUNTS_ENABLED = false; // K 라이브 박스: true
export const CREW_IGA = "크루가"; // 조사 포함(K 라이브 박스: 팬이)
export const CREW_RO = "크루로"; // K 라이브 박스: 팬으로
// ── 2026-11-24 회의 반영(K 라이브 박스·K 브랜드몰 + 바이브릭스 몰 공통) ──
// 에이전시: 로그인 없는 꼬리표 계정. 최고관리자가 등록하고, 셀러가 가입 때 에이전시 코드를 넣으면 소속이 된다.
export const AGENCY_LABEL = "에이전시";
// 2026-11-28 K 라이브 박스: 구매 회원 호칭 — 메인 '구매자로 시작하기'·구매자 전용 로그인/회원가입·테스트 버튼 등. 바꾸려면 여기 한 곳만 고치면 된다
export const BUYER_LABEL = "구매자";
// 셀러로 시작하기(셀러·파트너·에이전시) 묶음 이름
export const BUSINESS_GROUP_LABEL = `셀러·${MIDDLE_LABEL}·${AGENCY_LABEL}`;
/** 에이전시 방식 사용(총판·파트너 차등 수수료 대신) — 몰 소속 구조·가입·수익 배분에 적용 */
export const AGENCY_MODE = true;
/** 인플루언서도 '셀러'로 부른다(직업군은 관리자만 본다) — 호칭·가입 화면용 */
export const SELLER_UNIFIED = true;
/**
 * 몰에서 가입한 셀러가 본 사이트(K 라이브 박스) 셀러로 활동하려면 따로 '셀러 승인 신청 → 최고관리자 승인'이 필요하다(2026-11-24 확인).
 * false = 승인 단계 있음(현재 규칙). 승인 전에는 본 사이트에서 로그인할 수 없고, 몰 셀러 대시보드만 쓴다.
 */
export const SELLER_NO_APPROVAL = false;
/** 본 사이트(K 라이브 박스) 총판 메뉴 숨김 — K 라이브 박스 본 사이트는 그대로 */
export const HIDE_MAIN_DISTRIBUTOR = true; // K 라이브 박스: false
/** 파트너(MCN·창고지기) 계정 사용 — 2026-11-26 K 라이브 박스는 파트너를 다시 쓴다(총판은 계속 숨김). 자기 상품 등록, 소속 셀러에게만 노출 */
export const PARTNER_ENABLED = true;
/** 파트너가 등록한 상품은 그 파트너 소속 셀러에게만 보이고 판매된다(K 라이브 박스). K 라이브 박스 폴더에는 이 설정이 없다(=기존 동작) */
export const PARTNER_PRODUCTS_PRIVATE = true;
// K 라이브 박스: 셀러 수수료(5% + 부가세)는 모든 상품에서 구매자가 결제한 상품 금액(할인 뒤, 배송비 제외) 기준 (2026-11-28)
// K 라이브 박스: false — 공급가 상품은 (판매가 − 공급가) × 수수료(기존 방식)
export const SELLER_FEE_ON_PAID_AMOUNT = true;
/** 에이전시 수수료에 본 사이트(라이브 판매) 매출도 넣는지 — K 라이브 박스는 바이브릭스 몰 매출만 */
export const AGENCY_MAIN_CHANNEL = true; // K 라이브 박스: false
/** 본 사이트에서 가입한 셀러에게도 에이전시 꼬리표(가입 코드·관리자 지정)를 붙일 수 있는지 (2026-11-25)
 *  수수료 계산 범위는 AGENCY_MAIN_CHANNEL 이 정한다(꼬리표만 붙이고 본 사이트 매출은 빼는 것도 가능) */
export const AGENCY_MAIN_TAG = true; // K 라이브 박스 모두
/** 본사 공급 수수료(본사 → K 라이브 박스, 카테고리별) 화면 사용 */
export const IZBEAU_SUPPLY_FEE = true; // K 라이브 박스: false
/** 셀러 직업군(관리자만 봄) */
export const OCCUPATIONS = ["라이브 커머스 셀러", "공동구매 셀러", "인플루언서", "유통사 대표", "방판 대표", "기타"] as const;
// 2026-11-28 에이전시·파트너가 가입할 때 고르는 '하는 일' — '기타'를 고르면 직접 입력. 목록은 여기 한 곳만 바꾸면 된다.
export const ORG_OCCUPATIONS = ["아카데미", "MCN", "쇼룸", "기타"] as const;
