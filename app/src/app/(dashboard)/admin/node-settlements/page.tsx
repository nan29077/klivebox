import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import AdminNodeSettlementsClient from "@/components/admin/AdminNodeSettlementsClient";
import { getMiddleSettleDays } from "@/lib/settings";
import { getPartnerRates, partnerTablesReady } from "@/lib/partnerCommission";
import { loadPendingPartnerCommissions, sumBy } from "@/lib/commissionRules";

export const dynamic = "force-dynamic";

export default async function AdminNodeSettlementsPage() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");

  // NODE 역할 사용자 전체
  const nodeUsers = await prisma.user.findMany({
    where: { role: "NODE" },
    select: {
      id: true,
      name: true,
      email: true,
      isActive: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });

  const nodeUserIds = nodeUsers.map((u) => u.id);

  // 각 총판 담당 파트너 수
  const middleAdminCounts = await (prisma as any).middleAdminProfile.groupBy({
    by: ["assignedNodeId"],
    where: { assignedNodeId: { in: nodeUserIds } },
    _count: { _all: true },
  }).catch(() => []);
  const middleAdminCountMap = new Map(
    (middleAdminCounts as any[]).map((r: any) => [r.assignedNodeId, r._count._all])
  );

  // 각 총판 직접 배정 브랜드 수
  const brandCounts = await (prisma as any).brandProfile.groupBy({
    by: ["assignedNodeId"],
    where: { assignedNodeId: { in: nodeUserIds } },
    _count: { _all: true },
  }).catch(() => []);
  const brandCountMap = new Map(
    (brandCounts as any[]).map((r: any) => [r.assignedNodeId, r._count._all])
  );

  // 각 총판 정산 내역
  const allSettlements = await (prisma as any).nodeSettlement.findMany({
    where: { nodeUserId: { in: nodeUserIds } },
    orderBy: { createdAt: "desc" },
  }).catch(() => []);

  // 총판 자동 정산 — 수익률·정산 가능/대기 커미션·자동 정산 묶음 여부
  const partnerReady = await partnerTablesReady();
  const settleDays = await getMiddleSettleDays();
  const { defaultRate, rates } = await getPartnerRates(nodeUserIds);
  const pending = partnerReady
    ? await loadPendingPartnerCommissions(prisma, settleDays).catch(() => ({ releasable: [], waiting: [] }))
    : { releasable: [] as any[], waiting: [] as any[] };
  const groupBy = (rows: any[]) => {
    const m = new Map<string, any[]>();
    for (const r of rows) m.set(r.partnerUserId, [...(m.get(r.partnerUserId) ?? []), r]);
    return m;
  };
  const relMap = groupBy(pending.releasable);
  const waitMap = groupBy(pending.waiting);
  const autoSettlementIds = new Set<string>();
  if (partnerReady && (allSettlements as any[]).length > 0) {
    const linked = await (prisma as any).partnerCommission
      .groupBy({
        by: ["settlementId"],
        where: { settlementId: { in: (allSettlements as any[]).map((s: any) => s.id) } },
      })
      .catch(() => []);
    for (const l of linked as any[]) if (l.settlementId) autoSettlementIds.add(l.settlementId);
  }

  const settlementMap = new Map<string, any[]>();
  for (const s of allSettlements as any[]) {
    const arr = settlementMap.get(s.nodeUserId) ?? [];
    arr.push(s);
    settlementMap.set(s.nodeUserId, arr);
  }

  const rows = nodeUsers.map((u) => {
    const settles = (settlementMap.get(u.id) ?? []).map((s: any) => ({
      id: s.id as string,
      periodLabel: s.periodLabel as string,
      totalAmount: Number(s.totalAmount),
      status: s.status as string,
      memo: s.memo as string | null,
      paidAt: s.paidAt ? (s.paidAt as Date).toISOString() : null,
      createdAt: (s.createdAt as Date).toISOString(),
      auto: autoSettlementIds.has(s.id),
    }));

    const totalPaid = settles
      .filter((s) => s.status === "PAID")
      .reduce((sum, s) => sum + s.totalAmount, 0);
    const totalPending = settles
      .filter((s) => s.status !== "PAID" && s.status !== "REJECTED")
      .reduce((sum, s) => sum + s.totalAmount, 0);

    return {
      nodeUserId: u.id,
      name: u.name,
      email: u.email,
      isActive: u.isActive,
      middleAdminCount: middleAdminCountMap.get(u.id) ?? 0,
      brandCount: brandCountMap.get(u.id) ?? 0,
      settlements: settles,
      totalPaid,
      totalPending,
      createdAt: u.createdAt.toISOString(),
      rate: rates.get(u.id)?.rate ?? defaultRate,
      customRate: rates.get(u.id)?.custom ?? false,
      releasableAmount: Math.round(sumBy(relMap.get(u.id) ?? [], "commissionAmount")),
      releasableCount: (relMap.get(u.id) ?? []).length,
      waitingAmount: Math.round(sumBy(waitMap.get(u.id) ?? [], "commissionAmount")),
    };
  });

  return (
    <div className="animate-fade-in">
      <AdminNodeSettlementsClient
        rows={rows}
        defaultRate={defaultRate}
        partnerReady={partnerReady}
        settleDays={settleDays}
      />
    </div>
  );
}
