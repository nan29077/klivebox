import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { DEFAULT_MT_TEMPLATE } from "@/lib/moTemplate";

export const dynamic = "force-dynamic";

/** 관리자 시스템 설정에서 사용하는 Setting 키 */
const KEY_MT_DEFAULT_TEMPLATE = "mo.defaultTemplate";

// GET: 기본 MT 감사 문구 조회
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "최고관리자만 접근할 수 있습니다." }, { status: 403 });
    }

    const row = await prisma.setting.findUnique({
      where: { key: KEY_MT_DEFAULT_TEMPLATE },
      select: { value: true },
    });

    return NextResponse.json({
      mtDefaultTemplate: row?.value ?? DEFAULT_MT_TEMPLATE,
      isCustom: !!row?.value,
    });
  } catch (e: any) {
    console.error("[system-settings GET]", e?.message ?? e);
    return NextResponse.json({ error: "처리 중 오류가 발생했습니다." }, { status: 500 });
  }
}

// PATCH: 기본 MT 감사 문구 저장
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "최고관리자만 수정할 수 있습니다." }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const raw = typeof body.mtDefaultTemplate === "string" ? body.mtDefaultTemplate.trim() : null;

    if (raw === null) {
      return NextResponse.json({ error: "mtDefaultTemplate 값이 필요합니다." }, { status: 400 });
    }

    if (raw === "") {
      // 빈 값으로 보내면 커스텀 설정 삭제 (코드 기본값으로 돌아감)
      await prisma.setting.deleteMany({ where: { key: KEY_MT_DEFAULT_TEMPLATE } });
      return NextResponse.json({ mtDefaultTemplate: DEFAULT_MT_TEMPLATE, isCustom: false });
    }

    await prisma.setting.upsert({
      where: { key: KEY_MT_DEFAULT_TEMPLATE },
      create: { key: KEY_MT_DEFAULT_TEMPLATE, value: raw.slice(0, 1000) },
      update: { value: raw.slice(0, 1000) },
    });

    return NextResponse.json({ mtDefaultTemplate: raw.slice(0, 1000), isCustom: true });
  } catch (e: any) {
    console.error("[system-settings PATCH]", e?.message ?? e);
    return NextResponse.json({ error: "처리 중 오류가 발생했습니다." }, { status: 500 });
  }
}
