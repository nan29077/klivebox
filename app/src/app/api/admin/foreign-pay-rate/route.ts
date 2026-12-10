import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { setSettings } from "@/lib/settings";
import { ARON_CURRENCIES, ARON_RATE_KEYS, ARON_RATE_RANGE, type AronCurrency } from "@/lib/aron";

export const dynamic = "force-dynamic";

// PUT: 알리·유니온 해외결제 고정환율 저장 (최고관리자 전용). body: { currency: "CNY"|"USD", rate: number | null }
// null·빈 값이면 그 통화 설정을 지워 결제창에서 내린다.
export async function PUT(req: NextRequest) {
  try {
    const session = await auth();
    if (!session || session.user.role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
    }
    const body = await req.json().catch(() => ({}));
    const currency = String(body?.currency || "").toUpperCase() as AronCurrency;
    if (!ARON_CURRENCIES.includes(currency)) {
      return NextResponse.json({ error: "지원하지 않는 통화입니다" }, { status: 400 });
    }
    const key = ARON_RATE_KEYS[currency];
    const raw = body?.rate;

    if (raw === null || raw === undefined || raw === "") {
      await prisma.setting.deleteMany({ where: { key } });
      return NextResponse.json({ currency, rate: null });
    }

    const n = Math.round(parseFloat(String(raw)) * 100) / 100;
    // 터무니없는 값(단위 착오 등)을 막는다.
    const [min, max] = ARON_RATE_RANGE[currency];
    if (!Number.isFinite(n) || n < min || n > max) {
      return NextResponse.json({ error: `${currency} 환율은 ${min}~${max}원 사이로 입력해 주세요` }, { status: 400 });
    }
    await setSettings({ [key]: String(n) });
    return NextResponse.json({ currency, rate: n });
  } catch {
    return NextResponse.json({ error: "환율 저장 실패" }, { status: 500 });
  }
}
