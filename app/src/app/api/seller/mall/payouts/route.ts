import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mallDemo, mallErrorResponse, requireSeller } from "@/lib/mall/server";
import { mallPayoutReady, mallSellerBalance, requestMallPayout, serializeMallPayout } from "@/lib/mall/payout";
import { getPayoutFeeRate } from "@/lib/settings";
import { normalizeResidentNo, saveSellerResidentNo } from "@/lib/residentNo";

export const dynamic = "force-dynamic";

// GET /api/seller/mall/payouts — 내 몰 적립금(출금 가능 포인트)·출금 신청 내역 (2026-11-25, 셀러)
export async function GET() {
  try {
    const { seller } = await requireSeller(true);
    const sp = await prisma.sellerProfile.findUnique({ where: { id: seller.id }, select: { businessType: true, isBusinessOperator: true } });
    const isBusiness = Boolean(sp?.isBusinessOperator || sp?.businessType === "business");
    const [ready, feeRate] = await Promise.all([mallPayoutReady(), getPayoutFeeRate()]);
    if (!ready && (await mallDemo()))
      return NextResponse.json({ ready: false, demo: true, isBusiness, feeRate, balance: { pending: 12000, earned: 48000, legacyPaid: 0, reserved: 0, paid: 0, raw: 48000, withdrawable: 48000, deficit: 0 }, requests: [] });
    const balance = await mallSellerBalance(prisma, seller.id);
    const requests = ready
      ? (await (prisma as any).mallPayoutRequest.findMany({ where: { sellerId: seller.id }, orderBy: { requestedAt: "desc" }, take: 50 })).map(serializeMallPayout)
      : [];
    return NextResponse.json({ ready, isBusiness, feeRate, balance, requests });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

// POST /api/seller/mall/payouts { amount, bankName, accountNumber, accountHolder, bizNumber?, companyName?, agreedDisclaimer? } — 출금 신청
export async function POST(req: NextRequest) {
  try {
    const { user, seller } = await requireSeller(true);
    const body = await req.json().catch(() => ({}));
    // 개인 셀러는 원천징수 신고용 주민등록번호를 받아 암호화 보관한다(라이브 셀러 출금과 같은 기준, 2026-12-10)
    const sp = await prisma.sellerProfile.findUnique({ where: { id: seller.id }, select: { businessType: true, isBusinessOperator: true } });
    const isBusiness = Boolean(sp?.isBusinessOperator || sp?.businessType === "business");
    const residentNo = isBusiness ? null : normalizeResidentNo(body?.residentNo);
    if (!isBusiness && !residentNo) return NextResponse.json({ error: "주민등록번호 13자리를 정확히 입력해 주세요." }, { status: 400 });
    const p = await requestMallPayout(user, body ?? {});
    if (residentNo) await saveSellerResidentNo(seller.id, residentNo);
    return NextResponse.json({ ok: true, request: serializeMallPayout(p) });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
