import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { advanceOrder } from "@/lib/mall/core";
import { mallErrorResponse, requireSuperAdmin } from "@/lib/mall/server";
import { parseTrackingRows } from "@/lib/mall/adminOrders";

export const dynamic = "force-dynamic";

// POST /api/admin/mall-orders/tracking (form-data file) — 송장 일괄 등록 (2026-11-25, 최고관리자)
// · 결제 완료 → 공급사 전달 처리 후 배송 시작, 상품 준비중 → 배송 시작
// · 이미 배송중이면 택배사·송장번호만 고친다(구매자 알림은 다시 보내지 않음)
// · 그 밖의 상태(결제 대기·배송 완료·확정·취소)는 건너뛰고 이유를 알려 준다
export async function POST(req: NextRequest) {
  try {
    await requireSuperAdmin();
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "엑셀 파일을 골라 주세요." }, { status: 400 });
    if (file.size > 5 * 1024 * 1024) return NextResponse.json({ error: "파일이 너무 커요(5MB 이하)." }, { status: 400 });
    const wb = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: "buffer" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const list = parseTrackingRows(sheet ? XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" }) : []);
    if (!list.length) return NextResponse.json({ error: "'주문번호'와 '송장번호' 열에 값이 있는 줄이 없어요." }, { status: 400 });
    if (list.length > 2000) return NextResponse.json({ error: "한 번에 2,000건까지 올릴 수 있어요." }, { status: 400 });
    const orders = await prisma.mallOrder.findMany({ where: { orderNumber: { in: list.map((l) => l.orderNumber) } }, select: { id: true, orderNumber: true, status: true } });
    const byNo = new Map(orders.map((o) => [o.orderNumber, o]));
    let shipped = 0, corrected = 0;
    const skipped: { orderNumber: string; reason: string }[] = [];
    for (const l of list) {
      const o = byNo.get(l.orderNumber);
      if (!o) { skipped.push({ orderNumber: l.orderNumber, reason: "주문번호를 찾을 수 없음" }); continue; }
      const extra = { courier: l.courier || undefined, trackingNo: l.trackingNo };
      try {
        if (o.status === "PAID") {
          await advanceOrder(prisma, o.id, "PREPARING");
          await advanceOrder(prisma, o.id, "SHIPPING", extra);
          shipped++;
        } else if (o.status === "PREPARING") {
          await advanceOrder(prisma, o.id, "SHIPPING", extra);
          shipped++;
        } else if (o.status === "SHIPPING") {
          await prisma.mallOrder.update({ where: { id: o.id }, data: { trackingNo: l.trackingNo, ...(l.courier ? { courier: l.courier } : {}) } });
          corrected++;
        } else skipped.push({ orderNumber: l.orderNumber, reason: `'${o.status}' 상태라 건너뜀` });
      } catch (e) {
        skipped.push({ orderNumber: l.orderNumber, reason: (e as Error).message.slice(0, 80) });
      }
    }
    return NextResponse.json({ ok: true, total: list.length, shipped, corrected, skipped: skipped.slice(0, 200), skippedCount: skipped.length });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
