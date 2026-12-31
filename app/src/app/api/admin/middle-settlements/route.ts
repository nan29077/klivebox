import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { transactionWithRetry } from "@/lib/txRetry";
import { getMiddleSettleDays } from "@/lib/settings";
import { loadPendingMiddleCommissions, sumBy } from "@/lib/commissionRules";

export const dynamic = "force-dynamic";

// PATCH: 파트너 정산 세금계산서 발급 처리
export async function PATCH(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  if (session.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "최고관리자만 접근 가능합니다." }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const { settlementId, invoiceNumber } = body as { settlementId?: string; invoiceNumber?: string };

  if (!settlementId) {
    return NextResponse.json({ error: "settlementId가 필요합니다." }, { status: 400 });
  }

  await (prisma as any).middleAdminSettlement.update({
    where: { id: settlementId },
    data: {
      invoiceStatus: "ISSUED",
      invoiceIssuedAt: new Date(),
      ...(invoiceNumber ? { invoiceNumber } : {}),
    },
  });

  return NextResponse.json({ success: true, message: "세금계산서가 발급 처리되었습니다." });
}

// GET: 파트너별 미지급 마진 집계
export async function GET() {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  if (session.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "최고관리자만 접근 가능합니다." }, { status: 403 });
  }

  const middleAdmins = await prisma.middleAdminProfile.findMany({
    select: { id: true, name: true },
    orderBy: { createdAt: "desc" },
  });

  // 정산 가능 = 결제완료·취소 아님·취소 진행 중 아님·결제일+영업일 N일(파트너 정산 주기) 경과
  // 정산 대기 = 결제완료지만 아직 정산일 전이거나 취소 진행 중
  const settleDays = await getMiddleSettleDays();
  const { releasable, waiting } = await loadPendingMiddleCommissions(prisma, settleDays);
  const by = (rows: any[]) => {
    const m = new Map<string, any[]>();
    for (const r of rows) m.set(r.middleAdminId, [...(m.get(r.middleAdminId) ?? []), r]);
    return m;
  };
  const relMap = by(releasable);
  const waitMap = by(waiting);

  const result = middleAdmins.map((m) => {
    const rel = relMap.get(m.id) ?? [];
    const wait = waitMap.get(m.id) ?? [];
    return {
      middleAdminId: m.id,
      name: m.name,
      pendingCount: rel.length,
      pendingOrderAmount: sumBy(rel, "orderAmount"),
      pendingMarginAmount: sumBy(rel, "marginAmount"),
      waitingCount: wait.length,
      waitingMarginAmount: sumBy(wait, "marginAmount"),
    };
  });

  return NextResponse.json({ middleAdmins: result });
}

// POST: 특정 파트너의 PENDING 마진을 묶어 정산(MiddleAdminSettlement) 생성 + 지급 처리
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  if (session.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "최고관리자만 접근 가능합니다." }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const { middleAdminId, periodStart, periodEnd } = body as {
    middleAdminId?: string;
    periodStart?: string;
    periodEnd?: string;
  };

  if (!middleAdminId) {
    return NextResponse.json({ error: "middleAdminId가 필요합니다." }, { status: 400 });
  }

  // 정산 가능한 마진만 묶는다 (결제완료 + 취소 아님 + 정산일 경과, 취소 차감분은 항상 포함)
  const settleDays = await getMiddleSettleDays();
  const { releasable } = await loadPendingMiddleCommissions(prisma, settleDays, middleAdminId);
  const startAt = periodStart ? new Date(periodStart) : null;
  const endAt = periodEnd ? new Date(periodEnd) : null;
  const commissions = releasable.filter(
    (c: any) => (!startAt || c.createdAt >= startAt) && (!endAt || c.createdAt <= endAt),
  );
  if (commissions.length === 0) {
    return NextResponse.json({ error: "지금 지급할 수 있는 마진이 없습니다. (정산일 전이거나 취소된 주문)" }, { status: 400 });
  }

  const totalSales = commissions.reduce((acc, c) => acc + Number(c.orderAmount), 0);
  const marginAmount = commissions.reduce((acc, c) => acc + Number(c.marginAmount), 0);
  const now = new Date();
  if (marginAmount <= 0) {
    return NextResponse.json(
      { error: "취소 차감액이 지급할 마진보다 많아 지금은 지급할 금액이 없습니다. 다음 적립 후 함께 정산됩니다." },
      { status: 400 },
    );
  }

  const dates = commissions.map((c) => c.createdAt.getTime());
  const resolvedStart = periodStart ? new Date(periodStart) : new Date(Math.min(...dates));
  const resolvedEnd = periodEnd ? new Date(periodEnd) : new Date(Math.max(...dates));

  // 같은 파트너 · 같은 기간으로 이미 만들어진 정산이 있으면 중복 생성하지 않는다
  // (버튼 연타 등으로 같은 정산이 두 번 생기는 것을 막는다)
  const duplicated = await (prisma as any).middleAdminSettlement.findFirst({
    where: {
      middleAdminId,
      periodStart: resolvedStart,
      periodEnd: resolvedEnd,
    },
    select: { id: true },
  });
  if (duplicated) {
    return NextResponse.json(
      { error: "해당 기간의 정산이 이미 생성되어 있습니다.", settlementId: duplicated.id },
      { status: 409 },
    );
  }

  // 정산 생성과 마진 상태 변경은 하나의 트랜잭션으로 묶는다.
  // (중간에 실패하면 정산만 남고 마진이 PENDING 으로 남아 이중 지급될 수 있다)
  const settlement = await transactionWithRetry(prisma, async (tx) => {
    const created = await (tx as any).middleAdminSettlement.create({
      data: {
        middleAdminId,
        periodStart: resolvedStart,
        periodEnd: resolvedEnd,
        totalSales,
        marginAmount,
        settlementAmount: marginAmount,
        status: "PAID",
        paidAt: now,
      },
    });

    const paid = await tx.middleAdminCommission.updateMany({
      // 조회 시점 이후 이미 PAID 로 바뀐 건은 건드리지 않는다 (동시 요청 방어)
      where: { id: { in: commissions.map((c) => c.id) }, status: "PENDING" },
      data: { status: "PAID" },
    });
    // 두 화면에서 동시에 눌러 그 사이 일부가 지급됐으면 이 정산은 통째로 되돌린다(이중 지급 방지, 2026-12-31)
    if (paid.count !== commissions.length) throw new Error("CONCURRENT");

    return created;
  }).catch((e) => {
    if (e?.message === "CONCURRENT") return null;
    throw e;
  });
  if (!settlement) {
    return NextResponse.json({ error: "방금 다른 화면에서 정산이 처리됐어요. 새로고침한 뒤 확인해 주세요." }, { status: 409 });
  }

  return NextResponse.json({ success: true, settlement });
}
