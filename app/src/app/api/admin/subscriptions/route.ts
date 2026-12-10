import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getMySubscription, subscribeSeller, subscriptionHistory, SubscriptionError } from "@/lib/subscription";

export const dynamic = "force-dynamic";

// 최고관리자 전용 — 회원의 구독(캡틴) 이력 조회 · 분쟁 대응용 캡틴 변경 (2026-11-23)
async function admin() {
  const s = await auth();
  return s?.user && (s.user as { role?: string }).role === "SUPER_ADMIN" ? s.user : null;
}

export async function GET(req: NextRequest) {
  if (!(await admin())) return NextResponse.json({ error: "권한이 없어요." }, { status: 403 });
  const userId = req.nextUrl.searchParams.get("userId") ?? "";
  if (!userId) return NextResponse.json({ error: "회원을 선택해 주세요." }, { status: 400 });
  const [cur, logs] = await Promise.all([getMySubscription(prisma, userId).catch(() => null), subscriptionHistory(prisma, userId)]);
  const ids = [...new Set([cur?.sellerId, ...logs.flatMap((l) => [l.fromSellerId, l.toSellerId])].filter(Boolean) as string[])];
  const shops = new Map(
    (await prisma.sellerProfile.findMany({ where: { id: { in: ids } }, select: { id: true, shopName: true } })).map((x) => [x.id, x.shopName]),
  );
  return NextResponse.json({
    current: cur ? { sellerId: cur.sellerId, shopName: shops.get(cur.sellerId) ?? "-", changedAt: cur.changedAt.toISOString(), canChangeAt: cur.canChangeAt.toISOString(), derived: cur.derived } : null,
    history: logs.map((l) => ({
      id: l.id,
      from: l.fromSellerId ? shops.get(l.fromSellerId) ?? "-" : null,
      to: shops.get(l.toSellerId) ?? "-",
      source: l.source,
      createdAt: l.createdAt.toISOString(),
    })),
  });
}

// POST { userId, sellerSlug | sellerId } — 관리자가 캡틴(구독 셀러)을 바꾼다(30일 제한 없음, 다음 주문부터)
export async function POST(req: NextRequest) {
  const me = await admin();
  if (!me) return NextResponse.json({ error: "권한이 없어요." }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const userId = String(b.userId ?? "");
  const key = String(b.sellerId ?? b.sellerSlug ?? "").trim();
  if (!userId || !key) return NextResponse.json({ error: "회원과 셀러를 입력해 주세요." }, { status: 400 });
  const seller = await prisma.sellerProfile.findFirst({ where: { OR: [{ id: key }, { slug: key }, { shopName: key }] }, select: { id: true } });
  if (!seller) return NextResponse.json({ error: "셀러를 찾을 수 없어요. 셀러샵 주소(slug)나 샵 이름을 정확히 입력해 주세요." }, { status: 404 });
  try {
    const r = await subscribeSeller(prisma, { userId, sellerId: seller.id, force: true, source: "ADMIN", actorUserId: (me as { id?: string }).id ?? null });
    return NextResponse.json({ ok: true, ...r, canChangeAt: r.canChangeAt.toISOString() });
  } catch (e) {
    if (e instanceof SubscriptionError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "바꾸지 못했어요." }, { status: 500 });
  }
}
