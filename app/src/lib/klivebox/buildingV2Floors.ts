import type { SiteImage } from "./siteImagery";

type Floor = {
  id: string; number: string; label: string; title: string; lead: string; image: SiteImage;
  actor?: "presenter" | "packer" | "advisor";
  actions: readonly { href: string; label: string }[];
  features: readonly [string, string][];
};
export const buildingV2Floors = [
  { id: "roof", number: "RF", label: "셀러 시작하기", title: "나만의 작은 상점을 열어요",
    lead: "라이브 방송으로 상품을 소개하거나, 내 공동구매 몰을 꾸며 취향이 맞는 고객을 만날 수 있어요.", image: "roof-party",
    actions: [{href:"/auth/register?for=business&role=SELLER",label:"셀러로 가입하기"},{href:"/auth/login?for=business",label:"셀러 로그인"}],
    features: [["판매 방식 고르기","라이브 커머스 또는 공동구매 중 원하는 판매 방식으로 가입해요."],["상품과 화면 준비","본사 상품을 살펴보고, 방송에 소개할 상품이나 분양몰에 진열할 상품을 정해요."],["한곳에서 운영","주문부터 배송과 정산까지 셀러 대시보드에서 확인해요."]] },
  { id: "seller-support", number: "7F", label: "입점·상담", title: "첫 판매를 함께 준비하는 층",
    lead: "셀러 가입부터 상품 선택, 방송과 분양몰 운영까지 필요한 안내를 확인하세요.", image: "packing", actor: "advisor",
    actions: [{href:"/partners/seller",label:"셀러 입점 안내"},{href:"/support/contact",label:"고객지원과 문의"}],
    features: [["입점 준비","운영 채널과 소개할 상품 카테고리를 정리해 주세요."],["등록과 승인","계정을 신청하고 승인되면 역할에 해당하는 메뉴가 열려요."],["운영 문의","상품·주문·서비스 이용 중 궁금한 사항은 고객지원 메뉴에서 확인해요."]] },
  { id: "coupon", number: "6F", label: "쿠폰 입장", title: "셀러의 초대장을 사용하는 층",
    lead: "셀러에게 받은 쿠폰 코드나 초대 링크로 입장하면 그 공동구매 몰의 회원 가격을 확인할 수 있어요.", image: "ticket",
    actions: [{href:"/group",label:"쿠폰 코드 입력"},{href:"/find-sellers/group",label:"공동구매 몰 둘러보기"}],
    features: [["코드 또는 링크 확인","셀러가 보낸 영문·숫자 코드를 미리 확인해 주세요."],["해당 몰로 입장","코드를 입력하면 발급한 셀러의 몰로 이동해요."],["주문과 배송","몰에 로그인해 주문하고 마이페이지에서 쿠폰과 배송 상태를 확인해요."]] },
  { id: "brand-mall", number: "5F", label: "K 브랜드몰", title: "본사가 고른 상품이 모이는 쇼룸",
    lead: "뷰티, 푸드, 리빙 등 본사가 등록한 상품을 둘러보고 셀러의 초대 코드로 회원가를 확인하세요.", image: "brand-house",
    actions: [{href:"/mall",label:"K 브랜드몰 열기"},{href:"/mall/join",label:"브랜드몰 초대 코드 등록"}],
    features: [["신상품과 기획전","카테고리와 기획전에서 필요하거나 궁금한 상품을 찾아요."],["초대 회원가","브랜드몰에 등록한 셀러 코드에 따라 이용 가능한 회원가를 확인해요."],["구매 후 지원","브랜드몰 마이페이지에서 주문과 배송, 교환 문의를 확인할 수 있어요."]] },
  { id: "products", number: "4F", label: "상품 보기", title: "다음 방송과 공동구매를 채우는 상품",
    lead: "카테고리와 상품명으로 본사 쇼룸을 둘러보고, 관심 있는 상품의 상세 정보를 확인하세요.", image: "weekend",
    actions: [{href:"/products",label:"상품 카탈로그 열기"},{href:"/mall/products",label:"브랜드몰 전체 상품"}],
    features: [["카테고리 탐색","상품 목록에서 필요한 카테고리와 상품명을 찾아요."],["상품 상세 확인","상품 설명과 가격 정보를 둘러봐요."],["판매 준비","셀러는 권한이 있는 상품을 판매 화면에서 선택해 방송 또는 공동구매를 준비해요."]] },
  { id: "group-sellers", number: "3F", label: "공동구매 셀러", title: "같이 담는 즐거움이 있는 층",
    lead: "취향이 비슷한 셀러의 분양몰에서 지금 열려 있는 공동구매를 찾아보세요.", image: "group-lane", actor: "packer",
    actions: [{href:"/find-sellers/group",label:"공동구매 셀러 찾기"},{href:"/group",label:"쿠폰으로 입장"}],
    features: [["취향이 닮은 몰","셀러가 직접 고른 상품과 몰마다 다른 소개를 확인해요."],["함께 쓰는 판매 수량","공동구매의 남은 수량과 마감 시간을 상품에서 확인해요."],["할인과 주문","셀러의 초대 링크나 쿠폰을 등록해 공동구매가를 확인하고 주문해요."]] },
  { id: "live-sellers", number: "2F", label: "라이브 셀러", title: "방송 불빛이 켜지는 층",
    lead: "라이브 방송 중인 셀러를 찾아 바로 시청하고, 관심 있는 셀러의 샵도 둘러보세요.", image: "live-room", actor: "presenter",
    actions: [{href:"/find-sellers/live",label:"라이브 셀러 찾기"},{href:"/live",label:"라이브 방송 둘러보기"}],
    features: [["지금 방송 중","라이브 표시가 있는 셀러는 시청 화면으로 바로 연결돼요."],["셀러 샵 살펴보기","방송이 끝난 뒤에도 셀러의 상품과 소개를 확인할 수 있어요."],["방송 속 상품","라이브 진행 중 소개하는 상품을 화면에서 찾아 주문할 수 있어요."]] },
  { id: "about", number: "1F", label: "K 라이브 박스 소개", title: "라이브와 공동구매가 만나는 작은 상점",
    lead: "K 라이브 박스는 라이브 커머스 셀러와 공동구매 셀러가 상품을 고르고 판매를 준비하는 플랫폼입니다.", image: "showrooms",
    actions: [{href:"/site-preview",label:"서비스 전체 소개"},{href:"/about",label:"K 라이브 박스 알아보기"}],
    features: [["라이브 커머스","셀러가 방송으로 상품을 소개하고 자신의 고객과 만나요."],["공동구매","셀러가 분양몰을 꾸미고 쿠폰이나 공유 링크로 고객을 초대해요."],["본사 쇼룸","본사가 등록한 상품을 여러 판매 채널에서 살펴볼 수 있어요."]] },
] satisfies readonly Floor[];
