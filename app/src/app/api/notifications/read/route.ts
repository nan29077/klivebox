import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// 클라이언트가 실제로 가져온 알림 ID만 읽음 처리한다.
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "인증 필요" }, { status: 401 });

  const body = await req.json().catch(() => null);
  if (!Array.isArray(body?.ids) || body.ids.length > 100 || body.ids.some((id: unknown) => typeof id !== "string" || !id || id.length > 191)) {
    return NextResponse.json({ error: "읽음 처리할 알림을 확인해 주세요." }, { status: 400 });
  }
  const ids: string[] = [...new Set<string>(body.ids)];
  if (!ids.length) return NextResponse.json({ success: true });
  await prisma.notification.updateMany({
    where: {
      userId: session.user.id,
      isRead: false,
      id: { in: ids },
    },
    data: { isRead: true },
  });

  return NextResponse.json({ success: true });
}
