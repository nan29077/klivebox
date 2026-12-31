import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// GET: 활성 팝업 목록 (프론트엔드용)
export async function GET() {
  const popups = await prisma.popup.findMany({
    where: { isActive: true },
    orderBy: { order: "asc" },
  });
  return NextResponse.json(popups);
}

// POST: 팝업 생성 (관리자만)
export async function POST(request: Request) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  const { title, imageUrl, linkUrl, isActive, order } = await request.json();
  if (!title || !imageUrl) {
    return NextResponse.json({ error: "제목과 이미지 URL은 필수입니다." }, { status: 400 });
  }

  if (typeof title === "string" && title.length > 191) return NextResponse.json({ error: "제목은 191자까지 쓸 수 있어요." }, { status: 400 });

  const popup = await prisma.popup.create({
    data: { title, imageUrl, linkUrl: linkUrl || null, isActive: isActive ?? true, order: order ?? 0 },
  });
  return NextResponse.json(popup);
}
