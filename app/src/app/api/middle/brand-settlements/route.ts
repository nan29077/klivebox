import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { transactionWithRetry } from "@/lib/txRetry";
import { brandSupplyTotals, settledSupplyTotals } from "@/lib/middleBrandSupply";

// ─── 공통: 파트너 인증 헬퍼 ───────────────────────
async function requireMiddleAdmin() {
  const session = await auth();
  if (session?.user?.role !== "MIDDLE_ADMIN")
    return { error: "권한이 없습니다.", status: 403 } as const;
  const middleAdminId = (session!.user as any).middleAdminId as string | undefined;
  if (!middleAdminId)
    return { error: "파트너 정보를 찾을 수 없습니다.", status: 404 } as const;
  return { middleAdminId } as const;
}

// ─── GET: 하위 브랜드별 정산 내역 + 미정산 주문 집계 ────
export async function GET() {
  const auth_result = await requireMiddleAdmin();
  if ("error" in auth_result)
    return NextResponse.json({ error: auth_result.error }, { status: auth_result.status });
  const { middleAdminId } = auth_result;

  // 소속 브랜드 목록
  const brands = await prisma.brandProfile.findMany({
    where: { middleAdminId },
    select: {
      id: true,
      brandName: true,
      bankName: true,
      accountNumber: true,
      accountHolder: true,
    },
  });
  const brandIds = brands.map((b) => b.id);

  // 브랜드별 누적 주문 공급가 집계
  const [brandSupplyMap, settledMap] = await Promise.all([
    brandSupplyTotals(prisma, middleAdminId, brandIds),
    settledSupplyTotals(prisma, brandIds),
  ]);

  // 기존 정산 내역 — raw SQL (Prisma 클라이언트가 middleAdminId 미인식)
  let rawSettlements: any[] = [];
  try {
    rawSettlements = await prisma.$queryRaw<any[]>`
      SELECT bs.id, bs.brandId, bs.periodLabel,
             bs.totalSupply, bs.totalSales, bs.orderCount,
             bs.isPaid, bs.memo, bs.paidAt,
             bs.invoiceStatus, bs.invoiceRequestedAt, bs.invoiceIssuedAt, bs.invoiceNumber,
             bs.createdAt,
             bp.brandName
      FROM brand_settlements bs
      JOIN brand_profiles bp ON bs.brandId = bp.id
      WHERE bs.middleAdminId = ${middleAdminId}
      ORDER BY bs.createdAt DESC
    `;
  } catch {
    rawSettlements = [];
  }

  // 브랜드별 이미 정산된 금액 합산
  const paidMap = new Map<string, number>();
  for (const s of rawSettlements) {
    if (s.isPaid) {
      paidMap.set(s.brandId, (paidMap.get(s.brandId) ?? 0) + Number(s.totalSupply));
    }
  }

  const brandPayouts = brands.map((b) => {
    const agg = brandSupplyMap.get(b.id) ?? { totalSales: 0, orderCount: 0, totalSupply: 0 };
    const paid = paidMap.get(b.id) ?? 0;
    return {
      ...b,
      totalSales: agg.totalSales,
      totalSupply: agg.totalSupply,
      orderCount: agg.orderCount,
      unpaidAmount: Math.max(0, agg.totalSupply - paid),
      paidAmount: paid,
      // 아직 정산을 만들지 않은 공급가 — [정산 생성] 창의 기본값이자 한도
      remainingAmount: Math.max(0, agg.totalSupply - (settledMap.get(b.id) ?? 0)),
    };
  });

  return NextResponse.json({
    brandPayouts,
    settlements: rawSettlements.map((s: any) => ({
      id: s.id,
      brandId: s.brandId,
      brandName: s.brandName ?? "",
      periodLabel: s.periodLabel,
      totalSupply: Number(s.totalSupply),
      totalSales: Number(s.totalSales),
      orderCount: Number(s.orderCount),
      isPaid: Boolean(s.isPaid),
      memo: s.memo ?? null,
      paidAt: s.paidAt ? new Date(s.paidAt).toISOString() : null,
      invoiceStatus: s.invoiceStatus ?? "NONE",
      invoiceRequestedAt: s.invoiceRequestedAt ? new Date(s.invoiceRequestedAt).toISOString() : null,
      invoiceIssuedAt: s.invoiceIssuedAt ? new Date(s.invoiceIssuedAt).toISOString() : null,
      invoiceNumber: s.invoiceNumber ?? null,
      createdAt: new Date(s.createdAt).toISOString(),
    })),
  });
}

// ─── POST: 브랜드 정산 레코드 생성 ─────────────────────
export async function POST(req: Request) {
  const auth_result = await requireMiddleAdmin();
  if ("error" in auth_result)
    return NextResponse.json({ error: auth_result.error }, { status: auth_result.status });
  const { middleAdminId } = auth_result;

  const body = await req.json().catch(() => null);
  const brandId = typeof body?.brandId === "string" ? body.brandId : "";
  const periodLabel = typeof body?.periodLabel === "string" ? body.periodLabel.trim().slice(0, 100) : "";
  if (!brandId || !periodLabel)
    return NextResponse.json({ error: "브랜드와 정산 기간을 입력해 주세요." }, { status: 400 });
  const totalSupply = Math.floor(Number(body.totalSupply));
  const totalSales = Math.floor(Number(body.totalSales ?? 0));
  const orderCount = Math.floor(Number(body.orderCount ?? 0));
  if (!Number.isFinite(totalSupply) || totalSupply <= 0)
    return NextResponse.json({ error: "공급가 합계를 1원 이상으로 입력해 주세요." }, { status: 400 });
  if (![totalSales, orderCount].every((n) => Number.isFinite(n) && n >= 0) || totalSales >= 1e10 || orderCount > 1e9)
    return NextResponse.json({ error: "매출액과 주문 수량을 확인해 주세요." }, { status: 400 });

  // 해당 브랜드가 이 파트너 소속인지 확인
  const brand = await prisma.brandProfile.findFirst({
    where: { id: brandId, middleAdminId },
    select: { id: true },
  });
  if (!brand) return NextResponse.json({ error: "브랜드를 찾을 수 없습니다." }, { status: 404 });

  // 실제로 팔린 공급가보다 많이 만들지 못하게, 브랜드 줄을 잠그고 남은 금액을 다시 계산한다(2026-12-31)
  return transactionWithRetry(prisma, async (tx) => {
    await tx.$queryRaw`SELECT id FROM brand_profiles WHERE id = ${brandId} FOR UPDATE`;
    const supply = (await brandSupplyTotals(tx, middleAdminId, [brandId])).get(brandId)?.totalSupply ?? 0;
    const remaining = Math.max(0, Math.floor(supply - ((await settledSupplyTotals(tx, [brandId])).get(brandId) ?? 0)));
    if (totalSupply > remaining)
      return NextResponse.json({ error: `정산할 수 있는 공급가는 ${remaining.toLocaleString("ko-KR")}원까지예요.` }, { status: 400 });
    const settlement = await tx.brandSettlement.create({
      data: {
        brandId, middleAdminId, periodLabel, totalSupply, totalSales, orderCount,
        memo: typeof body.memo === "string" && body.memo.trim() ? body.memo.trim() : null,
        isPaid: false,
      },
    });
    return NextResponse.json({ success: true, id: settlement.id, message: "정산이 생성되었습니다." });
  });
}

// ─── PATCH: 정산 상태 변경 (지급완료 처리 / 세금계산서 요청) ─
export async function PATCH(req: Request) {
  const auth_result = await requireMiddleAdmin();
  if ("error" in auth_result)
    return NextResponse.json({ error: auth_result.error }, { status: auth_result.status });
  const { middleAdminId } = auth_result;

  const { id, action, memo } = await req.json();
  if (!id || !action)
    return NextResponse.json({ error: "id, action이 필요합니다." }, { status: 400 });

  // 소유권 검증 — raw SQL (middleAdminId 컬럼 직접 접근)
  const rows = await prisma.$queryRaw<any[]>`
    SELECT id, isPaid, invoiceStatus, memo FROM brand_settlements
    WHERE id = ${id} AND middleAdminId = ${middleAdminId}
    LIMIT 1
  `;
  const existing = rows[0];
  if (!existing) return NextResponse.json({ error: "정산을 찾을 수 없습니다." }, { status: 404 });

  if (action === "markPaid") {
    await prisma.brandSettlement.update({
      where: { id },
      data: { isPaid: true, paidAt: new Date(), memo: memo || existing.memo },
    });
    return NextResponse.json({ success: true, message: "지급완료로 변경되었습니다." });
  }

  if (action === "requestInvoice") {
    if (existing.invoiceStatus !== "NONE")
      return NextResponse.json({ error: "이미 요청 또는 발급된 세금계산서입니다." }, { status: 400 });
    await prisma.brandSettlement.update({
      where: { id },
      data: { invoiceStatus: "REQUESTED", invoiceRequestedAt: new Date() },
    });
    return NextResponse.json({ success: true, message: "세금계산서 발급이 요청되었습니다." });
  }

  return NextResponse.json({ error: "알 수 없는 action입니다." }, { status: 400 });
}

// ─── DELETE: 정산 레코드 삭제 (미지급 상태만) ───
export async function DELETE(req: Request) {
  const auth_result = await requireMiddleAdmin();
  if ("error" in auth_result)
    return NextResponse.json({ error: auth_result.error }, { status: auth_result.status });
  const { middleAdminId } = auth_result;

  const body = await req.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "삭제할 정산을 확인해 주세요." }, { status: 400 });
  const gone = await prisma.brandSettlement.deleteMany({ where: { id, middleAdminId, isPaid: false } });
  if (!gone.count) return NextResponse.json({ error: "지급 전인 정산만 삭제할 수 있어요." }, { status: 409 });
  return NextResponse.json({ success: true });
}
