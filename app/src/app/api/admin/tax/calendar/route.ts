import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { TAX_CALENDAR_EVENTS, dDayLevel, dDayNumber, nextOccurrence } from "@/lib/taxAdmin";

async function requireSuperAdmin() {
  const session = await auth();
  if (!session) return { error: NextResponse.json({ error: "로그인 필요" }, { status: 401 }) };
  if (session.user?.role !== "SUPER_ADMIN") {
    return { error: NextResponse.json({ error: "최고관리자만 접근 가능" }, { status: 403 }) };
  }
  return { session };
}

// GET — 세무 캘린더 D-Day 목록
export async function GET() {
  const auth_ = await requireSuperAdmin();
  if (auth_.error) return auth_.error;

  const today = new Date();
  const occurrences = TAX_CALENDAR_EVENTS.map((def) => {
    const { due, year } = nextOccurrence(def, today);
    return { def, due, year };
  });

  const checks = await (prisma as any).taxCalendarCheck
    .findMany({ where: { OR: occurrences.map((o) => ({ year: o.year, eventKey: o.def.key })) } })
    .catch(() => [] as any[]);
  const checkMap = new Map<string, any>(checks.map((c: any) => [`${c.year}:${c.eventKey}`, c]));

  const events = occurrences.map(({ def, due, year }) => {
    const days = dDayNumber(due, today);
    const check = checkMap.get(`${year}:${def.key}`);
    return {
      key: def.key,
      label: def.label,
      description: def.description,
      submitTo: def.submitTo,
      due: due.toISOString(),
      year,
      dDay: days,
      level: dDayLevel(days),
      isDone: !!check?.isDone,
    };
  });

  events.sort((a, b) => a.dDay - b.dDay);

  return NextResponse.json({ events });
}

// POST — 처리완료 체크 토글
export async function POST(req: NextRequest) {
  const auth_ = await requireSuperAdmin();
  if (auth_.error) return auth_.error;

  const { year, eventKey, isDone } = await req.json();
  if (!year || !eventKey) return NextResponse.json({ error: "year, eventKey 필수" }, { status: 400 });

  try {
    const check = await (prisma as any).taxCalendarCheck.upsert({
      where: { year_eventKey: { year, eventKey } },
      create: { year, eventKey, isDone: !!isDone, doneAt: isDone ? new Date() : null },
      update: { isDone: !!isDone, doneAt: isDone ? new Date() : null },
    });
    return NextResponse.json({ check });
  } catch (e) {
    return NextResponse.json(
      { error: "저장 실패 — 스키마 마이그레이션이 아직 적용되지 않았을 수 있습니다." },
      { status: 500 }
    );
  }
}
