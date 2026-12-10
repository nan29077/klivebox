import { NextRequest, NextResponse } from "next/server";
import { collectShipRows, HQ_LABEL, type ShipSource } from "@/lib/shipping/scope";
import { kstDay, shipErrorResponse, shipViewer } from "@/lib/shipping/server";

export const dynamic = "force-dynamic";

const SOURCES: ShipSource[] = ["ORDER", "SHOP", "MALL", "PACKAGE"];

/**
 * GET /api/shipping/orders?from=YYYY-MM-DD&to=YYYY-MM-DD&status=todo|done|all&source=ORDER|SHOP|MALL|PACKAGE&shipper=ADMIN|SELLER|BRAND|MIDDLE&q=
 * 내가 출고(송장 처리)할 주문 목록. 기본 = 최근 30일, 송장 미입력.
 */
export async function GET(req: NextRequest) {
  try {
    const v = await shipViewer();
    const sp = req.nextUrl.searchParams;
    let from = kstDay(sp.get("from"));
    const to = kstDay(sp.get("to"), true);
    if (!from && !to) from = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    const source = sp.get("source");
    const sources = source && SOURCES.includes(source as ShipSource) ? [source as ShipSource] : undefined;
    const all = await collectShipRows(v, { from, to, sources });

    const status = sp.get("status") ?? "todo";
    const shipper = sp.get("shipper");
    const q = String(sp.get("q") ?? "").trim().toLowerCase();
    const qDigits = q.replace(/\D/g, "");
    const rows = all.filter((r) => {
      if (status === "todo" && (r.tracking || !r.canApply)) return false;
      if (status === "done" && !r.tracking) return false;
      if (status === "blocked" && r.canApply) return false;
      if (v.kind === "ADMIN" && shipper && r.shipper !== shipper) return false;
      if (q) {
        const hay = `${r.orderNo} ${r.receiverName} ${r.receiverAddress} ${r.sellerName} ${r.items.map((i) => i.name).join(" ")} ${r.tracking ?? ""}`.toLowerCase();
        const phoneHit = qDigits.length >= 4 && r.receiverPhone.replace(/\D/g, "").includes(qDigits);
        if (!hay.includes(q) && !phoneHit) return false;
      }
      return true;
    });
    const counts = {
      todo: all.filter((r) => !r.tracking && r.canApply).length,
      done: all.filter((r) => r.tracking).length,
      blocked: all.filter((r) => !r.canApply && !r.tracking).length,
      all: all.length,
    };
    return NextResponse.json({ rows, counts, viewer: { kind: v.kind }, hqLabel: HQ_LABEL });
  } catch (e) {
    return shipErrorResponse(e, "orders");
  }
}
