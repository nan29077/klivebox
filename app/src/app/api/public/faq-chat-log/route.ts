import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const ROLES = new Set(["USER", "BOT"]);
const SOURCES = new Set(["TYPED", "FAQ_CLICK", "SYSTEM"]);
const MAX_MESSAGES_PER_CALL = 10;
const MAX_TEXT = 2000;

// POST: 문의하기 > 챗봇 FAQ 대화 기록 (비회원 포함, 인증 불필요)
// body: { sessionId, pagePath?, messages: [{ role, source, text, matched? }] }
// 기록 실패가 챗봇 사용을 막지 않도록 클라이언트는 응답을 기다리지 않는다.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const sessionId = String(body?.sessionId || "").trim();
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(sessionId)) {
      return NextResponse.json({ error: "sessionId 형식 오류" }, { status: 400 });
    }
    const raw: any[] = Array.isArray(body?.messages) ? body.messages.slice(0, MAX_MESSAGES_PER_CALL) : [];
    const messages = raw
      .map((m) => ({
        role: String(m?.role || "").toUpperCase(),
        source: String(m?.source || "TYPED").toUpperCase(),
        text: String(m?.text || "").trim().slice(0, MAX_TEXT),
        matched: typeof m?.matched === "boolean" ? m.matched : null,
      }))
      .filter((m) => ROLES.has(m.role) && SOURCES.has(m.source) && m.text.length > 0);
    if (messages.length === 0) return NextResponse.json({ ok: true, saved: 0 });

    const session = await auth().catch(() => null);
    const user = session?.user as any;
    const pagePath = String(body?.pagePath || "").slice(0, 255) || null;
    const userAgent = (req.headers.get("user-agent") || "").slice(0, 255) || null;

    await (prisma as any).faqChatMessage.createMany({
      data: messages.map((m) => ({
        sessionId,
        role: m.role,
        source: m.source,
        text: m.text,
        matched: m.role === "BOT" ? m.matched : null,
        userId: user?.id || null,
        userName: user?.name || null,
        userEmail: user?.email || null,
        pagePath,
        userAgent,
      })),
    });

    return NextResponse.json({ ok: true, saved: messages.length });
  } catch (e) {
    console.error("[faq-chat-log] 저장 실패", e);
    return NextResponse.json({ error: "기록 실패" }, { status: 500 });
  }
}
