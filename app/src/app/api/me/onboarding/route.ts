// 구매 회원 가입 단계 상태 (2026-11-28, K 라이브 박스)
// GET ?ref=셀러주소 → { loggedIn, role, isAgency, needsSeller, entrySeller, mySeller, canChangeAt, canChangeNow }
//  - needsSeller: 구매 회원(에이전시 계정 제외)인데 메인 셀러(구독)가 없으면 true → 셀러 선택 화면(/welcome)으로 보낸다
//  - entrySeller(2026-12-15): needsSeller 일 때, 셀러 링크로 들어온 셀러(?ref → 쿠키 klb_entry_seller 순) 중 구독할 수 있는 셀러.
//    있으면 /welcome 이 셀러 선택 없이 이 셀러로 자동 구독한다. 없으면 null(지금처럼 직접 고름)
//  - 구독 표가 아직 없거나(SQL 실행 전) 읽기 전용 미리보기면 강제하지 않는다(가입·구매 흐름이 막히지 않게)
import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getMySubscription, subscriptionReady } from "@/lib/subscription";
import { isAgencyAccount } from "@/lib/agencyAccount";
import { isReadonlyPreview } from "@/lib/hq/readonly";
import { ENTRY_SELLER_COOKIE, entryFromSlug } from "@/lib/entrySellerCookie";
import { resolveEntrySeller } from "@/lib/entrySeller";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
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
    const needsSeller = ready && !mine && !isReadonlyPreview() && !user.isImpersonating;
    let entrySeller: { id: string; shopName: string; slug: string } | null = null;
    if (needsSeller) {
      for (const v of [entryFromSlug(req.nextUrl.searchParams.get("ref")), req.cookies.get(ENTRY_SELLER_COOKIE)?.value ?? null]) {
        const s = v ? await resolveEntrySeller(v).catch(() => null) : null;
        if (s) {
          entrySeller = { id: s.id, shopName: s.shopName, slug: s.slug };
          break;
        }
      }
    }
    return NextResponse.json({
      loggedIn: true,
      role,
      isAgency: false,
      providers,
      ready,
      needsSeller,
      entrySeller,
      mySeller: shop,
      canChangeAt: mine ? mine.canChangeAt.toISOString() : null,
      canChangeNow: !mine || mine.canChangeAt.getTime() <= Date.now(),
    });
  } catch (e) {
    console.error("[me/onboarding]", e);
    return NextResponse.json({ loggedIn: false, needsSeller: false });
  }
}
