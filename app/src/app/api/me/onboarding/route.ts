// 구매 회원 가입 단계 상태 (2026-11-28, K 라이브 박스)
// GET → { loggedIn, role, isAgency, needsSeller, mySeller, canChangeAt, canChangeNow }
//  - needsSeller: 구매 회원(에이전시 계정 제외)인데 메인 셀러(구독)가 없으면 true → 셀러 선택 화면(/welcome)으로 보낸다
//  - 구독 표가 아직 없거나(SQL 실행 전) 읽기 전용 미리보기면 강제하지 않는다(가입·구매 흐름이 막히지 않게)
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getMySubscription, subscriptionReady } from "@/lib/subscription";
import { isAgencyAccount } from "@/lib/agencyAccount";
import { isReadonlyPreview } from "@/lib/izbeau/readonly";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await auth();
    const user = session?.user as { id?: string; role?: string; isImpersonating?: boolean } | undefined;
    if (!user?.id) return NextResponse.json({ loggedIn: false, needsSeller: false });
    const role = user.role ?? "BUYER";
    if (role !== "BUYER") return NextResponse.json({ loggedIn: true, role, isAgency: false, needsSeller: false });
    const agency = await isAgencyAccount(user.id).catch(() => false);
    if (agency) return NextResponse.json({ loggedIn: true, role, isAgency: true, needsSeller: false });
    const ready = await subscriptionReady(prisma);
    const mine = ready ? await getMySubscription(prisma, user.id).catch(() => null) : null;
    const shop = mine ? await prisma.sellerProfile.findUnique({ where: { id: mine.sellerId }, select: { id: true, shopName: true, slug: true } }) : null;
    // 배송지 확인 화면 문구용 — 어떤 간편로그인으로 들어온 계정인지(카카오는 동의하면 배송지를 준다)
    const providers = await prisma.account.findMany({ where: { userId: user.id }, select: { provider: true } }).then((r) => r.map((x) => x.provider)).catch(() => [] as string[]);
    return NextResponse.json({
      loggedIn: true,
      role,
      isAgency: false,
      providers,
      ready,
      needsSeller: ready && !mine && !isReadonlyPreview() && !user.isImpersonating,
      mySeller: shop,
      canChangeAt: mine ? mine.canChangeAt.toISOString() : null,
      canChangeNow: !mine || mine.canChangeAt.getTime() <= Date.now(),
    });
  } catch (e) {
    console.error("[me/onboarding]", e);
    return NextResponse.json({ loggedIn: false, needsSeller: false });
  }
}
