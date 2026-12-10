// 커미션 적립 현황 조회 (서버 전용) — 파트너 영업 마진 / 총판 커미션
import { prisma } from "@/lib/prisma";
import { getMiddleSettleDays } from "@/lib/settings";
import {
  ADJUST_SOURCE,
  COMMISSION_ORDER_SELECT,
  commissionStage,
  summarizeLedger,
  type CommissionLedgerRow,
  type CommissionLedgerSummary,
} from "@/lib/commissionRules";
import { partnerTablesReady } from "@/lib/partnerCommission";

const LIST_LIMIT = 50;

async function nameMaps(sellerIds: string[], brandIds: string[]) {
  const [sellers, brands] = await Promise.all([
    sellerIds.length
      ? prisma.sellerProfile.findMany({ where: { id: { in: sellerIds } }, select: { id: true, shopName: true } })
      : Promise.resolve([] as { id: string; shopName: string }[]),
    brandIds.length
      ? prisma.brandProfile.findMany({ where: { id: { in: brandIds } }, select: { id: true, brandName: true } })
      : Promise.resolve([] as { id: string; brandName: string }[]),
  ]);
  return {
    seller: new Map(sellers.map((s) => [s.id, s.shopName])),
    brand: new Map(brands.map((b) => [b.id, b.brandName])),
  };
}

function pathLabel(c: any, maps: Awaited<ReturnType<typeof nameMaps>>, sellerFromOrder?: string | null): string {
  if (c.source === ADJUST_SOURCE) return "취소 차감";
  if (c.brandId) return `브랜드 · ${maps.brand.get(c.brandId) ?? "-"}`;
  const sid = c.sellerId ?? sellerFromOrder;
  return `셀러 · ${(sid && maps.seller.get(sid)) || "-"}`;
}

export async function getMiddleCommissionLedger(
  middleAdminId: string,
): Promise<{ summary: CommissionLedgerSummary; rows: CommissionLedgerRow[] }> {
  const settleDays = await getMiddleSettleDays();
  const now = new Date();
  const all = await prisma.middleAdminCommission.findMany({
    where: { middleAdminId, status: { not: "CANCELLED" } },
    include: { order: { select: { ...COMMISSION_ORDER_SELECT, orderNumber: true } } },
    orderBy: { createdAt: "desc" },
  });
  const staged = all.map((c: any) => ({ c, stage: commissionStage(c, settleDays, now), amount: Number(c.marginAmount) }));
  const summary = summarizeLedger(staged);
  const visible = staged.filter((s) => s.stage !== "excluded").slice(0, LIST_LIMIT);
  const maps = await nameMaps(
    [...new Set(visible.map((v) => v.c.sellerId).filter(Boolean))] as string[],
    [...new Set(visible.map((v) => v.c.brandId).filter(Boolean))] as string[],
  );
  return {
    summary,
    rows: visible.map(({ c, stage, amount }) => ({
      id: c.id,
      orderNumber: c.order?.orderNumber ?? "-",
      pathLabel: pathLabel(c, maps),
      baseAmount: Number(c.orderAmount),
      amount,
      stage,
      createdAt: c.createdAt.toISOString(),
    })),
  };
}

export async function getPartnerCommissionLedger(
  partnerUserId: string,
): Promise<{ summary: CommissionLedgerSummary; rows: CommissionLedgerRow[]; ready: boolean }> {
  const empty = { summary: { releasable: 0, waiting: 0, processing: 0, paid: 0 }, rows: [] };
  if (!(await partnerTablesReady())) return { ...empty, ready: false };
  const settleDays = await getMiddleSettleDays();
  const now = new Date();
  const all = await (prisma as any).partnerCommission.findMany({
    where: { partnerUserId, status: { not: "CANCELLED" } },
    orderBy: { createdAt: "desc" },
  });
  const orderIds = [...new Set(all.map((c: any) => c.orderId))] as string[];
  const orders = orderIds.length
    ? await prisma.order.findMany({
        where: { id: { in: orderIds } },
        select: { id: true, orderNumber: true, sellerId: true, ...COMMISSION_ORDER_SELECT },
      })
    : [];
  const orderMap = new Map(orders.map((o) => [o.id, o]));
  const staged = all.map((c: any) => {
    const order = orderMap.get(c.orderId) ?? null;
    return { c, order, stage: commissionStage({ ...c, order }, settleDays, now), amount: Number(c.commissionAmount) };
  });
  const summary = summarizeLedger(staged);
  const visible = staged.filter((s: any) => s.stage !== "excluded").slice(0, LIST_LIMIT);
  const maps = await nameMaps(
    [...new Set(visible.map((v: any) => v.c.sellerId ?? v.order?.sellerId).filter(Boolean))] as string[],
    [...new Set(visible.map((v: any) => v.c.brandId).filter(Boolean))] as string[],
  );
  return {
    ready: true,
    summary,
    rows: visible.map(({ c, order, stage, amount }: any) => ({
      id: c.id,
      orderNumber: order?.orderNumber ?? "-",
      pathLabel: pathLabel(c, maps, order?.sellerId),
      baseAmount: Number(c.baseAmount),
      amount,
      stage,
      createdAt: c.createdAt.toISOString(),
    })),
  };
}
