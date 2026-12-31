import { randomAccountAvatar } from "@/lib/defaults";
import { partnerCodeOf } from "@/lib/partnerLink";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { forgetAccountState } from "@/lib/sessionGuard";
import bcrypt from "bcryptjs";
import { createNotification } from "@/lib/notifications";
import { PARTNER_ENABLED } from "@/lib/accountLabels";

// SUPER_ADMIN 가드 헬퍼
async function guard() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }
  return null;
}

// GET: 파트너 목록 조회
export async function GET() {
  const denied = await guard();
  if (denied) return denied;

  const middleAdmins = await prisma.middleAdminProfile.findMany({
    include: {
      user: { select: { name: true, email: true, isActive: true, createdAt: true } },
      _count: { select: { brands: true, sellers: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ middleAdmins });
}

// POST: 파트너 등록 (계정 + 프로필 동시 생성)
export async function POST(request: Request) {
  const denied = await guard();
  if (denied) return denied;

  try {
    const body = await request.json();
    const { name, email, password, contactPhone } = body;

    if (!name || !email || !password) {
      return NextResponse.json(
        { error: "이름, 이메일, 비밀번호는 필수입니다." },
        { status: 400 }
      );
    }

    // 이메일 중복 확인
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json(
        { error: "이미 사용 중인 이메일입니다." },
        { status: 400 }
      );
    }

    if (typeof password !== "string" || password.length < 8) {
      return NextResponse.json({ error: "비밀번호는 8자 이상으로 입력해 주세요." }, { status: 400 });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const user = await prisma.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
        role: "MIDDLE_ADMIN",
        avatar: randomAccountAvatar(),
        isActive: true,
        middleAdminProfile: {
          create: {
            name,
            contactPhone: contactPhone || null,
          },
        },
      },
      include: { middleAdminProfile: true },
    });

    // 2026-11-26 K 라이브 박스: 만들 때 파트너 코드(셀러 가입용)도 발급. 응답에 비밀번호(암호화 값)는 싣지 않는다
    const partnerCode = await partnerCodeOf(prisma, user.id).catch(() => null);
    return NextResponse.json({
      success: true,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      middleAdmin: user.middleAdminProfile,
      partnerCode,
    });
  } catch (error) {
    console.error("Middle admin registration error:", error);
    return NextResponse.json(
      { error: "파트너 등록에 실패했습니다." },
      { status: 500 }
    );
  }
}

// PUT: 파트너 정보 수정 (이름/연락처/활성여부)
export async function PUT(request: Request) {
  const denied = await guard();
  if (denied) return denied;

  try {
    const body = await request.json();
    const { middleAdminId, name, contactPhone, isActive, isApproved, commissionRate } = body;

    if (!middleAdminId) {
      return NextResponse.json(
        { error: "파트너 ID가 필요합니다." },
        { status: 400 }
      );
    }

    const profileData: Record<string, unknown> = {};
    if (name !== undefined) profileData.name = name;
    if (contactPhone !== undefined) profileData.contactPhone = contactPhone || null;
    if (isActive !== undefined) profileData.isActive = isActive;
    if (isApproved !== undefined) profileData.isApproved = isApproved;
    if (commissionRate !== undefined) {
      const c = Number(commissionRate);
      profileData.commissionRate = Number.isFinite(c) && c >= 0 && c <= 100 ? c : 0;
    }

    const before = isApproved !== undefined ? await prisma.middleAdminProfile.findUnique({ where: { id: middleAdminId }, select: { isApproved: true } }) : null;
    const middleAdmin = await prisma.middleAdminProfile.update({
      where: { id: middleAdminId },
      data: profileData,
    });
    // 2026-11-28 K 라이브 박스: 직접 가입 신청한 파트너를 승인하면 본인에게 알림
    if (PARTNER_ENABLED && isApproved === true && before && before.isApproved === false) {
      await createNotification({ userId: middleAdmin.userId, title: "파트너 승인 완료", message: "파트너 가입이 승인됐어요. 이제 파트너 코드·상품 등록·소속 셀러 관리를 쓸 수 있어요.", type: "system", linkUrl: "/middle" });
    }

    // 활성여부는 로그인 계정에도 함께 반영
    if (isActive !== undefined) {
      await prisma.user.update({
        where: { id: middleAdmin.userId },
        data: { isActive },
      });
      forgetAccountState(middleAdmin.userId); // 2026-12-03: 정지·해제를 로그인 상태 확인에 바로 반영
    }

    return NextResponse.json({ success: true, middleAdmin });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "수정 실패" }, { status: 500 });
  }
}
