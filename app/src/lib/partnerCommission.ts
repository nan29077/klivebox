// 총판(NODE 계정) 자동 커미션 (2026-11-22)
//
// 계산: 총판 하위 주문의 실결제금액(배송비 제외) × 총판 수익률(%)
//   - 셀러 경로: 주문 셀러의 파트너가 총판에 배정돼 있으면 → 주문 실결제금액 전체
//   - 브랜드 경로: 상품 브랜드가 총판에 직접 배정됐거나, 브랜드의 파트너가 총판에 배정돼 있으면
//                 → 그 브랜드 상품 판매액 몫(할인 비율 반영)
//   - 같은 총판이 두 경로에 모두 걸리면 주문 전체 1번만 계산한다(이중 적립 없음).
// 부담: 플랫폼 몫에서 차감 — 셀러·브랜드 정산 계산에는 쓰지 않는다.
// 수익률: 총판별 값(PartnerRate) 우선, 없으면 기본값(Setting "partner.defaultCommissionRate", 미설정 0%).
//        0% 이면 적립하지 않는다. 총판 시스템이 꺼져 있으면 적립하지 않는다.

import { prisma } from "@/lib/prisma";
import { getNodeEnabled } from "@/lib/systemConfig";

export const PARTNER_DEFAULT_RATE_KEY = "partner.defaultCommissionRate";
export const DEFAULT_PARTNER_RATE = 0;
export const MAX_PARTNER_RATE = 50;

// 새 표(partner_commissions·partner_rates)가 DB 에 있는지 — 추가 SQL 실행 전 배포돼도 기존 기능이 멈추지 않게.
let partnerTablesCache: { ok: boolean; at: number } | null = null;
export async function partnerTablesReady(): Promise<boolean> {
  const now = Date.now();
  if (partnerTablesCache && (partnerTablesCache.ok || now - partnerTablesCache.at < 60_000)) {
    return partnerTablesCache.ok;
  }
  try {
    await prisma.$queryRawUnsafe("SELECT 1 FROM `partner_commissions` LIMIT 0");
    await prisma.$queryRawUnsafe("SELECT 1 FROM `partner_rates` LIMIT 0");
    partnerTablesCache = { ok: true, at: now };
  } catch {
    partnerTablesCache = { ok: false, at: now };
  }
  return partnerTablesCache.ok;
}

export function normalizePartnerRate(raw: unknown): number | null {
  const n = typeof raw === "string" ? Number(raw.trim()) : Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > MAX_PARTNER_RATE) return null;
  return Math.round(n * 100) / 100;
}

export async function getPartnerDefaultRate(): Promise<number> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: PARTNER_DEFAULT_RATE_KEY } });
    return normalizePartnerRate(row?.value) ?? DEFAULT_PARTNER_RATE;
  } catch {
    return DEFAULT_PARTNER_RATE;
  }
}

// 총판별 적용 수익률 맵 (userId → { rate, custom })
export async function getPartnerRates(
  userIds: string[],
): Promise<{ defaultRate: number; rates: Map<string, { rate: number; custom: boolean }> }> {
  const defaultRate = await getPartnerDefaultRate();
  const rates = new Map<string, { rate: number; custom: boolean }>();
  for (const id of userIds) rates.set(id, { rate: defaultRate, custom: false });
  if (userIds.length === 0) return { defaultRate, rates };
  try {
    const rows = await (prisma as any).partnerRate.findMany({ where: { userId: { in: userIds } } });
    for (const r of rows) rates.set(r.userId, { rate: Number(r.commissionRate), custom: true });
  } catch {
    // 표가 아직 없으면 기본값
  }
  return { defaultRate, rates };
}

export interface PartnerCommissionDraft {
  partnerUserId: string;
  source: "seller" | "brand";
  sellerId: string | null;
  brandId: string | null;
  middleAdminId: string | null;
  baseAmount: number;
  commissionRate: number;
  commissionAmount: number;
}

/**
 * 주문 생성 전에 총판 커미션을 미리 계산한다 (읽기 전용 — 쓰기는 주문 트랜잭션 안에서).
 * 실패하면 빈 배열 — 주문을 막지 않는다.
 */
export async function computePartnerCommissions(input: {
  sellerId: string;
  sellerMiddleAdminId: string | null;
  items: { brandId: string | null; saleAmount: number }[];
  totalAmount: number; // 상품 판매가 합계(할인 전)
  finalAmount: number; // 실결제금액(배송비 포함)
  shippingFee: number;
}): Promise<PartnerCommissionDraft[]> {
  try {
    if (!(await partnerTablesReady())) return [];
    if (!(await getNodeEnabled())) return [];
    const paidProducts = Math.max(0, Math.round(input.finalAmount - input.shippingFee));
    if (paidProducts <= 0 || input.totalAmount <= 0) return [];
    const payRatio = Math.min(1, paidProducts / input.totalAmount);

    // 셀러 경로
    let sellerPartner: { userId: string; middleAdminId: string } | null = null;
    if (input.sellerMiddleAdminId) {
      const ma = await prisma.middleAdminProfile.findUnique({
        where: { id: input.sellerMiddleAdminId },
        select: { id: true, assignedNodeId: true },
      });
      if (ma?.assignedNodeId) sellerPartner = { userId: ma.assignedNodeId, middleAdminId: ma.id };
    }

    // 브랜드 경로
    const brandIds = [...new Set(input.items.map((i) => i.brandId).filter(Boolean) as string[])];
    const brandPartner = new Map<string, { userId: string; middleAdminId: string | null }>();
    if (brandIds.length > 0) {
      const brands = await prisma.brandProfile.findMany({
        where: { id: { in: brandIds } },
        select: {
          id: true,
          assignedNodeId: true,
          middleAdminId: true,
          middleAdmin: { select: { assignedNodeId: true } },
        },
      });
      for (const b of brands as any[]) {
        const userId = b.assignedNodeId || b.middleAdmin?.assignedNodeId || null;
        if (userId) brandPartner.set(b.id, { userId, middleAdminId: b.assignedNodeId ? null : b.middleAdminId });
      }
    }

    const candidateIds = [
      ...new Set([
        ...(sellerPartner ? [sellerPartner.userId] : []),
        ...[...brandPartner.values()].map((v) => v.userId),
      ]),
    ];
    if (candidateIds.length === 0) return [];

    // 활성 총판(NODE)만
    const activeUsers = await prisma.user.findMany({
      where: { id: { in: candidateIds }, role: "NODE", isActive: true },
      select: { id: true },
    });
    const active = new Set(activeUsers.map((u) => u.id));
    const { rates } = await getPartnerRates(candidateIds);

    const drafts: PartnerCommissionDraft[] = [];
    const push = (d: Omit<PartnerCommissionDraft, "commissionRate" | "commissionAmount">) => {
      const rate = rates.get(d.partnerUserId)?.rate ?? 0;
      const amount = Math.round((d.baseAmount * rate) / 100);
      if (rate > 0 && amount > 0) drafts.push({ ...d, commissionRate: rate, commissionAmount: amount });
    };

    if (sellerPartner && active.has(sellerPartner.userId)) {
      push({
        partnerUserId: sellerPartner.userId,
        source: "seller",
        sellerId: input.sellerId,
        brandId: null,
        middleAdminId: sellerPartner.middleAdminId,
        baseAmount: paidProducts,
      });
    }

    // 브랜드별 판매액 몫 (셀러 경로 총판과 같은 총판면 이미 주문 전체로 계산했으므로 제외)
    const brandBase = new Map<string, number>();
    for (const it of input.items) {
      if (!it.brandId) continue;
      const bp = brandPartner.get(it.brandId);
      if (!bp || !active.has(bp.userId)) continue;
      if (sellerPartner && bp.userId === sellerPartner.userId && active.has(sellerPartner.userId)) continue;
      brandBase.set(it.brandId, (brandBase.get(it.brandId) ?? 0) + it.saleAmount * payRatio);
    }
    for (const [brandId, base] of brandBase) {
      const bp = brandPartner.get(brandId)!;
      push({
        partnerUserId: bp.userId,
        source: "brand",
        sellerId: null,
        brandId,
        middleAdminId: bp.middleAdminId,
        baseAmount: Math.round(base),
      });
    }
    return drafts;
  } catch (e) {
    console.error("[orders] 총판 커미션 산정 실패:", e);
    return [];
  }
}
