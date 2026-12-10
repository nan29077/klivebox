import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { verifyEnrolledTotp } from "@/lib/totp";

export const dynamic = "force-dynamic";

// POST: 정산 가능 금액 +/- 수기 조정 (SELLER / MIDDLE_ADMIN / BRAND_ADMIN)
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session || (session.user as any).role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const { recipientType, userId, amount, reason, totpCode } = body as {
    recipientType?: string;
    userId?: string;
    amount?: number;
    reason?: string;
    totpCode?: string;
  };

  if (!recipientType || !userId || amount == null) {
    return NextResponse.json({ error: "recipientType, userId, amount 필수" }, { status: 400 });
  }

  if (!reason || !String(reason).trim()) {
    return NextResponse.json({ error: "조정 사유(reason)는 필수입니다." }, { status: 400 });
  }

  const validTypes = ["SELLER", "MIDDLE_ADMIN", "BRAND_ADMIN"];
  if (!validTypes.includes(recipientType)) {
    return NextResponse.json({ error: "유효하지 않은 recipientType" }, { status: 400 });
  }

  if (!Number.isInteger(Number(amount))) {
    return NextResponse.json({ error: "amount는 정수여야 합니다." }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, name: true },
  });

  if (!user) {
    return NextResponse.json({ error: "사용자를 찾을 수 없습니다." }, { status: 404 });
  }

  const adminId = (session.user as any).id;

  // TOTP 재인증 (balance-adjustment 목적 네임스페이스로 분리)
  const admin = await prisma.user.findUnique({
    where: { id: adminId },
    select: { totpSecret: true },
  });
  if (!admin?.totpSecret) {
    return NextResponse.json({ error: "관리자 OTP가 등록되지 않았습니다." }, { status: 403 });
  }
  const totpCheck = await verifyEnrolledTotp(
    adminId,
    admin.totpSecret as string,
    String(totpCode ?? ""),
    "balance-adjustment",
  );
  if (!totpCheck.ok) {
    const msg =
      totpCheck.reason === "LOCKED"
        ? "OTP 실패 횟수 초과로 일시 잠금되었습니다."
        : "OTP 코드가 올바르지 않습니다.";
    return NextResponse.json({ error: msg, totpFailed: true }, { status: 403 });
  }

  await (prisma as any).manualSettlement.create({
    data: {
      recipientType,
      recipientId: userId,
      amount: Number(amount),
      memo: String(reason).trim(),
      status: "PAID",
      adminId,
    },
  });

  return NextResponse.json({ success: true });
}
