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
  const popup = await prisma.popup.update({
    where: { id },
    data: {
      ...(title !== undefined && { title }),
      ...(imageUrl !== undefined && { imageUrl }),
      ...(linkUrl !== undefined && { linkUrl: linkUrl || null }),
      ...(isActive !== undefined && { isActive }),
      ...(order !== undefined && { order }),
    },
  });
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

  await prisma.popup.delete({ where: { id } });
  return NextResponse.json({ success: true });
}
