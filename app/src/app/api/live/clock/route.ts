// 송출용 시계와 측정 화면이 같은 기준 시각을 쓰게 한다. 로그인이나 방송 정보는 필요 없다.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ time: Date.now() }, { headers: { "Cache-Control": "no-store" } });
}
