import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  NON_BUSINESS_ANNUAL_THRESHOLD,
  NON_BUSINESS_MONTHLY_THRESHOLD,
  getSellerPeriodAggregates,
  yearRange,
} from "@/lib/taxAdmin";

async function requireSuperAdmin() {
  const session = await auth();
  if (!session) return { error: NextResponse.json({ error: "로그인 필요" }, { status: 401 }) };
  if (session.user?.role !== "SUPER_ADMIN") {
    return { error: NextResponse.json({ error: "최고관리자만 접근 가능" }, { status: 403 }) };
  }
  return { session };
}

// GET: 셀러 세무 유형 현황 (탭1)
export async function GET() {
  const auth_ = await requireSuperAdmin();
  if (auth_.error) return auth_.error;

  // 2026-12-08 2차: 채널 방송실(숨은 계정)은 세무 셀러 목록에서 뺀다 — 매출은 채널 주인(파트너·에이전시) 쪽에서 본다
  const slotIds = await import("@/lib/liveChannel").then((m) => m.channelSlotIds()).catch(() => [] as string[]);
  const sellers = await prisma.sellerProfile.findMany({
    ...(slotIds.length ? { where: { id: { notIn: slotIds } } } : {}),
    select: {
      id: true,
      shopName: true,
      businessRegistrationNo: true,
      isBusinessOperator: true,
      totalSales: true,
      commissionRate: true,
      user: { select: { email: true } },
      // 신규 필드 — 마이그레이션 전에는 select 자체가 실패할 수 있어 아래에서 방어
      // @ts-ignore
      taxType: true,
      // @ts-ignore
      taxInvoiceEmail: true,
    },
    orderBy: { createdAt: "desc" },
  }).catch(async () => {
    // 마이그레이션 미적용 환경(taxType 컬럼 없음) 폴백 — 신규 필드 없이 조회
    return prisma.sellerProfile.findMany({
      select: {
        id: true,
        shopName: true,
        businessRegistrationNo: true,
        isBusinessOperator: true,
        totalSales: true,
        commissionRate: true,
        user: { select: { email: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  });

  const migrated = sellers.length > 0 && Object.prototype.hasOwnProperty.call(sellers[0], "taxType");

  // 연간 누적 판매액(비사업자 경보 판정용)
  const { start, end } = yearRange(new Date().getFullYear());
  let aggMap = new Map<string, any>();
  try {
    aggMap = await getSellerPeriodAggregates(prisma, { start, end });
  } catch {
    // ignore — 경보 배지 없이도 목록은 표시
  }

  // 누적 판매액: SellerProfile.totalSales 칸은 갱신하는 곳이 없어 늘 0이었다. 주문 집계(취소 차감 확정액)로 계산한다.
  let lifetimeMap = new Map<string, any>();
  try {
    lifetimeMap = await getSellerPeriodAggregates(prisma, { start: new Date(2000, 0, 1), end: new Date(Date.now() + 86400000) });
  } catch {
    // ignore — 실패하면 저장된 값으로 표시
  }

  const result = sellers.map((s: any) => {
    const annual = aggMap.get(s.id)?.confirmedAmount ?? 0;
    const taxType = migrated ? s.taxType || "INDIVIDUAL" : "INDIVIDUAL";
    const isAlert = taxType === "INDIVIDUAL" && annual > NON_BUSINESS_ANNUAL_THRESHOLD;
    return {
      id: s.id,
      shopName: s.shopName,
      email: s.user?.email || "",
      businessRegistrationNo: s.businessRegistrationNo || "",
      taxType,
      taxInvoiceEmail: migrated ? s.taxInvoiceEmail || "" : "",
      totalSales: lifetimeMap.has(s.id) ? Number(lifetimeMap.get(s.id)?.confirmedAmount ?? 0) : Number(s.totalSales || 0),
      commissionRate: Number(s.commissionRate ?? 5),
      annualConfirmedAmount: annual,
      isAlert,
    };
  });

  return NextResponse.json({ sellers: result, migrated });
}

// PATCH: 셀러 세무 유형/사업자번호/세금계산서 이메일 수정
export async function PATCH(req: NextRequest) {
  const auth_ = await requireSuperAdmin();
  if (auth_.error) return auth_.error;

  const { sellerId, taxType, businessRegistrationNo, taxInvoiceEmail } = await req.json();
  if (!sellerId) return NextResponse.json({ error: "sellerId 필수" }, { status: 400 });

  const data: any = {};
  if (taxType !== undefined) data.taxType = taxType;
  if (businessRegistrationNo !== undefined) data.businessRegistrationNo = businessRegistrationNo;
  if (taxInvoiceEmail !== undefined) data.taxInvoiceEmail = taxInvoiceEmail;

  try {
    const updated = await prisma.sellerProfile.update({
      where: { id: sellerId },
      data,
      select: { id: true, shopName: true },
    });
    return NextResponse.json({ seller: updated, message: "세무 정보가 저장되었습니다." });
  } catch (e: any) {
    return NextResponse.json(
      { error: "저장 실패 — 스키마 마이그레이션(prisma migrate/db push)이 아직 적용되지 않았을 수 있습니다." },
      { status: 500 }
    );
  }
}
