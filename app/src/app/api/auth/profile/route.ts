import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isAvatarUrl } from "@/lib/avatarUrl";

export async function PATCH(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = (await req.json().catch(() => null)) ?? {};
    const name = typeof body.name === "string" ? body.name.trim() : undefined;
    const avatar: unknown = body.avatar ?? undefined;
    if (name !== undefined && (name.length < 1 || name.length > 50)) {
      return NextResponse.json({ error: "이름은 1~50자로 입력해 주세요" }, { status: 400 });
    }
    if (avatar !== undefined && !isAvatarUrl(avatar)) {
      return NextResponse.json({ error: "프로필 사진 주소가 올바르지 않습니다" }, { status: 400 });
    }
    const updated = await prisma.user.update({
      where: { id: session.user.id },
      data: {
        ...(name !== undefined && { name }),
        ...(avatar !== undefined && { avatar }),
      },
      select: { id: true, name: true, email: true, avatar: true },
    });
    return NextResponse.json({ success: true, user: updated });
  } catch (error: any) {
    console.error("Profile update error:", error);
    return NextResponse.json({ error: "업데이트에 실패했습니다" }, { status: 500 });
  }
}
