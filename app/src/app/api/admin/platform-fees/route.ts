import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getPlatformFees } from "@/lib/settlement";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET: 현재 역할별 플랫폼 수수료율 반환
// 2026-12-03: 비로그인·구매자에게는 수수료율을 보여 주지 않는다(화면에서 이 조회를 쓰는 곳은 없음 — 관리 화면은 서버에서 직접 읽는다)
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    if (session.user.role === "BUYER") return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
    const fees = await getPlatformFees();
    const row = await (prisma as any).platformFeeSettings.findFirst({ orderBy: { id: "asc" } });
    return NextResponse.json({
      ...fees,
      mentorCommissionRate: Number(row?.mentorCommissionRate ?? 1),
    });
  } catch {
    return NextResponse.json({ error: "수수료 설정을 불러올 수 없습니다" }, { status: 500 });
  }
}

// PUT: 역할별 플랫폼 수수료율 업데이트 (최고관리자 전용)
export async function PUT(req: NextRequest) {
  try {
    const session = await auth();
    if (!session || session.user.role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const parseRate = (v: any): number | null => {
      const n = typeof v === "string" ? parseFloat(v) : v;
      if (!Number.isFinite(n) || n < 0 || n > 100) return null;
      return Math.round(n * 100) / 100; // 소수 둘째자리까지
    };

    const sellerFeeRate = parseRate(body.sellerFeeRate);
    const middleAdminFeeRate = parseRate(body.middleAdminFeeRate);
    const brandFeeRate = parseRate(body.brandFeeRate);
    // 화면에는 노드 수수료 칸이 없다. 보내지 않으면 저장된 값을 그대로 둔다.
    const nodeProvided = body.nodeFeeRate !== undefined && body.nodeFeeRate !== null && body.nodeFeeRate !== "";
    const parsedNode = nodeProvided ? parseRate(body.nodeFeeRate) : undefined;

    if (sellerFeeRate === null || middleAdminFeeRate === null || brandFeeRate === null || parsedNode === null) {
      return NextResponse.json({ error: "수수료율은 0~100 사이의 숫자여야 합니다" }, { status: 400 });
    }

    const existing = await (prisma as any).platformFeeSettings.findFirst({ orderBy: { id: "asc" } });
    const nodeFeeRate = parsedNode ?? (existing ? Number(existing.nodeFeeRate ?? 5) : 5);
    if (existing) {
      await (prisma as any).platformFeeSettings.update({
        where: { id: existing.id },
        data: { sellerFeeRate, middleAdminFeeRate, brandFeeRate, nodeFeeRate },
      });
    } else {
      await (prisma as any).platformFeeSettings.create({
        data: { sellerFeeRate, middleAdminFeeRate, brandFeeRate, nodeFeeRate },
      });
    }

    const fees = await getPlatformFees();
    return NextResponse.json(fees);
  } catch {
    return NextResponse.json({ error: "수수료 설정 저장 실패" }, { status: 500 });
  }
}
