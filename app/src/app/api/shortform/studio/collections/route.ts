// 숏폼 컬렉션(주제별 묶음) — 셀러: 셀러샵용 / 관리자: 몰용
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { shortformDemo, shortformErrorResponse, ShortformError } from "@/lib/shortform/server";
import { readOnlyGuard, studioOwner } from "@/lib/shortform/studio";

export const dynamic = "force-dynamic";
const parseIds = (s: string | null) => {
  try {
    const v = s ? JSON.parse(s) : [];
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};

export async function GET(req: NextRequest) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const rows = await prisma.shortFormCollection.findMany({ where: { sellerId: owner.sellerId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }] });
    return NextResponse.json({ items: rows.map((r) => ({ id: r.id, title: r.title, subtitle: r.subtitle, isActive: r.isActive, sortOrder: r.sortOrder, shortFormIds: parseIds(r.shortFormIds) })) });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}

/** 저장(새로 만들기·고치기) — id 가 있으면 고치기 */
export async function PUT(req: NextRequest) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const b = await req.json().catch(() => ({}));
    const title = String(b?.title ?? "").trim().slice(0, 40);
    if (!title) throw new ShortformError("컬렉션 이름을 입력해 주세요.");
    const ids = (Array.isArray(b?.shortFormIds) ? b.shortFormIds : []).map(String).slice(0, 30);
    const valid = ids.length ? await prisma.shortForm.findMany({ where: { id: { in: ids }, sellerId: owner.sellerId }, select: { id: true } }) : [];
    const validSet = new Set(valid.map((v) => v.id));
    const data = {
      title,
      subtitle: String(b?.subtitle ?? "").trim().slice(0, 80) || null,
      isActive: b?.isActive !== false,
      sortOrder: Math.round(Number(b?.sortOrder) || 0),
      shortFormIds: JSON.stringify(ids.filter((i: string) => validSet.has(i))),
    };
    if (b?.id) {
      const ex = await prisma.shortFormCollection.findFirst({ where: { id: String(b.id), sellerId: owner.sellerId } });
      if (!ex) throw new ShortformError("컬렉션을 찾을 수 없어요.", 404);
      await prisma.shortFormCollection.update({ where: { id: ex.id }, data });
      return NextResponse.json({ ok: true, id: ex.id });
    }
    const c = await prisma.shortFormCollection.create({ data: { ...data, sellerId: owner.sellerId } });
    return NextResponse.json({ ok: true, id: c.id }, { status: 201 });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const id = new URL(req.url).searchParams.get("id") ?? "";
    await prisma.shortFormCollection.deleteMany({ where: { id, sellerId: owner.sellerId } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
