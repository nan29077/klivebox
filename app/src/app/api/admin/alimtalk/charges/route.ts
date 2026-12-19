import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";

export const dynamic = "force-dynamic";

// 최고관리자 — 알림톡 충전 결제 내역(2026-12-20). 모든 셀러의 카드 충전 건을 한 목록으로 본다.
// GET ?from=ISO&to=ISO&status=ALL|PAID|FAILED|PENDING&q=상호·이름&page=1
const PAGE_SIZE = 30;

export async function GET(req: NextRequest) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
  const sp = new URL(req.url).searchParams;
  const from = sp.get("from") ? new Date(sp.get("from")!) : null;
  const to = sp.get("to") ? new Date(sp.get("to")!) : null;
  const status = (sp.get("status") || "ALL").toUpperCase();
  const q = (sp.get("q") || "").trim().slice(0, 50);
  const page = Math.max(1, parseInt(sp.get("page") || "1", 10) || 1);

  const createdAt: Prisma.DateTimeFilter = {};
  if (from && !isNaN(from.getTime())) createdAt.gte = from;
  if (to && !isNaN(to.getTime())) createdAt.lte = to;
  const base: Prisma.AlimtalkChargeWhereInput = {
    ...(Object.keys(createdAt).length ? { createdAt } : {}),
    ...(q ? { account: { seller: { OR: [{ shopName: { contains: q } }, { user: { name: { contains: q } } }, { user: { email: { contains: q } } }] } } } : {}),
  };
  const where: Prisma.AlimtalkChargeWhereInput = ["PAID", "FAILED", "PENDING"].includes(status) ? { ...base, payStatus: status } : base;

  const [rows, total, byStatus] = await Promise.all([
    prisma.alimtalkCharge.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { account: { select: { sellerId: true, balance: true, seller: { select: { shopName: true, user: { select: { name: true, email: true } } } } } } },
    }),
    prisma.alimtalkCharge.count({ where }),
    prisma.alimtalkCharge.groupBy({ by: ["payStatus"], where: base, _count: { _all: true }, _sum: { totalAmount: true, amount: true, vat: true, credits: true } }),
  ]);
  const paid = byStatus.find((b) => b.payStatus === "PAID");
  return NextResponse.json({
    rows: rows.map((c) => ({
      id: c.id,
      sellerId: c.account.sellerId,
      shopName: c.account.seller.shopName,
      sellerName: c.account.seller.user?.name ?? null,
      email: c.account.seller.user?.email ?? null,
      amount: c.amount,
      vat: c.vat,
      totalAmount: c.totalAmount,
      credits: c.credits,
      payMethod: c.payMethod,
      payStatus: c.payStatus,
      pgTid: c.pgTid,
      balance: c.account.balance,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    })),
    summary: {
      paidCount: paid?._count._all ?? 0,
      paidTotal: paid?._sum.totalAmount ?? 0,
      paidAmount: paid?._sum.amount ?? 0,
      paidVat: paid?._sum.vat ?? 0,
      paidCredits: paid?._sum.credits ?? 0,
      failedCount: byStatus.find((b) => b.payStatus === "FAILED")?._count._all ?? 0,
      pendingCount: byStatus.find((b) => b.payStatus === "PENDING")?._count._all ?? 0,
    },
    pagination: { page, pageSize: PAGE_SIZE, total, totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)) },
  });
}
