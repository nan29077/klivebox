import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { setSettings } from "@/lib/settings";
import {
  getSeedpayForecast,
  SEEDPAY_FEE_RATE_KEY,
  SEEDPAY_SETTLE_DAYS_KEY,
} from "@/lib/seedpayPayoutForecast";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET: 시드페이(지급대행) 입금 예정 금액 — 최고관리자 전용
export async function GET() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }
  try {
    return NextResponse.json(await getSeedpayForecast());
  } catch (e: any) {
    console.error("[seedpay-forecast] 조회 오류:", e?.message ?? String(e));
    return NextResponse.json({ error: "입금 예정 금액을 계산하지 못했습니다." }, { status: 500 });
  }
}

// PUT: 계산 기준(정산 주기·수수료율) 저장 — 최고관리자 전용
export async function PUT(req: NextRequest) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const days = Number(body?.settleDays);
  const rate = Number(body?.feeRate);
  if (!Number.isInteger(days) || days < 0 || days > 60) {
    return NextResponse.json({ error: "정산 주기는 0~60 영업일 사이 정수로 입력해 주세요." }, { status: 400 });
  }
  if (!Number.isFinite(rate) || rate < 0 || rate >= 100) {
    return NextResponse.json({ error: "수수료율은 0 이상 100 미만으로 입력해 주세요." }, { status: 400 });
  }
  await setSettings({
    [SEEDPAY_SETTLE_DAYS_KEY]: String(days),
    [SEEDPAY_FEE_RATE_KEY]: String(Math.round(rate * 100) / 100),
  });
  return NextResponse.json(await getSeedpayForecast());
}
