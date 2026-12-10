import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

// GET: 챗봇 FAQ 대화 목록 (최고관리자 전용)
// ?page=1&q=검색어&unmatched=1  — 세션(채팅창 1회) 단위로 묶어 최신순 반환
export async function GET(req: NextRequest) {
  const session = await auth();
  if ((session?.user as any)?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  try {
    const sp = req.nextUrl.searchParams;
    const page = Math.max(1, Number(sp.get("page")) || 1);
    const q = (sp.get("q") || "").trim();
    const unmatchedOnly = sp.get("unmatched") === "1";
    const db = (prisma as any).faqChatMessage;

    // 검색/필터에 맞는 세션 id 집합을 먼저 구한다
    let sessionFilter: string[] | null = null;
    if (q || unmatchedOnly) {
      const where: any = {};
      if (unmatchedOnly) where.matched = false;
      if (q) {
        where.OR = [
          { text: { contains: q } },
          { userName: { contains: q } },
          { userEmail: { contains: q } },
        ];
      }
      const hits: { sessionId: string }[] = await db.findMany({
        where,
        select: { sessionId: true },
        distinct: ["sessionId"],
      });
      sessionFilter = hits.map((h) => h.sessionId);
      if (sessionFilter.length === 0) {
        return NextResponse.json({ sessions: [], total: 0, page, pageSize: PAGE_SIZE });
      }
    }

    const groupWhere = sessionFilter ? { sessionId: { in: sessionFilter } } : {};
    const groups: { sessionId: string; _max: { createdAt: Date } }[] = await db.groupBy({
      by: ["sessionId"],
      where: groupWhere,
      _max: { createdAt: true },
      orderBy: { _max: { createdAt: "desc" } },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    });
    const totalGroups: { sessionId: string }[] = await db.groupBy({ by: ["sessionId"], where: groupWhere });
    const total = totalGroups.length;

    const ids = groups.map((g) => g.sessionId);
    const rows: any[] = ids.length
      ? await db.findMany({ where: { sessionId: { in: ids } }, orderBy: { createdAt: "asc" } })
      : [];

    const bySession = new Map<string, any[]>();
    for (const r of rows) {
      if (!bySession.has(r.sessionId)) bySession.set(r.sessionId, []);
      bySession.get(r.sessionId)!.push(r);
    }

    const sessions = ids.map((id) => {
      const msgs = bySession.get(id) || [];
      const first = msgs[0];
      const last = msgs[msgs.length - 1];
      const userMsgs = msgs.filter((m) => m.role === "USER");
      const withUser = msgs.find((m) => m.userId) || first;
      return {
        sessionId: id,
        startedAt: first?.createdAt?.toISOString?.() ?? null,
        lastAt: last?.createdAt?.toISOString?.() ?? null,
        userId: withUser?.userId ?? null,
        userName: withUser?.userName ?? null,
        userEmail: withUser?.userEmail ?? null,
        pagePath: first?.pagePath ?? null,
        firstQuestion: userMsgs[0]?.text ?? "",
        questionCount: userMsgs.length,
        typedCount: userMsgs.filter((m) => m.source === "TYPED").length,
        unmatchedCount: msgs.filter((m) => m.role === "BOT" && m.matched === false).length,
        messages: msgs.map((m) => ({
          id: m.id,
          role: m.role,
          source: m.source,
          text: m.text,
          matched: m.matched,
          createdAt: m.createdAt.toISOString(),
        })),
      };
    });

    return NextResponse.json({ sessions, total, page, pageSize: PAGE_SIZE });
  } catch (e) {
    console.error("[admin/faq-chat-logs] 조회 실패", e);
    return NextResponse.json({ error: "대화 기록을 불러오지 못했습니다." }, { status: 500 });
  }
}
