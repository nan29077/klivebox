// 폐쇄몰 화면용 직렬화 타입(서버 → 클라이언트)
import type { MallEntry } from "./pricing";

export type MallOptionView = {
  label: string;
  extraPrice: number;
  soldOut?: boolean;
};

export type MallProductView = {
  id: string;
  name: string;
  brandName: string | null;
  thumbnail: string | null;
  images: string[];
  description: string | null;
  options: MallOptionView[];
  listPrice: number;
  shippingFee: number;
  soldOut: boolean;
  categoryId: string | null;
  createdAt: string;
  /** 화면 확인용 상품 여부. 운영 DB 상품에는 설정하지 않는다. */
  preview?: boolean;
  sourceUrl?: string;
  /** 쿠팡·네이버 최저가(상품가, 조회 날짜 포함) — 2026-11-23 */
  market?: MallMarketView | null;
};

export type MallMarketSide = { price: number; url: string | null; title: string | null; mallName?: string | null; source: string | null; checkedAt: string | null; /** 일괄 조회 후 관리자 확인 대기(관리자 화면에만) */ pending?: boolean };
export type MallMarketView = { coupang: MallMarketSide | null; naver: MallMarketSide | null; lowest: number | null; /** 로컬 미리보기 전용 예시 값(운영에서는 절대 없음) */ sample?: boolean };

export type MallCategoryView = {
  id: string;
  parentId: string | null;
  name: string;
  imageUrl: string | null;
};

export type MallBannerView = {
  id: string;
  position: string;
  title: string;
  subtitle: string | null;
  imageUrl: string;
  mobileImageUrl: string | null;
  linkUrl: string | null;
};

export type MallExhibitionView = {
  id: string;
  title: string;
  subtitle: string | null;
  bannerUrl: string | null;
  products: MallProductView[];
};

export type MallMemberView = {
  userId: string;
  entryType: MallEntry;
  captainShopName: string | null;
  inviteCode: string;
  pointBalance: number;
  discountRate: number;
  joinedAt: string;
};
