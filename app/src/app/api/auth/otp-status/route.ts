import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { loginLockKeys, loginLockRemaining, recordLoginFail } from "@/lib/loginLock";
import {
  buildOtpauthUrl,
  buildQrDataUrl,
  formatManualKey,
  issuePendingSecret,
  resolveTotpSecret,
} from "@/lib/totp";

export const dynamic = "force-dynamic";

// 로그인 폼 보조 API — 이메일·비밀번호가 맞는 최고관리자 계정이면 Google OTP 필요 여부를 알려준다.
// 아직 OTP 를 등록하지 않은 계정에는 등록용 QR(10분 유효)을 함께 내려준다.
// 비밀번호가 틀리거나 최고관리자가 아니면 항상 { otpRequired: false } (계정 존재 여부 노출 안 함).
export async function POST(request: Request) {
  try {
    const { email, password, scope } = await request.json();
    if (!email || !password || (scope != null && scope !== "business")) {
      return NextResponse.json({ otpRequired: false });
    }

    // 비밀번호가 맞는지 알려 주는 API 라서 로그인과 같은 횟수 제한을 둔다(5번 틀리면 10분).
    // 로그인 실패 직후 이어서 부르므로 실패 횟수는 따로 센다(같은 시도를 두 번 세지 않게).
    const keys = loginLockKeys(String(email), request);
    const probeKeys = { account: "otp:" + keys.account, ip: keys.ip ? "otp:" + keys.ip : null };
    if (Math.max(loginLockRemaining(keys), loginLockRemaining(probeKeys)) > 0) return NextResponse.json({ otpRequired: false });

    const user = (await prisma.user.findUnique({
      where: { email: String(email) },
      select: {
        id: true,
        email: true,
        role: true,
        password: true,
        isActive: true,
        totpSecret: true,
      } as any,
    })) as any;

    if (
      !user ||
      !user.isActive ||
      user.role !== "SUPER_ADMIN" ||
      !user.password
    ) {
      recordLoginFail(probeKeys);
      return NextResponse.json({ otpRequired: false });
    }
    const valid = await bcrypt.compare(String(password), user.password);
    if (!valid) {
      recordLoginFail(probeKeys);
      return NextResponse.json({ otpRequired: false });
    }

    if (resolveTotpSecret(user.id, user.totpSecret)) {
      return NextResponse.json({ otpRequired: true, enrolled: true });
    }

    const secret = await issuePendingSecret(user.id);
    const otpauthUrl = buildOtpauthUrl(secret, user.email);
    const qrDataUrl = await buildQrDataUrl(otpauthUrl);
    return NextResponse.json({
      otpRequired: true,
      enrolled: false,
      qrDataUrl,
      manualKey: formatManualKey(secret),
    });
  } catch (e) {
    console.error("[otp-status] error", e);
    return NextResponse.json({ otpRequired: false });
  }
}
