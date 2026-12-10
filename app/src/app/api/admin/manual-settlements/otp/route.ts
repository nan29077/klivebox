import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { sendManualSettlementOtp } from "@/lib/manualSettlementOtp";

export const dynamic = "force-dynamic";

// POST: 수기 정산 지급 전 휴대폰 인증번호 발송 (SUPER_ADMIN 전용, 허용 번호만)
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session || (session.user as any).role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const phone = String(body?.phone || "");
    const adminId = (session.user as any).id as string;

    const result = await sendManualSettlementOtp(adminId, phone);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({
      success: true,
      maskedPhone: result.maskedPhone,
      expiresAt: result.expiresAt,
    });
  } catch (error) {
    console.error("Manual settlement OTP send error:", error);
    return NextResponse.json({ error: "인증번호 발송 중 오류가 발생했습니다." }, { status: 500 });
  }
}
