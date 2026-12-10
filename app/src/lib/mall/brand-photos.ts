/** 브랜드 발견 카드 전용 생성형 연출컷. 상품 상세의 실제 상품 사진은 별도로 유지한다. */
const CAMPAIGNS: Record<string, string> = {
  토리든: "/mall/brands/torriden.webp",
  롬앤: "/mall/brands/romand.webp",
  오설록: "/mall/brands/osulloc.webp",
};
export function mallBrandCampaign(brand: string) {
  return CAMPAIGNS[brand] ?? null;
}
