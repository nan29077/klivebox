import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// 현재 로그인 사용자의 알림 목록 + 미읽음 개수 조회
export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ items: [], unreadCount: 0 });
  }

  const userId = session.user.id;
  const unread = () => prisma.notification.count({ where: { userId, isRead: false } });
  if (request.nextUrl.searchParams.get("count") === "1") {
    return NextResponse.json({ unreadCount: await unread() });
  }
  const before = request.nextUrl.searchParams.get("before");
  let cursor: { createdAt: Date; id: string } | undefined;
  if (before) {
    const [date, id] = before.split("~");
    const createdAt = new Date(date);
    if (!id || !/^[a-z0-9]{1,191}$/i.test(id) || !Number.isFinite(createdAt.getTime())) {
      return NextResponse.json({ error: "알림 목록을 새로고침해 주세요." }, { status: 400 });
    }
    cursor = { createdAt, id };
  }
  const [items, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: {
        userId,
        ...(cursor ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 31,
    }),
    unread(),
  ]);

  return NextResponse.json({
    items: items.slice(0, 30).map((n) => ({
      id: n.id,
      title: n.title,
      message: n.message,
      type: n.type,
      isRead: n.isRead,
      linkUrl: n.linkUrl,
      createdAt: n.createdAt.toISOString(),
    })),
    unreadCount,
    nextCursor: items.length > 30 ? `${items[29].createdAt.toISOString()}~${items[29].id}` : null,
  });
}
