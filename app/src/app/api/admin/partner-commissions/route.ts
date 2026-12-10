import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getMiddleSettleDays } from "@/lib/settings";
import {
  PARTNER_DEFAULT_RATE_KEY,
  getPartnerDefaultRate,
  normalizePartnerRate,
  partnerTablesReady,
  MAX_PARTNER_RATE,
} from "@/lib/partnerCommission";
import { loadPendingPartnerCommissions, sumBy } from "@/lib/commissionRules";

export const dynamic = "force-dynamic";

// 총판 자동 정산 (2026-11-22)
//  PUT  : 수익률 변경 — { defaultRate } 또는 { partnerUserId, rate } (rate=null 이면 기본값으로 되돌림)
//  POST : 자동 정산 생성 — { partnerUserId } → 정산 가능한 커미션을 묶어 총판 정산(승인됨) 1건 생성

async function requireAdmin() {
  const session = await auth();
  if (!session || session.user.role !== "SUPER_ADMIN") {
    return { error: NextResponse.json({ error: "권한이 없습니다." }, { status: 403 }) };
  }
  return { ok: true as const };
}

const NOT_READY = () =>
  NextResponse.json(
    { error: "총판 자동 정산 표가 아직 DB 에 없습니다. 배포 안내의 추가 SQL 을 먼저 실행해 주세요." },
    { status: 503 },
  );

export async function PUT(req: NextRequest) {
  const guard = await requireAdmin();
  if ("error" in guard) return guard.error;
  if (!(await partnerTablesReady())) return NOT_READY();

  const body = await req.json().catch(() => ({}));
  const { defaultRate, partnerUserId, rate } = body as {
    defaultRate?: unknown;
    partnerUserId?: string;
    rate?: unknown;
  };

  if (defaultRate !== undefined) {
    const v = normalizePartnerRate(defaultRate);
    if (v === null) {
      return NextResponse.json({ error: `기본 수익률은 0~${MAX_PARTNER_RATE}% 사이로 입력해 주세요.` }, { status: 400 });
    }
    await prisma.setting.upsert({
      where: { key: PARTNER_DEFAULT_RATE_KEY },
      create: { key: PARTNER_DEFAULT_RATE_KEY, value: String(v) },
      update: { value: String(v) },
    });
    return NextResponse.json({ success: true, defaultRate: v });
  }

  if (!partnerUserId) {
    return NextResponse.json({ error: "partnerUserId 가 필요합니다." }, { status: 400 });
  }
  const partner = await prisma.user.findUnique({ where: { id: partnerUserId }, select: { role: true } });
  if (!partner || partner.role !== "NODE") {
    return NextResponse.json({ error: "유효한 총판 계정이 아닙니다." }, { status: 400 });
  }

  if (rate === null || rate === "") {
    await (prisma as any).partnerRate.deleteMany({ where: { userId: partnerUserId } });
    return NextResponse.json({ success: true, rate: await getPartnerDefaultRate(), custom: false });
  }
  const v = normalizePartnerRate(rate);
  if (v === null) {
    return NextResponse.json({ error: `수익률은 0~${MAX_PARTNER_RATE}% 사이로 입력해 주세요.` }, { status: 400 });
  }
  await (prisma as any).partnerRate.upsert({
    where: { userId: partnerUserId },
    create: { userId: partnerUserId, commissionRate: v },
    update: { commissionRate: v },
  });
  return NextResponse.json({ success: true, rate: v, custom: true });
}

export async function POST(req: NextRequest) {
  const guard = await requireAdmin();
  if ("error" in guard) return guard.error;
  if (!(await partnerTablesReady())) return NOT_READY();

  const body = await req.json().catch(() => ({}));
  const { partnerUserId } = body as { partnerUserId?: string };
  if (!partnerUserId) return NextResponse.json({ error: "partnerUserId 가 필요합니다." }, { status: 400 });

  const partner = await prisma.user.findUnique({
    where: { id: partnerUserId },
    select: { role: true, isActive: true },
  });
  if (!partner || partner.role !== "NODE") {
    return NextResponse.json({ error: "유효한 총판 계정이 아닙니다." }, { status: 400 });
  }
  if (!partner.isActive) {
    return NextResponse.json({ error: "비활성화된 총판 계정입니다. 정산을 생성할 수 없습니다." }, { status: 400 });
  }

  const settleDays = await getMiddleSettleDays();
  const { releasable } = await loadPendingPartnerCommissions(prisma, settleDays, partnerUserId);
  if (releasable.length === 0) {
    return NextResponse.json({ error: "지금 정산할 수 있는 커미션이 없습니다. (정산일 전이거나 취소된 주문)" }, { status: 400 });
  }
  const total = Math.round(sumBy(releasable, "commissionAmount"));
  if (total <= 0) {
    return NextResponse.json(
      { error: "취소 차감액이 정산할 커미션보다 많아 지금은 정산할 금액이 없습니다. 다음 적립 후 함께 정산됩니다." },
      { status: 400 },
    );
  }

  const dates = releasable.map((c: any) => new Date(c.createdAt).getTime());
  const fmt = (t: number) =>
    new Date(t).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
  const periodLabel = `${fmt(Math.min(...dates))} ~ ${fmt(Math.max(...dates))}`;
  const ids = releasable.map((c: any) => c.id as string);

  try {
    const settlement = await prisma.$transaction(async (tx) => {
      const created = await (tx as any).nodeSettlement.create({
        data: {
          nodeUserId: partnerUserId,
          periodLabel,
          totalAmount: total,
          memo: `[자동 정산] 커미션 ${ids.length}건`,
          status: "APPROVED",
        },
      });
      // 조회 이후 다른 요청이 먼저 묶은 건이 있으면 금액이 어긋나므로 전부 되돌린다
      const r = await (tx as any).partnerCommission.updateMany({
        where: { id: { in: ids }, status: "PENDING" },
        data: { status: "CONFIRMED", settlementId: created.id },
      });
      if (r.count !== ids.length) throw new Error("CONCURRENT");
      return created;
    });
    return NextResponse.json({ success: true, settlement });
  } catch (e: any) {
    if (e?.message === "CONCURRENT") {
      return NextResponse.json({ error: "다른 요청이 먼저 처리했습니다. 새로고침 후 다시 확인해 주세요." }, { status: 409 });
    }
    console.error("[partner-commissions] 자동 정산 생성 실패:", e);
    return NextResponse.json({ error: "자동 정산 생성에 실패했습니다." }, { status: 500 });
  }
}
