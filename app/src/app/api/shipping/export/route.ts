import { NextRequest, NextResponse } from "next/server";
import { rowsByRefs, ShipError } from "@/lib/shipping/scope";
import { buildShippingWorkbook } from "@/lib/shipping/exportSheet";
import { getContract, resolveTemplate } from "@/lib/shipping/templates";
import { shipErrorResponse, shipViewer } from "@/lib/shipping/server";
import { courierLabel, COURIER_OTHER } from "@/lib/courier";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * POST /api/shipping/export { refs: string[], templateKey?: string, contractId?: string }
 * 고른 주문을 택배사·3PL 양식 엑셀로 내려준다. 내가 처리할 수 없는 주문은 빠진다.
 * 내려받은 주문은 '엑셀 받음' 으로 표시한다.
 */
export async function POST(req: NextRequest) {
  try {
    const v = await shipViewer();
    const body = await req.json().catch(() => ({}));
    const refs: string[] = Array.isArray(body?.refs) ? body.refs.map((r: unknown) => String(r)) : [];
    if (refs.length > 3000) throw new ShipError("주문은 한 파일에 3,000건까지 받을 수 있어요. 기간이나 검색 조건을 줄여 주세요.");
    if (!refs.length) throw new ShipError("엑셀로 받을 주문을 골라 주세요.");
    const contract = await getContract(v, body?.contractId);
    const tpl = await resolveTemplate(v, body?.templateKey, contract?.courierCode);

    const found = await rowsByRefs(v, refs);
    const order = new Map(refs.map((r, i) => [r, i]));
    const rows = found.filter((r) => order.has(r.ref)).sort((a, b) => (order.get(a.ref) ?? 0) - (order.get(b.ref) ?? 0));
    if (!rows.length) throw new ShipError("엑셀로 받을 수 있는 주문이 없어요.", 404);

    const buf = buildShippingWorkbook(rows, tpl.columns, contract);

    // 엑셀 받음 표시 (실패해도 파일은 내려준다)
    try {
      const db = prisma as any;
      const now = new Date();
      await db.shippingExportMark.deleteMany({ where: { ownerUserId: v.userId, sourceRef: { in: rows.map((r) => r.ref) } } });
      await db.shippingExportMark.createMany({
        data: rows.map((r) => ({ ownerUserId: v.userId, sourceRef: r.ref, templateName: tpl.name.slice(0, 100), exportedAt: now })),
        skipDuplicates: true,
      });
    } catch (e) {
      console.error("[shipping:export] mark", (e as Error)?.message || e);
    }

    const courierPart = contract
      ? contract.courierCode === COURIER_OTHER
        ? contract.courierName || "택배"
        : courierLabel(contract.courierCode)
      : tpl.kind === "THREE_PL"
        ? "3PL"
        : tpl.courierCode
          ? courierLabel(tpl.courierCode)
          : "송장";
    const kst = new Date(Date.now() + 9 * 3600 * 1000).toISOString();
    const stamp = `${kst.slice(0, 10).replace(/-/g, "")}_${kst.slice(11, 16).replace(":", "")}`;
    const fileName = `송장_${String(tpl.kind === "THREE_PL" ? tpl.name : courierPart).replace(/[\\/:*?"<>|\s]+/g, "")}_${stamp}_${rows.length}건.xlsx`;
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="shipping_${stamp}.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "X-Ship-Count": String(rows.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return shipErrorResponse(e, "export");
  }
}
