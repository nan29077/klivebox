// 숏폼 공개·고정·순서·몰 노출 신청
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requestMall, setPublished } from "@/lib/shortform/service";
import { loadOwnedShortForm, shortformDemo, shortformErrorResponse, ShortformError } from "@/lib/shortform/server";
import { readOnlyGuard, studioOwner } from "@/lib/shortform/studio";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const b = await req.json().catch(() => ({}));
    const action = String(b?.action ?? "");
    if (action === "publish" || action === "unpublish") await setPublished(params.id, owner, action === "publish");
    else if (action === "pin" || action === "unpin") {
      await loadOwnedShortForm(params.id, owner);
      await prisma.shortForm.update({ where: { id: params.id }, data: { isPinned: action === "pin" } });
    } else if (action === "sort") {
      await loadOwnedShortForm(params.id, owner);
      const v = Math.max(-9999, Math.min(9999, Math.round(Number(b?.value) || 0)));
      await prisma.shortForm.update({ where: { id: params.id }, data: { sortOrder: v } });
    } else if (action === "mall") {
      if (owner.admin) throw new ShortformError("몰 숏폼은 승인 없이 바로 노출돼요. 공개 스위치를 켜 주세요.");
      await requestMall(params.id, owner);
    } else if (action === "mall-cancel") {
      const sf = await loadOwnedShortForm(params.id, owner);
      if (sf.mallStatus === "PENDING" || sf.mallStatus === "APPROVED")
        await prisma.shortForm.update({ where: { id: params.id }, data: { mallStatus: "NONE", mallReviewedAt: null } });
    } else throw new ShortformError("알 수 없는 요청이에요.");
    // 관리자(몰) 숏폼은 공개하면 몰에 바로 보이도록 승인 상태로 둔다
    if (owner.admin && (action === "publish" || action === "unpublish"))
      await prisma.shortForm.update({ where: { id: params.id }, data: { mallStatus: action === "publish" ? "APPROVED" : "NONE" } });
    const sf = await prisma.shortForm.findUnique({ where: { id: params.id }, select: { isPublished: true, isPinned: true, sortOrder: true, mallStatus: true } });
    return NextResponse.json({ ok: true, item: sf });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
