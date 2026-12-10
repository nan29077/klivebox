import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { COURIER_OTHER } from "@/lib/courier";
import { ShipError } from "@/lib/shipping/scope";
import { FREIGHT_TYPES } from "@/lib/shipping/fields";
import { contractView, MAX_CONTRACTS, validCourierCode } from "@/lib/shipping/templates";
import { shipErrorResponse, shipViewer } from "@/lib/shipping/server";

export const dynamic = "force-dynamic";

const db = prisma as any;
const str = (v: unknown, max: number) => {
  const s = String(v ?? "").trim().slice(0, max);
  return s || null;
};

// GET /api/shipping/contracts — 내 계약 택배사 목록
export async function GET() {
  try {
    const v = await shipViewer();
    const list = await db.shippingCourierContract.findMany({ where: { ownerUserId: v.userId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
    return NextResponse.json({ contracts: list.map(contractView) });
  } catch (e) {
    return shipErrorResponse(e, "contracts:get");
  }
}

// POST /api/shipping/contracts { id?, courierCode, ... } — 추가·수정
export async function POST(req: NextRequest) {
  try {
    const v = await shipViewer();
    const b = await req.json().catch(() => ({}));
    const courierCode = validCourierCode(b?.courierCode);
    if (!courierCode) throw new ShipError("택배사를 골라 주세요.");
    const courierName = str(b?.courierName, 50);
    if (courierCode === COURIER_OTHER && !courierName) throw new ShipError("택배사 이름을 적어 주세요.");
    const freightType = FREIGHT_TYPES.some((f) => f.value === b?.freightType) ? String(b.freightType) : "CREDIT";
    const boxQty = Math.min(Math.max(Math.round(Number(b?.boxQty) || 1), 1), 99);
    const senderZip = str(b?.senderZip, 10);
    if (senderZip && !/^\d{5}$/.test(senderZip)) throw new ShipError("보내는 분 우편번호는 숫자 5자리로 적어 주세요.");
    const templateKey = str(b?.templateKey, 100);
    if (templateKey && !/^(builtin:[A-Z0-9]+|db:[A-Za-z0-9]+)$/.test(templateKey)) throw new ShipError("양식을 다시 골라 주세요.");
    if (templateKey?.startsWith("db:")) {
      const t = await db.shippingExportTemplate.findUnique({ where: { id: templateKey.slice(3) }, select: { ownerUserId: true } });
      if (!t || t.ownerUserId !== v.userId) throw new ShipError("양식을 찾을 수 없어요.", 404);
    }
    const data = {
      courierCode,
      courierName: courierCode === COURIER_OTHER ? courierName : null,
      nickname: str(b?.nickname, 100),
      customerCode: str(b?.customerCode, 100),
      senderName: str(b?.senderName, 100),
      senderPhone: str(b?.senderPhone, 50),
      senderZip,
      senderAddress: str(b?.senderAddress, 255),
      freightType,
      boxQty,
      templateKey,
      memo: str(b?.memo, 255),
    };
    const id = str(b?.id, 64);
    let saved: any;
    if (id) {
      const cur = await db.shippingCourierContract.findUnique({ where: { id } });
      if (!cur || cur.ownerUserId !== v.userId) throw new ShipError("계약 택배사를 찾을 수 없어요.", 404);
      saved = await db.shippingCourierContract.update({ where: { id }, data });
    } else {
      const count = await db.shippingCourierContract.count({ where: { ownerUserId: v.userId } });
      if (count >= MAX_CONTRACTS) throw new ShipError(`계약 택배사는 ${MAX_CONTRACTS}개까지 등록할 수 있어요.`);
      saved = await db.shippingCourierContract.create({ data: { ...data, ownerUserId: v.userId, isDefault: count === 0 } });
    }
    // 기본 택배사 지정
    if (b?.isDefault === true) {
      await db.shippingCourierContract.updateMany({ where: { ownerUserId: v.userId, NOT: { id: saved.id } }, data: { isDefault: false } });
      saved = await db.shippingCourierContract.update({ where: { id: saved.id }, data: { isDefault: true } });
    }
    return NextResponse.json({ ok: true, contract: contractView(saved) });
  } catch (e) {
    return shipErrorResponse(e, "contracts:post");
  }
}

// DELETE /api/shipping/contracts?id= — 삭제 (주문·송장 기록에는 영향 없음)
export async function DELETE(req: NextRequest) {
  try {
    const v = await shipViewer();
    const id = String(req.nextUrl.searchParams.get("id") ?? "");
    const cur = id ? await db.shippingCourierContract.findUnique({ where: { id } }) : null;
    if (!cur || cur.ownerUserId !== v.userId) throw new ShipError("계약 택배사를 찾을 수 없어요.", 404);
    await db.shippingCourierContract.delete({ where: { id } });
    if (cur.isDefault) {
      const next = await db.shippingCourierContract.findFirst({ where: { ownerUserId: v.userId }, orderBy: { createdAt: "asc" } });
      if (next) await db.shippingCourierContract.update({ where: { id: next.id }, data: { isDefault: true } });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return shipErrorResponse(e, "contracts:delete");
  }
}
