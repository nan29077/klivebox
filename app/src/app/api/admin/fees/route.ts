// 수수료 설정 API (최고관리자 전용, 2026-11-24)
// GET ?month=YYYY-MM → 설정 + 카테고리별 적용 수수료 + 그달 금액(참고)
// POST { categoryRates?, otherRate?, mallPlatformRate?, cardRate?, mallRewardPayer?, partnerMallRate? } → 저장
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { FeeError, categoryFees, feeReport, getFeeConfig, saveFeeConfig } from "@/lib/feeSettings";
import { AgencyError, getAgencyDefaults, kstMonth } from "@/lib/agency";
import { IZBEAU_SUPPLY_FEE } from "@/lib/accountLabels";
import { loadMallRates } from "@/lib/mall/core";

export const dynamic = "force-dynamic";
const db = prisma as any;

async function admin() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") throw new FeeError("권한이 없습니다.", 403);
}
function fail(e: unknown) {
  if (e instanceof FeeError || e instanceof AgencyError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error("[admin/fees]", e);
  return NextResponse.json({ error: "처리 중 오류가 발생했습니다." }, { status: 500 });
}

export async function GET(req: NextRequest) {
  try {
    await admin();
    const month = req.nextUrl.searchParams.get("month") || kstMonth();
    const cfg = await getFeeConfig();
    const [cats, report, agency, mallRates] = await Promise.all([
      IZBEAU_SUPPLY_FEE ? categoryFees(db, cfg) : Promise.resolve([]),
      feeReport(db, month, { withMain: IZBEAU_SUPPLY_FEE }),
      getAgencyDefaults(),
      loadMallRates(db).catch(() => null),
    ]);
    return NextResponse.json({
      izbeau: IZBEAU_SUPPLY_FEE,
      thisMonth: kstMonth(),
      config: cfg,
      categories: cats,
      report,
      agency,
      mall: mallRates ? { sellerRate: mallRates.captainCommissionRate, discountRate: mallRates.captainDiscountRate } : null,
    });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    await admin();
    const b = await req.json().catch(() => ({}));
    if (!IZBEAU_SUPPLY_FEE && (b.categoryRates || b.otherRate !== undefined || b.mallPlatformRate !== undefined || b.cardRate !== undefined || b.mallRewardPayer !== undefined || b.partnerMallRate !== undefined)) throw new FeeError("이 서비스에서는 쓰지 않는 설정이에요.");
    return NextResponse.json({ ok: true, config: await saveFeeConfig(b) });
  } catch (e) {
    return fail(e);
  }
}
