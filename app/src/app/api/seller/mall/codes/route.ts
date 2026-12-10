// 셀러 폐쇄몰 쿠폰·코드 — 목록·만들기·수정(사용 중지/재개, 이름)
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { captainSettlementSummary, isCodeTaken, MallError, normalizeCode, sellerEffectiveRates, uniqueCode } from "@/lib/mall/core";
import { getMallRates, mallDemo, mallErrorResponse, requireSeller } from "@/lib/mall/server";
import { demoSellerCodes } from "@/lib/mall/demo-my";

export const dynamic = "force-dynamic";
const n = (v: unknown) => Number(v ?? 0);

export async function GET() {
  try {
    const { seller } = await requireSeller();
    if (await mallDemo()) return NextResponse.json(demoSellerCodes()); // 미리보기 예시
    const [rates, codes, crewCount, [summary], recent] = await Promise.all([
      getMallRates().then((r) => sellerEffectiveRates(prisma, seller.id, r)),
      prisma.mallSellerCode.findMany({ where: { sellerId: seller.id }, orderBy: { createdAt: "desc" } }),
      prisma.mallMember.count({ where: { entryType: "SELLER", captainSellerId: seller.id } }),
      captainSettlementSummary(prisma, seller.id),
      prisma.mallReward.findMany({ where: { sellerId: seller.id, type: "CAPTAIN_COMMISSION" }, orderBy: { createdAt: "desc" }, take: 20, include: { order: { select: { orderNumber: true, createdAt: true, status: true } } } }),
    ]);
    return NextResponse.json({
      // 할인율·적립률은 최고관리자가 정한다(셀러별 지정값 → 없으면 공통값). min/max 는 예전 화면 호환용.
      rates: { discountRate: rates.discountRate, min: rates.discountRate, max: rates.discountRate, captainCommissionRate: rates.commissionRate, selfDiscountRate: rates.selfDiscountRate },
      codes: codes.map((c) => ({ ...c, discountRate: rates.discountRate })),
      crewCount,
      summary: summary ?? { pending: 0, payable: 0, clawback: 0, net: 0, settledTotal: 0 },
      recent: recent.map((r) => ({ id: r.id, orderNumber: r.order.orderNumber, orderStatus: r.order.status, createdAt: r.createdAt, baseAmount: n(r.baseAmount), rate: n(r.rate), amount: n(r.amount), status: r.status, settledAt: r.settledAt })),
    });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { seller } = await requireSeller();
    const b = await req.json().catch(() => ({}));
    // 할인율은 셀러가 정하지 않는다(최고관리자 설정). 보내 와도 무시한다.
    const name = String(b.name ?? "").trim().slice(0, 40) || (b.isCoupon ? "쿠폰" : "내 코드");
    const count = await prisma.mallSellerCode.count({ where: { sellerId: seller.id } });
    if (count >= 50) throw new MallError("코드는 50개까지 만들 수 있어요. 안 쓰는 코드는 사용 중지해 주세요.");
    let code = normalizeCode(String(b.code ?? ""));
    if (code) {
      if (code.length < 4 || code.length > 20) throw new MallError("코드는 영문·숫자 4~20자로 정해 주세요.");
      if (await isCodeTaken(prisma, code)) throw new MallError("이미 쓰고 있는 코드예요. 다른 코드를 정해 주세요.", 409);
    } else code = await uniqueCode(prisma, "S", 7);
    const isCoupon = Boolean(b.isCoupon);
    // 선착순 인원: 비워 두면 무제한
    const maxUses = b.maxUses !== undefined && b.maxUses !== null && String(b.maxUses).trim() !== "" ? Math.max(1, Math.min(1_000_000, Math.floor(Number(b.maxUses)) || 1)) : null;
    const startAt = isCoupon && b.startAt ? new Date(b.startAt) : null;
    const endAt = isCoupon && b.endAt ? new Date(b.endAt) : null;
    if (startAt && endAt && startAt > endAt) throw new MallError("시작일이 종료일보다 늦어요.");
    const created = await prisma.mallSellerCode.create({
      data: { sellerId: seller.id, code, name, isCoupon, maxUses, startAt, endAt },
    });
    return NextResponse.json({ id: created.id, code: created.code });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

// 이름·사용 여부만 바꾼다(할인율·적립률은 최고관리자 설정).
export async function PATCH(req: NextRequest) {
  try {
    const { seller } = await requireSeller();
    const b = await req.json().catch(() => ({}));
    const own = await prisma.mallSellerCode.findFirst({ where: { id: String(b.id ?? ""), sellerId: seller.id } });
    if (!own) throw new MallError("코드를 찾을 수 없습니다.", 404);
    await prisma.mallSellerCode.update({
      where: { id: own.id },
      data: { ...(b.isActive !== undefined ? { isActive: Boolean(b.isActive) } : {}), ...(typeof b.name === "string" && b.name.trim() ? { name: b.name.trim().slice(0, 40) } : {}) },
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
