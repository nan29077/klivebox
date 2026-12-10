export type MallSellerView = {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  mood: string;
  portrait: string | null;
  banner: string | null;
  followers: number;
  liveCode: string | null;
};
export type MallSellerFeed = {
  sellers: MallSellerView[];
  unavailable: boolean;
};
export const MALL_SELLER_CATEGORIES = [
  "스킨케어",
  "메이크업",
  "바디·헤어",
  "패션·잡화",
  "리빙·주방",
  "푸드·티",
  "디지털·가전",
  "건강·식품",
  "육아·반려",
  "스포츠·취미",
  "기타",
] as const;
export function mallSellerCategory(value: string) {
  const tests: [RegExp, string][] = [
    [/메이크|색조|립|코스메틱/, "메이크업"],
    [/바디|헤어|샴푸|향수/, "바디·헤어"],
    [/스킨|뷰티|피부|화장품|클렌징/, "스킨케어"],
    [/패션|의류|옷|잡화|주얼|악세|가방/, "패션·잡화"],
    [/디지털|가전|전자|기기|디바이스/, "디지털·가전"],
    [/건강|영양|비타민|이너|다이어트/, "건강·식품"],
    [/육아|유아|키즈|아동|반려|펫/, "육아·반려"],
    [/스포츠|운동|여행|레저|취미|캠핑/, "스포츠·취미"],
    [/푸드|식품|티|커피|음료|차|식료/, "푸드·티"],
    [/리빙|생활|주방|홈|가구|인테리어|텀블러/, "리빙·주방"],
  ];
  return tests.find(([pattern]) => pattern.test(value))?.[1] ?? "기타";
}
export function filterMallSellers(
  sellers: MallSellerView[],
  query: string,
  category: string,
  liveOnly: boolean,
) {
  const q = query.trim().toLocaleLowerCase("ko-KR");
  return sellers.filter(
    (s) =>
      (!liveOnly || !!s.liveCode) &&
      (!category || mallSellerCategory(s.category) === category) &&
      (!q ||
        [s.name, s.slug, s.description, s.category, s.mood]
          .join(" ")
          .toLocaleLowerCase("ko-KR")
          .includes(q)),
  );
}
export function sellerChannelHref(
  s: Pick<MallSellerView, "slug" | "liveCode">,
) {
  return s.liveCode
    ? "/live/" + encodeURIComponent(s.liveCode)
    : "/shop/" + encodeURIComponent(s.slug);
}
