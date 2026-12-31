import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });
  if ((session.user as any).role !== "SUPER_ADMIN") return NextResponse.json({ error: "권한 없음" }, { status: 403 });

  const id = parseInt(params.id);
  if (isNaN(id)) return NextResponse.json({ error: "잘못된 ID" }, { status: 400 });

  const body = await req.json();
  const { title, content, imageUrl, fileUrl, fileName, isActive, isPinned } = body;
  if (!title?.trim() || !content?.trim()) return NextResponse.json({ error: "제목과 내용은 필수입니다" }, { status: 400 });
  if (title.trim().length > 191) return NextResponse.json({ error: "제목은 191자까지 쓸 수 있어요." }, { status: 400 });

  const notice = await prisma.notice.update({
    where: { id },
    data: {
      title: title.trim(),
      content: content.trim(),
      imageUrl: imageUrl?.trim() || null,
      fileUrl: fileUrl?.trim() || null,
      fileName: fileName?.trim() || null,
      isActive: isActive !== false,
      isPinned: isPinned === true,
    },
  }).catch((e) => { if (e?.code === "P2025") return null; throw e; });
  if (!notice) return NextResponse.json({ error: "이미 삭제된 공지예요. 새로고침해 주세요." }, { status: 404 });
  return NextResponse.json(notice);
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });
  if ((session.user as any).role !== "SUPER_ADMIN") return NextResponse.json({ error: "권한 없음" }, { status: 403 });

  const id = parseInt(params.id);
  if (isNaN(id)) return NextResponse.json({ error: "잘못된 ID" }, { status: 400 });

  await prisma.notice.deleteMany({ where: { id } });
  return NextResponse.json({ ok: true });
}
