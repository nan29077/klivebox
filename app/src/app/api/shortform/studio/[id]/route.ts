// 숏폼 한 개 — 편집 내용 보기(GET) · 저장(PATCH) · 삭제(DELETE)
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { saveShortFormDraft } from "@/lib/shortform/service";
import { loadOwnedShortForm, shortformDemo, shortformErrorResponse } from "@/lib/shortform/server";
import { readOnlyGuard, studioDetail, studioOwner } from "@/lib/shortform/studio";
import { getTranscript } from "@/lib/shortform/transcript";

export const dynamic = "force-dynamic";
type Ctx = { params: { id: string } };

export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const sf = await loadOwnedShortForm(params.id, owner);
    const detail = await studioDetail(sf);
    const transcript = sf.sourceId ? await getTranscript(sf.sourceType, sf.sourceId).catch(() => null) : null;
    return NextResponse.json({ item: detail, transcript });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const b = await req.json().catch(() => ({}));
    const sf = await saveShortFormDraft(params.id, owner, { title: b?.title, description: b?.description, editSpec: b?.editSpec });
    return NextResponse.json({ ok: true, updatedAt: sf.updatedAt });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    await loadOwnedShortForm(params.id, owner);
    await prisma.shortForm.deleteMany({ where: { id: params.id } });
    await prisma.shortFormStatDaily.deleteMany({ where: { shortFormId: params.id } });
    await prisma.shortFormLike.deleteMany({ where: { shortFormId: params.id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
