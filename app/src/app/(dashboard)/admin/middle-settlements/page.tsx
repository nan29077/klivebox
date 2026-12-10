import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { pickRoleAvatar } from "@/lib/defaults";
import { getMiddleSettleDays } from "@/lib/settings";
import { loadPendingMiddleCommissions, sumBy } from "@/lib/commissionRules";
import AdminMiddleSettlementClient from "@/components/admin/AdminMiddleSettlementClient";

export const dynamic = "force-dynamic";

export default async function AdminMiddleSettlementsPage() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");

  const middleAdmins = await prisma.middleAdminProfile.findMany({
    select: { id: true, name: true, user: { select: { id: true, avatar: true, gender: true } } },
    orderBy: { createdAt: "desc" },
  });

  // 정산 가능(지급 버튼 대상)과 정산 대기(정산일 전·취소 진행 중)를 나눠 보여준다
  const settleDays = await getMiddleSettleDays();
  const { releasable, waiting } = await loadPendingMiddleCommissions(prisma, settleDays);
  const groupRows = (rows: any[]) => {
    const m = new Map<string, any[]>();
    for (const r of rows) m.set(r.middleAdminId, [...(m.get(r.middleAdminId) ?? []), r]);
    return m;
  };
  const relMap = groupRows(releasable);
  const waitMap = groupRows(waiting);

  const paidGrouped = await prisma.middleAdminCommission.groupBy({
    by: ["middleAdminId"],
    where: { status: "PAID" },
    _sum: { marginAmount: true },
  });
  const paidMap = new Map(paidGrouped.map((g) => [g.middleAdminId, g]));

  let allSettlements: any[] = [];
  try {
    allSettlements = await (prisma as any).middleAdminSettlement.findMany({
      orderBy: { createdAt: "desc" },
    });
  } catch {
    // ignore
  }

  const settlementMap = new Map<string, any[]>();
  for (const s of allSettlements) {
    const arr = settlementMap.get(s.middleAdminId) ?? [];
    arr.push(s);
    settlementMap.set(s.middleAdminId, arr);
  }

  const rows = middleAdmins.map((m) => {
    const rel = relMap.get(m.id) ?? [];
    const wait = waitMap.get(m.id) ?? [];
    const paid = paidMap.get(m.id);
    const settles = (settlementMap.get(m.id) ?? []).map((s: any) => ({
      id: s.id,
      periodStart: s.periodStart.toISOString(),
      periodEnd: s.periodEnd.toISOString(),
      totalSales: Number(s.totalSales),
      marginAmount: Number(s.marginAmount),
      settlementAmount: Number(s.settlementAmount),
      status: s.status,
      paidAt: s.paidAt?.toISOString() ?? null,
      invoiceStatus: s.invoiceStatus ?? "NONE",
      invoiceRequestedAt: s.invoiceRequestedAt?.toISOString() ?? null,
      invoiceIssuedAt: s.invoiceIssuedAt?.toISOString() ?? null,
      invoiceNumber: s.invoiceNumber ?? null,
      createdAt: s.createdAt.toISOString(),
    }));

    return {
      middleAdminId: m.id,
      name: m.name,
      // 직접 올린 프로필 사진 우선, 없으면 계정별 캐릭터 (사이드바와 동일 규칙)
      avatar: m.user?.avatar || pickRoleAvatar(m.user?.id ?? m.id, "MIDDLE_ADMIN", m.user?.gender),
      pendingCount: rel.length,
      pendingOrderAmount: sumBy(rel, "orderAmount"),
      pendingMarginAmount: sumBy(rel, "marginAmount"),
      waitingCount: wait.length,
      waitingMarginAmount: sumBy(wait, "marginAmount"),
      paidMarginAmount: Number(paid?._sum.marginAmount ?? 0),
      settlements: settles,
      managerSettlements: [],
    };
  });

  return (
    <div className="animate-fade-in">
      <AdminMiddleSettlementClient rows={rows} />
    </div>
  );
}