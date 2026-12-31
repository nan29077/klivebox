import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// PUT: 팝업 수정
export async function PUT(request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  const id = parseInt(params.id);
  if (isNaN(id)) return NextResponse.json({ error: "잘못된 ID입니다." }, { status: 400 });

  const { title, imageUrl, linkUrl, isActive, order } = await request.json();
  if (typeof title === "string" && title.length > 191) return NextResponse.json({ error: "제목은 191자까지 쓸 수 있어요." }, { status: 400 });
  const popup = await prisma.popup.update({
    where: { id },
    data: {
      ...(title !== undefined && { title }),
      ...(imageUrl !== undefined && { imageUrl }),
      ...(linkUrl !== undefined && { linkUrl: linkUrl || null }),
      ...(isActive !== undefined && { isActive }),
      ...(order !== undefined && { order }),
    },
  }).catch((e) => { if (e?.code === "P2025") return null; throw e; });
  if (!popup) return NextResponse.json({ error: "이미 삭제된 팝업이에요. 새로고침해 주세요." }, { status: 404 });
  return NextResponse.json(popup);
}

// DELETE: 팝업 삭제
export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  const id = parseInt(params.id);
  if (isNaN(id)) return NextResponse.json({ error: "잘못된 ID입니다." }, { status: 400 });

  await prisma.popup.deleteMany({ where: { id } });
  return NextResponse.json({ success: true });
}
