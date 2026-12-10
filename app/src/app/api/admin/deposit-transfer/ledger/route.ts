import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getBalanceLedger } from "@/lib/bankBalanceLedger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET: 출금계좌 입금·출금 내역 (잔액 기준 역산, 최근 7일) — 최고관리자 전용
export async function GET() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }
  try {
    return NextResponse.json(await getBalanceLedger(7));
  } catch (e: any) {
    console.error("[deposit-transfer/ledger] 조회 오류:", e?.message ?? String(e));
    return NextResponse.json({ error: "입금 내역을 계산하지 못했습니다." }, { status: 500 });
  }
}
