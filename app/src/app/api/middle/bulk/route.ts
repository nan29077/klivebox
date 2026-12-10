// 파트너 › 본사 발주·입고 (2026-12-04, K 라이브 박스)
// GET ?days=90 → 본사 상품 줄·발주 필요 합계·단계별 건수 (format=csv 면 발주 필요 합계 엑셀)
// POST { orderItemIds, stage: "ORDERED"|"RECEIVED"|"WAIT_ORDER", poNumber? } → 단계 바꾸기
import { NextRequest, NextResponse } from "next/server";
import { BULK_STAGE_LABEL, bulkCounts, bulkOrderSheet, listBulkItems, setBulkStage } from "@/lib/bulkShip";
import { partnerShipStartAt } from "@/lib/partnerShip";
import { partnerFail, requirePartner } from "../_partner";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const me = await requirePartner({ approved: false });
    const days = Number(req.nextUrl.searchParams.get("days") ?? 90) || 90;
    const items = await listBulkItems({ middleAdminId: me.middleAdminId, days });
    const sheet = bulkOrderSheet(items);
    if (req.nextUrl.searchParams.get("format") === "csv") {
      const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const lines = [["상품", "옵션", "수량", "주문 수"].map(esc).join(",")];
      for (const x of sheet) lines.push([x.productName, x.option ?? "", x.quantity, x.orders].map(esc).join(","));
      return new NextResponse("﻿" + lines.join("\r\n"), {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="klivebox-order-sheet.csv"` },
      });
    }
    return NextResponse.json({ startAt: (await partnerShipStartAt()).toISOString(), labels: BULK_STAGE_LABEL, counts: bulkCounts(items), sheet, items });
  } catch (e) {
    return partnerFail(e, "bulk");
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await requirePartner();
    const body = await req.json().catch(() => ({}));
    const r = await setBulkStage({ kind: "PARTNER", userId: me.userId, middleAdminId: me.middleAdminId }, body ?? {});
    return NextResponse.json(r);
  } catch (e) {
    return partnerFail(e, "bulk");
  }
}
