import { LayoutGrid } from "lucide-react";
import type { MallCategoryView } from "@/lib/mall/types";
const ARTWORK = [
  { match: /스킨|토너|세럼|앰플|크림|클렌징/, file: "skincare" },
  { match: /메이크|색조|립|베이스/, file: "makeup" },
  { match: /바디|헤어|샴푸|향수/, file: "body-hair" },
  { match: /주방|텀블러|컵|키친/, file: "kitchen" },
  { match: /푸드|식품|건강|이너뷰티|차|티|커피/, file: "food-tea" },
  { match: /디지털|가전|디바이스|전자/, file: "digital" },
  { match: /선케어|선크림|자외선/, file: "suncare" },
  { match: /리빙|생활|홈|인테리어/, file: "living" },
];
export function mallCategoryArtwork(name: string) {
  const art = ARTWORK.find((x) => x.match.test(name));
  return art ? "/mall/categories/" + art.file + ".webp" : null;
}
/** 카테고리용 생성형 일러스트. 실제 상품 사진과 별도로 관리한다. */
export default function MallCategoryIcon({
  category,
}: {
  category: Pick<MallCategoryView, "name">;
}) {
  const src = mallCategoryArtwork(category.name);
  return src ? (
    <img src={src} alt="" width={160} height={160} loading="lazy" />
  ) : (
    <LayoutGrid aria-hidden="true" strokeWidth={1.6} />
  );
}
