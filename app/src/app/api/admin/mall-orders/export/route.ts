import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { mallErrorResponse, requireSuperAdmin } from "@/lib/mall/server";
import { adminOrderWhere, EXPORT_COLUMNS, exportRows, groupShopNames } from "@/lib/mall/adminOrders";
import { MALL_NAME } from "@/lib/accountLabels";

export const dynamic = "force-dynamic";

// GET /api/admin/mall-orders/export?status=&q=&from=&to= — 지금 보고 있는 조건의 주문을 엑셀로 (2026-11-25, 최고관리자)
export async function GET(req: NextRequest) {
  try {
    await requireSuperAdmin();
    const where = await adminOrderWhere(prisma, req.nextUrl.searchParams);
    const orders = await prisma.mallOrder.findMany({ where, orderBy: { createdAt: "desc" }, take: 5000, include: { items: true } });
    const users = await prisma.user.findMany({ where: { id: { in: [...new Set(orders.map((o) => o.userId))] } }, select: { id: true, name: true, email: true } });
    const rows = exportRows(orders, new Map(users.map((u) => [u.id, u])), await groupShopNames(prisma, orders));
    const ws = XLSX.utils.json_to_sheet(rows, { header: [...EXPORT_COLUMNS] });
    ws["!cols"] = EXPORT_COLUMNS.map((c) => ({ wch: ["주소", "상품명", "배송 메모"].includes(c) ? 36 : 14 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "주문");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const stamp = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const name = encodeURIComponent(`${MALL_NAME}_주문_${stamp}.xlsx`);
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="mall_orders_${stamp}.xlsx"; filename*=UTF-8''${name}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
