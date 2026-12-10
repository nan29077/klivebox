import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import {
  ALIMTALK_PRICE_PER_MSG_KEY,
  getAlimtalkPricePerMsg,
  setSettings,
} from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 알림톡 발송 단가(원/건) 설정.
// 2026-12-03: 조회·변경 모두 최고관리자 전용 (예전에는 조회를 MIDDLE_ADMIN 에도 허용),
// 단가는 충전 시 크레딧 환산(floor(충전액/단가))에 쓰인다.
export async function GET() {
  const session = await auth();
  const role = (session?.user as any)?.role;
  if (!session || role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
  }
  return NextResponse.json({ pricePerMsg: await getAlimtalkPricePerMsg() });
}

export async function PUT(req: NextRequest) {
  const session = await auth();
  if (!session || (session.user as any).role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const price = Number(body?.pricePerMsg);
  if (!Number.isInteger(price) || price < 1 || price > 1000) {
    return NextResponse.json(
      { error: "단가는 1원 이상 1,000원 이하의 정수여야 합니다." },
      { status: 400 },
    );
  }

  await setSettings({ [ALIMTALK_PRICE_PER_MSG_KEY]: String(price) });
  return NextResponse.json({ pricePerMsg: price });
}
