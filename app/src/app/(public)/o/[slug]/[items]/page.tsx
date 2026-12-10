import { redirect } from "next/navigation";
import { parseMoLinkSegment } from "@/lib/moLink";

export const dynamic = "force-dynamic";

/**
 * 평생번호 구매링크 짧은 주소.
 *
 *   klivebox.example/o/{셀러}/3       →  /shop/{셀러}/order?mo=3       (3번 상품 1개)
 *   klivebox.example/o/{셀러}/3x2-5   →  /shop/{셀러}/order?mo=3x2-5   (3번 2개 + 5번 1개)
 *
 * 시청자가 "3번" 이라고 문자를 보내면 이 주소가 회신된다. 문자 요금이 글자 수로 갈리므로
 * 주소를 최대한 짧게 두고, 화면은 만들지 않고 주문서 페이지로 넘기기만 한다.
 * 조각을 못 읽으면(이상한 주소) 그냥 빈 주문서로 보낸다.
 */
export default async function MoPurchaseLinkPage({
  params,
}: {
  params: Promise<{ slug: string; items: string }> | { slug: string; items: string };
}) {
  const { slug, items } = await Promise.resolve(params);
  const parsed = parseMoLinkSegment(items);
  const base = `/shop/${encodeURIComponent(slug)}/order`;
  redirect(parsed.length > 0 ? `${base}?mo=${encodeURIComponent(items)}` : base);
}
