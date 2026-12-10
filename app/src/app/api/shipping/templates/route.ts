import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ShipError } from "@/lib/shipping/scope";
import { sanitizeColumns } from "@/lib/shipping/fields";
import { BUILTIN_TEMPLATES } from "@/lib/shipping/courierTemplates";
import { MAX_TEMPLATES, validCourierCode } from "@/lib/shipping/templates";
import { shipErrorResponse, shipViewer } from "@/lib/shipping/server";

export const dynamic = "force-dynamic";

const db = prisma as any;

const view = (t: any) => ({
  key: `db:${t.id}`,
  id: t.id,
  kind: t.kind === "THREE_PL" ? "THREE_PL" : "COURIER",
  courierCode: t.courierCode ?? null,
  name: t.name,
  columns: sanitizeColumns(t.columns),
  sourceFileName: t.sourceFileName ?? null,
  updatedAt: t.updatedAt ? new Date(t.updatedAt).toISOString() : null,
});

// GET /api/shipping/templates — 기본 양식 + 내가 올린 양식
export async function GET() {
  try {
    const v = await shipViewer();
    const mine = await db.shippingExportTemplate.findMany({ where: { ownerUserId: v.userId }, orderBy: { updatedAt: "desc" } });
    return NextResponse.json({
      builtin: BUILTIN_TEMPLATES.map((t) => ({ key: t.key, kind: "COURIER", courierCode: t.courierCode, name: t.name, program: t.program ?? null, columns: t.columns })),
      mine: mine.map(view),
    });
  } catch (e) {
    return shipErrorResponse(e, "templates:get");
  }
}

// POST /api/shipping/templates { id?, kind, courierCode?, name, columns, sourceFileName? } — 저장
export async function POST(req: NextRequest) {
  try {
    const v = await shipViewer();
    const b = await req.json().catch(() => ({}));
    const kind = b?.kind === "THREE_PL" ? "THREE_PL" : "COURIER";
    const name = String(b?.name ?? "").trim().slice(0, 100);
    if (!name) throw new ShipError("양식 이름을 적어 주세요.");
    const columns = sanitizeColumns(b?.columns);
    if (!columns.length) throw new ShipError("엑셀에 넣을 열이 하나도 없어요.");
    const courierCode = kind === "COURIER" ? validCourierCode(b?.courierCode) : null;
    if (kind === "COURIER" && !courierCode) throw new ShipError("어느 택배사 양식인지 골라 주세요.");
    const data = {
      kind,
      courierCode,
      name,
      columns: JSON.stringify(columns),
      sourceFileName: String(b?.sourceFileName ?? "").trim().slice(0, 191) || null,
    };
    const id = String(b?.id ?? "").trim();
    let saved: any;
    if (id) {
      const cur = await db.shippingExportTemplate.findUnique({ where: { id } });
      if (!cur || cur.ownerUserId !== v.userId) throw new ShipError("양식을 찾을 수 없어요.", 404);
      saved = await db.shippingExportTemplate.update({ where: { id }, data });
    } else {
      const count = await db.shippingExportTemplate.count({ where: { ownerUserId: v.userId } });
      if (count >= MAX_TEMPLATES) throw new ShipError(`양식은 ${MAX_TEMPLATES}개까지 저장할 수 있어요.`);
      saved = await db.shippingExportTemplate.create({ data: { ...data, ownerUserId: v.userId } });
    }
    return NextResponse.json({ ok: true, template: view(saved) });
  } catch (e) {
    return shipErrorResponse(e, "templates:post");
  }
}

// DELETE /api/shipping/templates?id= — 이 양식을 쓰던 계약 택배사는 기본 양식으로 돌아간다
export async function DELETE(req: NextRequest) {
  try {
    const v = await shipViewer();
    const id = String(req.nextUrl.searchParams.get("id") ?? "");
    const cur = id ? await db.shippingExportTemplate.findUnique({ where: { id } }) : null;
    if (!cur || cur.ownerUserId !== v.userId) throw new ShipError("양식을 찾을 수 없어요.", 404);
    await db.shippingExportTemplate.delete({ where: { id } });
    await db.shippingCourierContract.updateMany({ where: { ownerUserId: v.userId, templateKey: `db:${id}` }, data: { templateKey: null } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return shipErrorResponse(e, "templates:delete");
  }
}
