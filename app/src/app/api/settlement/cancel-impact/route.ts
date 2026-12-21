import { NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { estimateCancelImpact, type CancelImpactKind } from "@/lib/cancelImpactServer";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

/**
 * 취소·부분취소 확인창용 미리보기 — 이 취소가 확정되면 셀러 출금(정산)이 어떻게 되는지.
 * 상태를 바꾸지 않는 조회 전용 API 다. 취소를 막지 않으며, 화면은 안내 문구만 덧붙인다.
 *
 *   GET /api/settlement/cancel-impact?kind=ORDER|SOCIAL&id=<주문id>[&amount=<부분취소금액>]
 *
 * 권한: 셀러는 본인 주문만, 최고관리자는 전체.
 */
export async function GET(request: Request) {
  try {
    const session = await auth();
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    const role = (session.user as any).role as string;
    if (role !== "SELLER" && role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
    }

    const url = new URL(request.url);
    const kindRaw = String(url.searchParams.get("kind") || "").toUpperCase();
    const kind: CancelImpactKind | null = kindRaw === "ORDER" || kindRaw === "SOCIAL" ? kindRaw : null;
    const id = String(url.searchParams.get("id") || "").trim();
    const amountRaw = url.searchParams.get("amount");
    const amount = amountRaw != null && amountRaw !== "" ? Number(amountRaw) : null;
    if (!kind || !id || (amount != null && (!Number.isFinite(amount) || amount < 0))) {
      return NextResponse.json({ error: "요청이 올바르지 않습니다." }, { status: 400 });
    }

    const result = await estimateCancelImpact(kind, id, amount);
    if (!result) {
      return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
    }

    if (role === "SELLER") {
      const me = await prisma.sellerProfile.findUnique({
        where: { userId: session.user.id },
        select: { id: true },
      });
      if (!me || me.id !== result.sellerId) {
        return NextResponse.json({ error: "본인 주문만 조회할 수 있습니다." }, { status: 403 });
      }
      // 셀러에게는 관리자용 문구를 내려주지 않는다
      const { adminMessage: _omit, ...rest } = result;
      return NextResponse.json({ success: true, impact: rest, message: result.sellerMessage });
    }

    return NextResponse.json({ success: true, impact: result, message: result.adminMessage });
  } catch (e) {
    console.error("[cancel-impact]", (e as Error)?.message ?? e);
    return NextResponse.json({ error: "정산 영향 조회 중 오류가 발생했습니다." }, { status: 500 });
  }
}
