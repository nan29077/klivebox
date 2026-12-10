// 파트너 배분 · K 라이브 박스 추가 수수료 (최고관리자 전용, K 라이브 박스 2026-11-28)
// GET → 파트너별 추가 수수료·기본 파트너 몫·셀러별 지정 수 + 공통값 + 고정(오픈) 여부
// POST { action: "common", bonusRate, bonusBase } → 추가 수수료 공통값(기본 3%, 판매가 기준)
// POST { action: "bonus", middleAdminId, bonusRate | null, bonusBase | null } → 파트너별 값(비우면 공통값)
// POST { action: "mall", middleAdminId, mallRate | null } → 파트너별 K 브랜드몰 수수료(비우면 공통값, 2026-11-30)
// POST { action: "lock", confirm: true } → 오픈: 지금까지 주문은 지금 설정으로 기록, 이후 주문은 주문 시점 값으로 고정
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import {
  PARTNER_SPLIT_ENABLED,
  PartnerSplitError,
  getBonusDefaults,
  getPartnerSplitLockedAt,
  getPartnerSplitSettings,
  listPartnerSplits,
  lockPartnerSplit,
  partnerSplitReady,
  saveBonusDefaults,
  savePartnerBonus,
} from "@/lib/partnerSplit";
import { explainDbError } from "@/lib/agencyAccount";
import { getPlatformFees } from "@/lib/settlement";
import { prisma } from "@/lib/prisma";
import { getFeeConfig } from "@/lib/feeSettings";

const pdb = prisma as any;
/** 파트너별 K 브랜드몰 수수료(직접 정한 값) */
async function mallRatesOf(ids: string[]) {
  if (!ids.length) return {} as Record<string, number | null>;
  const rows = await pdb.kliveboxPartnerInfo.findMany({ where: { middleAdminId: { in: ids } }, select: { middleAdminId: true, mallRate: true } }).catch(() => []);
  return Object.fromEntries(rows.map((r: { middleAdminId: string; mallRate: unknown }) => [r.middleAdminId, r.mallRate == null ? null : Number(r.mallRate)]));
}

export const dynamic = "force-dynamic";

async function admin() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") throw new PartnerSplitError("권한이 없습니다.", 403);
  if (!PARTNER_SPLIT_ENABLED) throw new PartnerSplitError("이 사이트에서는 쓰지 않는 기능이에요.", 404);
  return session.user.id as string;
}
function fail(e: unknown) {
  if (e instanceof PartnerSplitError) return NextResponse.json({ error: e.message }, { status: e.status });
  const db = explainDbError(e);
  if (db) return NextResponse.json({ error: db.message }, { status: db.status });
  console.error("[admin/partner-split]", e);
  return NextResponse.json({ error: "처리 중 오류가 발생했습니다." }, { status: 500 });
}

export async function GET(req: NextRequest) {
  try {
    await admin();
    const fees = await getPlatformFees();
    const one = req.nextUrl.searchParams.get("middleAdminId");
    if (one) return NextResponse.json({ ...(await getPartnerSplitSettings(one)), sellerFeeRate: fees.sellerFeeRate });
    const [partners, ready, lockedAt, common, cfg] = await Promise.all([listPartnerSplits(), partnerSplitReady(), getPartnerSplitLockedAt(), getBonusDefaults(), getFeeConfig()]);
    const own = await mallRatesOf(partners.map((p: { middleAdminId: string }) => p.middleAdminId));
    return NextResponse.json({
      partners: partners.map((p: { middleAdminId: string }) => ({ ...p, ownMallRate: own[p.middleAdminId] ?? null, mallRate: own[p.middleAdminId] ?? cfg.partnerMallRate })),
      ready,
      lockedAt: lockedAt ? lockedAt.toISOString() : null,
      common,
      mallCommon: cfg.partnerMallRate,
      cardRate: cfg.cardRate,
      sellerFeeRate: fees.sellerFeeRate,
    });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await admin();
    const body = await req.json().catch(() => ({}));
    if (body?.action === "common") {
      await saveBonusDefaults({ bonusRate: body.bonusRate, bonusBase: body.bonusBase });
      return NextResponse.json({ ok: true, common: await getBonusDefaults() });
    }
    if (body?.action === "bonus") {
      if (typeof body.middleAdminId !== "string" || !body.middleAdminId) throw new PartnerSplitError("파트너를 골라 주세요.");
      await savePartnerBonus(body.middleAdminId, { bonusRate: body.bonusRate, bonusBase: body.bonusBase }, userId);
      return NextResponse.json({ ok: true });
    }
    if (body?.action === "mall") {
      if (typeof body.middleAdminId !== "string" || !body.middleAdminId) throw new PartnerSplitError("파트너를 골라 주세요.");
      const raw = body.mallRate;
      let v: number | null = null;
      if (raw !== null && raw !== "" && raw !== undefined) {
        const x = Number(raw);
        if (!Number.isFinite(x) || x < 0 || x > 30) throw new PartnerSplitError("K 브랜드몰 수수료는 0~30% 사이 숫자로 넣어 주세요. (공통값을 쓰려면 비워 두세요)");
        v = Math.round(x * 100) / 100;
      }
      const mp = await pdb.middleAdminProfile.findUnique({ where: { id: body.middleAdminId }, select: { id: true } });
      if (!mp) throw new PartnerSplitError("파트너를 찾을 수 없어요.", 404);
      await pdb.kliveboxPartnerInfo.upsert({ where: { middleAdminId: body.middleAdminId }, update: { mallRate: v }, create: { middleAdminId: body.middleAdminId, mallRate: v } });
      return NextResponse.json({ ok: true });
    }
    if (body?.action === "lock") {
      if (body.confirm !== true) throw new PartnerSplitError("오픈(배분 기준 고정)은 한 번 더 확인이 필요해요.");
      return NextResponse.json({ ok: true, ...(await lockPartnerSplit(userId)) });
    }
    throw new PartnerSplitError("알 수 없는 요청이에요.");
  } catch (e) {
    return fail(e);
  }
}
