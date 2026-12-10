import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getOverlayStyle } from "@/lib/gameSettings";
import GameOverlayClient from "@/components/shared/GameOverlayClient";

export const dynamic = "force-dynamic";

// OBS/프리즘 브라우저 소스용 게임 오버레이 (투명 배경, 독립 렌더링)
//
// 방송 화면은 정답·키워드·확률을 그대로 보여줘야 하는데, OBS 브라우저 소스는
// 로그인 세션을 실을 수 없다. 그래서 셀러가 복사해 붙여넣는 주소에 열쇠(?k=)를
// 담고, 그 열쇠를 게임 상태 조회에 그대로 넘긴다.
// 열쇠가 없으면(옛 주소) 화면은 뜨지만 정답 자리는 비어 보인다 — 새 주소를
// 다시 복사해 넣으면 원래대로 돌아온다.
export default async function GameOverlayPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }> | { id: string };
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await Promise.resolve(params);
  const game = await prisma.game.findUnique({ where: { id }, select: { id: true, type: true } });
  if (!game) notFound();

  const sp = (await Promise.resolve(searchParams)) ?? {};
  const rawKey = Array.isArray(sp.k) ? sp.k[0] : sp.k;
  const overlayKey = typeof rawKey === "string" && rawKey ? rawKey : null;

  // 최고관리자가 설정한 게임 타입별 오버레이 스타일 (기본 classic)
  const overlayStyle = await getOverlayStyle(game.type);

  return <GameOverlayClient gameId={id} overlayStyle={overlayStyle} overlayKey={overlayKey} />;
}
