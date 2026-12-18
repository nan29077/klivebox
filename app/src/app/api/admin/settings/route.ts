import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import {
  getFeatureFlags,
  getSettingsMap,
  getSettlementBusinessDays,
  getMiddleSettleDays,
  getBrandSettleDays,
  setSettings,
  SETTLEMENT_BUSINESS_DAYS_KEY,
  MIDDLE_SETTLE_DAYS_KEY,
  BRAND_SETTLE_DAYS_KEY,
  DEFAULT_SETTLEMENT_BUSINESS_DAYS,
} from "@/lib/settings";
import { FEATURE_SETTING_KEYS, type FeatureFlags } from "@/lib/featureFlags";
import { isSeason, readSeason, seasonEntries } from "@/lib/season";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 최고관리자만 현재 설정을 읽거나 변경할 수 있다.
export async function GET() {
  try {
    const session = await auth();
    if (session?.user.role !== "SUPER_ADMIN" || session.user.mfaRequired) {
      return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
    }
    const [flags, settlementBusinessDays, middleSettleDays, brandSettleDays] = await Promise.all([
      getFeatureFlags(),
      getSettlementBusinessDays(),
      getMiddleSettleDays(),
      getBrandSettleDays(),
    ]);
    return NextResponse.json({ flags, settlementBusinessDays, middleSettleDays, brandSettleDays, season: readSeason(await getSettingsMap()) });
  } catch (error: any) {
    return NextResponse.json({ error: "설정을 불러올 수 없습니다" }, { status: 500 });
  }
}

// 테마, 일반 기능, 정산 주기 중 한 영역의 변경만 저장한다.
export async function PUT(req: NextRequest) {
  try {
    const session = await auth();
    if (session?.user.role !== "SUPER_ADMIN" || session.user.mfaRequired) {
      return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body) || !Object.keys(body).length) {
      return NextResponse.json({ error: "설정값을 확인해 주세요." }, { status: 400 });
    }
    if ("season" in body) {
      if (!isSeason(body.season) || Object.keys(body).length !== 1) {
        return NextResponse.json({ error: "시즌 테마는 하나만 선택할 수 있습니다." }, { status: 400 });
      }
      await setSettings(seasonEntries(body.season));
      return NextResponse.json({ season: body.season });
    }
    const entries: Record<string, string> = {};

    // 기능 토글
    if ("flags" in body && (Object.keys(body).length !== 1 || !body.flags || typeof body.flags !== "object" ||
      Array.isArray(body.flags) || Object.keys(body.flags).length === 0 ||
      Object.entries(body.flags).some(([key, value]) => !Object.hasOwn(FEATURE_SETTING_KEYS, key) || typeof value !== "boolean"))) {
      return NextResponse.json({ error: "일반 기능만 별도로 저장해 주세요." }, { status: 400 });
    }
    const flags: Partial<FeatureFlags> = body.flags ?? {};
    (Object.keys(FEATURE_SETTING_KEYS) as (keyof FeatureFlags)[]).forEach((k) => {
      if (typeof flags[k] === "boolean") {
        entries[FEATURE_SETTING_KEYS[k]] = flags[k] ? "true" : "false";
      }
    });

    // 정산일 (영업일 기준 N일 후) — 셀러/파트너/브랜드
    const dayFields: { bodyKey: string; settingKey: string }[] = [
      { bodyKey: "settlementBusinessDays", settingKey: SETTLEMENT_BUSINESS_DAYS_KEY },
      { bodyKey: "middleSettleDays", settingKey: MIDDLE_SETTLE_DAYS_KEY },
      { bodyKey: "brandSettleDays", settingKey: BRAND_SETTLE_DAYS_KEY },
    ];
    if (!("flags" in body) && Object.keys(body).some(key => !dayFields.some(f => key === f.bodyKey))) {
      return NextResponse.json({ error: "정산 주기만 별도로 저장해 주세요." }, { status: 400 });
    }
    for (const f of dayFields) {
      if (f.bodyKey in body) {
        const raw = body[f.bodyKey];
        const n = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
        if (!Number.isInteger(n) || n < 0 || n > 60) {
          return NextResponse.json({ error: "정산일은 0~60 사이의 숫자여야 합니다" }, { status: 400 });
        }
        entries[f.settingKey] = String(n);
      }
    }

    if (Object.keys(entries).length > 0) {
      await setSettings(entries);
    }

    const [savedFlags, settlementBusinessDays, middleSettleDays, brandSettleDays] = await Promise.all([
      getFeatureFlags(),
      getSettlementBusinessDays(),
      getMiddleSettleDays(),
      getBrandSettleDays(),
    ]);
    return NextResponse.json({
      flags: savedFlags,
      settlementBusinessDays,
      middleSettleDays,
      brandSettleDays,
      defaultSettlementBusinessDays: DEFAULT_SETTLEMENT_BUSINESS_DAYS,
    });
  } catch (error: any) {
    return NextResponse.json({ error: "설정 저장 실패" }, { status: 500 });
  }
}
