// 최고관리자 › 본사 → 파트너 벌크 출고 (2026-12-04, K 라이브 박스)
// GET ?days=90&partner=ID → 파트너별 묶음(단계별 건수·발주 필요 합계)·상품 줄
// POST { orderItemIds, stage, b2bCourier?, b2bTracking?, poNumber? } → 단계 바꾸기(③ 본사 출고 포함 모든 단계)
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { BULK_STAGE_LABEL, bulkCounts, bulkOrderSheet, listBulkItems, setBulkStage } from "@/lib/bulkShip";
import { partnerShipStartAt } from "@/lib/partnerShip";
import { adminFail, requireSuperAdmin } from "../_super";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireSuperAdmin();
    const days = Number(req.nextUrl.searchParams.get("days") ?? 90) || 90;
    const partner = req.nextUrl.searchParams.get("partner") || null;
    const items = await listBulkItems({ middleAdminId: partner, days });
    const ids = [...new Set(items.map((x) => x.middleAdminId))];
    const mps = ids.length ? await prisma.middleAdminProfile.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const name = new Map(mps.map((m) => [m.id, m.name]));
    const groups = ids.map((id) => {
      const mine = items.filter((x) => x.middleAdminId === id);
      return { middleAdminId: id, partnerName: name.get(id) ?? "파트너", counts: bulkCounts(mine), sheet: bulkOrderSheet(mine) };
    });
    return NextResponse.json({ startAt: (await partnerShipStartAt()).toISOString(), labels: BULK_STAGE_LABEL, counts: bulkCounts(items), groups, items: items.map((x) => ({ ...x, partnerName: name.get(x.middleAdminId) ?? "파트너" })) });
  } catch (e) {
    return adminFail(e, "bulk-ship");
  }
}

export async function POST(req: NextRequest) {
  try {
    const adminId = await requireSuperAdmin();
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await setBulkStage({ kind: "ADMIN", userId: adminId }, body ?? {}));
  } catch (e) {
    return adminFail(e, "bulk-ship");
  }
}
