// 공식 브랜드 자료를 사용한 화면 미리보기. 운영 DB에 저장하지 않는다.
import catalog from "./demo-catalog.json";
import type {
  MallBannerView,
  MallCategoryView,
  MallExhibitionView,
  MallProductView,
} from "./types";
export const DEMO_CATEGORIES: MallCategoryView[] = [
  {
    id: "c-skin",
    parentId: null,
    name: "스킨케어",
    imageUrl: "/mall/categories/skincare.webp",
  },
  {
    id: "c-make",
    parentId: null,
    name: "메이크업",
    imageUrl: "/mall/categories/makeup.webp",
  },
  {
    id: "c-body",
    parentId: null,
    name: "바디·헤어",
    imageUrl: "/mall/categories/body-hair.webp",
  },
  {
    id: "c-life",
    parentId: null,
    name: "리빙·생활",
    imageUrl: "/mall/categories/living.webp",
  },
  {
    id: "c-kitchen",
    parentId: null,
    name: "주방·텀블러",
    imageUrl: "/mall/categories/kitchen.webp",
  },
  {
    id: "c-food",
    parentId: null,
    name: "푸드·티",
    imageUrl: "/mall/categories/food-tea.webp",
  },
  {
    id: "c-digital",
    parentId: null,
    name: "디지털·가전",
    imageUrl: "/mall/categories/digital.webp",
  },
  {
    id: "c-sun",
    parentId: null,
    name: "선케어",
    imageUrl: "/mall/categories/suncare.webp",
  },
  { id: "c-skin-toner", parentId: "c-skin", name: "토너·패드", imageUrl: null },
  { id: "c-skin-serum", parentId: "c-skin", name: "세럼·앰플", imageUrl: null },
  { id: "c-skin-cream", parentId: "c-skin", name: "크림·보습", imageUrl: null },
];
/** 예시 상품용 쿠팡·네이버 최저가(실제 가격 아님 — sample 표시로 화면에 '예시'가 붙는다) */
function demoMarket(listPrice: number): MallProductView["market"] {
  if (!(listPrice > 0)) return null;
  const r = (x: number) => Math.round(x / 100) * 100;
  const at = "2026-11-24T00:00:00.000Z";
  const coupang = { price: r(listPrice * 1.18), url: null, title: null, source: "SAMPLE", checkedAt: at };
  const naver = { price: r(listPrice * 1.12), url: null, title: null, mallName: null, source: "SAMPLE", checkedAt: at };
  return { coupang, naver, lowest: Math.min(coupang.price, naver.price), sample: true };
}
export const DEMO_PRODUCTS: MallProductView[] = catalog.map((p, i) => ({
  id: p.id,
  brandName: p.brandName,
  name: p.name,
  listPrice: p.listPrice,
  categoryId: p.categoryId,
  thumbnail: p.thumbnail,
  images: [p.thumbnail],
  shippingFee: 0,
  soldOut: false,
  options:
    p.id === "d12"
      ? [
          { label: "03 베어 그레이프", extraPrice: 0 },
          { label: "09 멀드 피치", extraPrice: 0 },
        ]
      : [],
  description:
    p.name +
    "\n\n실제 브랜드 상품으로 구성한 쇼핑 미리보기입니다. 표시 가격과 옵션은 화면 확인용 예시이며 이 상품으로 실제 주문은 진행되지 않습니다.",
  preview: true,
  sourceUrl: p.sourceUrl,
  createdAt: new Date(Date.UTC(2026, 10, 20, 0, 0, i)).toISOString(),
  // 예시 상품에는 예시 최저가를 붙인다(2026-11-24 대표 결정) — 화면에 '예시'로 표시되고, 오픈 때 예시 상품과 함께 지운다
  market: demoMarket(p.listPrice),
}));
const pick = (ids: string[]) =>
  ids
    .map((id) => DEMO_PRODUCTS.find((p) => p.id === id))
    .filter((p): p is MallProductView => !!p);
export const DEMO_BANNERS: MallBannerView[] = [
  {
    id: "b1",
    position: "MAIN",
    title: "일상에 좋은 선택,\n크루에게 더 특별하게.",
    subtitle: "뷰티부터 라이프스타일까지\n우리만의 취향을 채우는 프라이빗 쇼핑",
    imageUrl: "/mall/hero-members.webp",
    mobileImageUrl: "/mall/hero-members-mobile.webp",
    linkUrl: "/mall/products",
  },
  {
    id: "b2",
    position: "MAIN",
    title: "촉촉하게 채우는\n나만의 뷰티 루틴.",
    subtitle:
      "매일 손이 가는 스킨케어를\nK 브랜드몰 브랜드 셀렉션에서 만나보세요.",
    imageUrl: "/mall/hero-members.webp",
    mobileImageUrl: "/mall/hero-members-mobile.webp",
    linkUrl: "/mall/products?cat=c-skin",
  },
  {
    id: "b3",
    position: "MAIN",
    title: "좋은 취향을 나누면\n혜택도 함께 쌓여요.",
    subtitle: "나의 초대 코드로 시작하는\n크루만의 특별한 쇼핑",
    imageUrl: "/mall/hero-members.webp",
    mobileImageUrl: "/mall/hero-members-mobile.webp",
    linkUrl: "/mall/join",
  },
];
export const DEMO_EXHIBITIONS: MallExhibitionView[] = [
  {
    id: "e1",
    title: "지금 눈여겨볼 에디터 픽",
    subtitle: "뷰티부터 일상까지, K 브랜드몰이 고른 좋은 선택",
    bannerUrl: null,
    products: pick(["d1", "d12", "d13", "d15", "d22"]),
  },
  {
    id: "e2",
    title: "오늘부터, 나를 위한 수분 루틴",
    subtitle: "계절이 바뀌어도 편안하게 채우는 스킨케어",
    bannerUrl: null,
    products: pick(["d3", "d2", "d7", "d5", "d4"]),
  },
];
