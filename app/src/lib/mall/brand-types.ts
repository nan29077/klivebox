export type MallBrandSummaryView = {
  name: string;
  slug: string;
  productCount: number;
  minPrice: number;
  thumbnails: string[];
  campaign: string | null;
  categoryIds: string[];
  latestAt: string;
};
