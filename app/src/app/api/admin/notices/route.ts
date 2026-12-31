import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });
  if ((session.user as any).role !== "SUPER_ADMIN") return NextResponse.json({ error: "권한 없음" }, { status: 403 });

  const notices = await prisma.notice.findMany({ orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }] });
  return NextResponse.json(notices);
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });
  if ((session.user as any).role !== "SUPER_ADMIN") return NextResponse.json({ error: "권한 없음" }, { status: 403 });

  const body = await req.json();
  const { title, content, imageUrl, fileUrl, fileName, isActive, isPinned } = body;
  if (!title?.trim() || !content?.trim()) return NextResponse.json({ error: "제목과 내용은 필수입니다" }, { status: 400 });
  if (title.trim().length > 191) return NextResponse.json({ error: "제목은 191자까지 쓸 수 있어요." }, { status: 400 });

  const notice = await prisma.notice.create({
    data: {
      title: title.trim(),
      content: content.trim(),
      imageUrl: imageUrl?.trim() || null,
      fileUrl: fileUrl?.trim() || null,
      fileName: fileName?.trim() || null,
      isActive: isActive !== false,
      isPinned: isPinned === true,
    },
  });
  return NextResponse.json(notice);
}
