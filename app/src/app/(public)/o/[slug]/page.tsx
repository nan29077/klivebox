import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * 주문서 짧은 주소.
 *
 *   klivebox.example/o/{셀러}  →  /shop/{셀러}/order
 *
 * MT 회신 문자에 넣는 링크는 글자 수가 곧 문자 요금이다.
 * /shop/{셀러}/order 는 46바이트, /o/{셀러} 는 30바이트로 한글 8자를 더 쓸 수 있다.
 * 화면은 만들지 않고 주문서 페이지로 넘기기만 한다.
 */
export default async function ShortOrderLinkPage({
  params,
}: {
  params: Promise<{ slug: string }> | { slug: string };
}) {
  const { slug } = await Promise.resolve(params);
  // ?from=sms : 방문 통계에서 "문자(주문서 링크)" 유입으로 잡기 위한 표시 (주문서 화면 동작과는 무관)
  redirect(`/shop/${encodeURIComponent(slug)}/order?from=sms`);
}
