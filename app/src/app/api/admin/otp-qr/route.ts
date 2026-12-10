import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { buildOtpauthUrl, buildQrDataUrl, decryptSecret, formatManualKey, verifyEnrolledTotp } from "@/lib/totp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST { code } — 등록된 OTP 비밀키의 QR 을 다시 보여준다 (추가 기기·추가 관리자 등록용).
// 최고관리자(OTP 인증 완료 세션)만 가능하며, 비밀키 노출이므로 현재 OTP 코드를 한 번 더 확인한다.
// 방금 로그인에 쓴 코드는 재사용이 막히므로 다음 코드(30초 뒤)를 입력해야 한다.
export async function POST(req: NextRequest) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }
  try {
    const body = await req.json().catch(() => ({}));
    const code = String(body?.code || "").replace(/\D/g, "");
    if (code.length !== 6) return NextResponse.json({ error: "OTP 6자리를 입력해 주세요." }, { status: 400 });

    const user = (await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, email: true, totpSecret: true } as any,
    })) as { id: string; email: string; totpSecret: string | null } | null;
    const encrypted = user?.totpSecret;
    if (!user || !encrypted) {
      return NextResponse.json({ error: "이 계정에는 등록된 OTP 가 없습니다." }, { status: 400 });
    }

    const check = await verifyEnrolledTotp(user.id, encrypted, code);
    if (!check.ok) {
      const msg =
        check.reason === "LOCKED"
          ? "실패 횟수 초과로 잠겼습니다. 10분 후 다시 시도해 주세요."
          : "OTP 코드가 올바르지 않습니다. 방금 로그인에 쓴 코드는 사용할 수 없으니 다음 코드를 입력해 주세요.";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const secret = decryptSecret(encrypted);
    if (!secret) return NextResponse.json({ error: "비밀키를 복호화할 수 없습니다. AUTH_SECRET 이 바뀌었다면 재등록이 필요합니다." }, { status: 500 });

    const otpauthUrl = buildOtpauthUrl(secret, user.email);
    return NextResponse.json({
      qrDataUrl: await buildQrDataUrl(otpauthUrl),
      manualKey: formatManualKey(secret),
      account: user.email,
    });
  } catch (e: any) {
    console.error("[admin otp-qr]", e?.message || e);
    return NextResponse.json({ error: "QR 생성 중 오류가 발생했습니다." }, { status: 500 });
  }
}
