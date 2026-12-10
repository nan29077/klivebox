import { redirect } from "next/navigation";
import { displayAccountName } from "@/lib/accountDisplay";
import { partnerCodeOf } from "@/lib/partnerLink";
import { partnerOccupations } from "@/lib/partnerSignup";
import { PARTNER_ENABLED } from "@/lib/accountLabels";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import MiddleAdminManagementClient from "@/components/admin/MiddleAdminManagementClient";
import AdminPartnerSplitClient from "@/components/admin/AdminPartnerSplitClient";
import { PARTNER_SPLIT_ENABLED } from "@/lib/partnerSplit";
import { getMiddleSettleDays } from "@/lib/settings";
import { getKstSettlementDate, isSettlementReleased } from "@/lib/businessDays";

export const dynamic = "force-dynamic";

export default async function AdminMiddleAdminsPage(props: { searchParams?: { filter?: string } }) {
  const sp = props.searchParams ?? {};
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");

  const middleAdmins = await prisma.middleAdminProfile.findMany({
    include: {
      user: { select: { id: true, name: true, email: true, phone: true, isActive: true, createdAt: true, avatar: true, image: true } },
      _count: { select: { brands: true, sellers: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  // ── 파트너 정산 요약 (마진 커미션 기반) ─────────────────────────────────
  const settleDays = await getMiddleSettleDays();
  // 정산 확정 = 정산일 낮 12시(KST) — lib/businessDays.ts isSettlementReleased
  const now = new Date();

  const commissions = await prisma.middleAdminCommission.findMany({
    where: { status: "PENDING" },
    select: {
      middleAdminId: true,
      marginAmount: true,
      order: { select: { paidAt: true, createdAt: true, cancelStatus: true } },
    },
  });

  type MASummary = { available: number; scheduled: number };
  const maSummaryMap = new Map<string, MASummary>();

  for (const c of commissions) {
    const saleDate = c.order.paidAt ?? c.order.createdAt;
    const settlementDate = getKstSettlementDate(saleDate, settleDays);
    const cancelPending = ["REQUESTED", "DEPOSIT_CONFIRMED", "APPROVED"].includes(
      (c.order as any).cancelStatus ?? "",
    );
    const isAvailable = !cancelPending && isSettlementReleased(settlementDate, now);
    const amount = Number(c.marginAmount);
    const cur = maSummaryMap.get(c.middleAdminId) ?? { available: 0, scheduled: 0 };
    if (isAvailable) cur.available += amount;
    else cur.scheduled += amount;
    maSummaryMap.set(c.middleAdminId, cur);
  }

  // 수기 조정 (ManualSettlement, recipientType="MIDDLE_ADMIN")
  const maUserIds = middleAdmins.map((m) => m.user.id);
  let maAdjs: Array<{ recipientId: string; amount: number }> = [];
  try {
    maAdjs = await (prisma as any).manualSettlement.findMany({
      where: { recipientType: "MIDDLE_ADMIN", recipientId: { in: maUserIds } },
      select: { recipientId: true, amount: true },
    });
  } catch { /* ignore */ }

  const userIdToMAId = new Map(middleAdmins.map((m) => [m.user.id, m.id]));
  const maAdjMap = new Map<string, number>(); // middleAdminId 기준
  for (const adj of maAdjs) {
    const maId = userIdToMAId.get(adj.recipientId);
    if (!maId) continue;
    maAdjMap.set(maId, (maAdjMap.get(maId) ?? 0) + adj.amount);
  }

  // 2026-11-26 K 라이브 박스 파트너 회원관리: 파트너 코드 · 등록 상품 수(승인/대기)
  const codeMap = new Map<string, string | null>();
  if (PARTNER_ENABLED) for (const m of middleAdmins) codeMap.set(m.id, await partnerCodeOf(prisma, m.user.id).catch(() => null));
  // 2026-11-28 파트너 하는 일
  const occMap = await partnerOccupations(middleAdmins.map((m) => m.id));
  const prodRows = middleAdmins.length
    ? await prisma.product.groupBy({ by: ["middleAdminId", "isApproved"], where: { middleAdminId: { in: middleAdmins.map((m) => m.id) } }, _count: { _all: true } }).catch(() => [] as any[])
    : [];
  const prodMap = new Map<string, { approved: number; pending: number }>();
  for (const r of prodRows as any[]) {
    const cur = prodMap.get(r.middleAdminId) ?? { approved: 0, pending: 0 };
    if (r.isApproved) cur.approved += r._count._all;
    else cur.pending += r._count._all;
    prodMap.set(r.middleAdminId, cur);
  }

  const serialized = middleAdmins.map((m) => {
    const summary = maSummaryMap.get(m.id) ?? { available: 0, scheduled: 0 };
    const adj = maAdjMap.get(m.id) ?? 0;
    return {
      id: m.id,
      userId: m.user.id,
      name: displayAccountName(m.name),
      contactPhone: m.contactPhone,
      isActive: m.isActive,
      isApproved: m.isApproved,
      userName: displayAccountName(m.user.name || ""),
      userEmail: m.user.email || "",
      userPhone: (m.user as any).phone || null,
      userIsActive: m.user.isActive,
      userAvatar: m.user.avatar || m.user.image || null,
      userCreatedAt: m.user.createdAt.toISOString(),
      brandCount: m._count.brands,
      sellerCount: m._count.sellers,
      createdAt: m.createdAt.toISOString(),
      settlementAvailable: summary.available + adj,
      settlementScheduled: summary.scheduled,
      partnerCode: codeMap.get(m.id) ?? null,
      productApproved: prodMap.get(m.id)?.approved ?? 0,
      productPending: prodMap.get(m.id)?.pending ?? 0,
      companyName: m.companyName ?? null,
      bizNumber: m.bizNumber ?? null,
      occupation: occMap.get(m.id) ?? null,
    };
  });
  // 2026-11-28 K 라이브 박스: 승인 대기(직접 가입 신청) 파트너를 맨 위로
  if (PARTNER_ENABLED) serialized.sort((a, b) => Number(!b.isApproved && b.userIsActive && b.isActive) - Number(!a.isApproved && a.userIsActive && a.isActive));

  return (
    <div className="animate-fade-in space-y-8">
      <MiddleAdminManagementClient middleAdmins={serialized} initialFilter={sp.filter === "pending" ? "pending" : null} />
      {/* K 라이브 박스: 파트너 배분·본사 추가 수수료 (2026-11-28) */}
      {PARTNER_SPLIT_ENABLED && (
        <div id="partner-split" className="border-t border-gray-100 pt-6">
          <AdminPartnerSplitClient />
        </div>
      )}
    </div>
  );
}
