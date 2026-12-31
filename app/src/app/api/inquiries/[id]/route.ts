import { transactionWithRetry } from "@/lib/txRetry";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { CONSULT_NOTE_MAX, cleanConsultStatus } from "@/lib/inquirySource";

export const dynamic = "force-dynamic";

// 최고관리자: 가입 상담 상태 변경 / 상담 메모 추가 (둘 중 하나 이상)
//   body: { status?: ConsultStatus, note?: string }
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  const user = session?.user as any;
  if (!user || user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const hasStatus = body?.status !== undefined && body?.status !== null && body?.status !== "";
  const nextStatus = hasStatus ? cleanConsultStatus(body.status) : null;
  if (hasStatus && !nextStatus) {
    return NextResponse.json({ error: "알 수 없는 상태입니다." }, { status: 400 });
  }
  const note =
    typeof body?.note === "string" ? body.note.replace(/\r\n/g, "\n").trim().slice(0, CONSULT_NOTE_MAX) : "";
  if (!nextStatus && !note) {
    return NextResponse.json({ error: "바꿀 상태나 메모를 입력해주세요." }, { status: 400 });
  }

  try {
    const result = await transactionWithRetry(prisma, async (tx) => {
      const cur = await tx.inquiry.findUnique({ where: { id: params.id }, select: { id: true, status: true } });
      if (!cur) return null;
      const statusChanged = !!nextStatus && nextStatus !== cur.status;
      if (!statusChanged && !note) return { unchanged: true as const, conflict: false as const };

      if (statusChanged) {
        // 다른 관리자가 그 사이 상태를 바꿨으면 덮어쓰지 않는다
        const r = await tx.inquiry.updateMany({
          where: { id: cur.id, status: cur.status },
          data: { status: nextStatus!, statusChangedAt: new Date() },
        });
        if (r.count === 0) return { conflict: true as const };
      }
      await tx.inquiryNote.create({
        data: {
          inquiryId: cur.id,
          authorId: user.id ?? null,
          authorName: user.name ?? null,
          content: note || null,
          statusFrom: statusChanged ? cur.status : null,
          statusTo: statusChanged ? nextStatus : null,
        },
      });
      return { unchanged: false as const, conflict: false as const };
    });

    if (!result) return NextResponse.json({ error: "문의를 찾을 수 없습니다." }, { status: 404 });
    if (result.conflict) {
      return NextResponse.json({ error: "다른 관리자가 방금 상태를 바꿨어요. 새로고침 후 다시 확인해주세요." }, { status: 409 });
    }

    const inquiry = await prisma.inquiry.findUnique({
      where: { id: params.id },
      include: { notes: { orderBy: { createdAt: "asc" } } },
    });
    return NextResponse.json({ ok: true, unchanged: "unchanged" in result ? result.unchanged : false, inquiry });
  } catch {
    return NextResponse.json({ error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}
