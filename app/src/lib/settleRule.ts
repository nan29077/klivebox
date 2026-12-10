// 회원별 정산 확정일 (2026-12-04, K 라이브 박스)
//  - 종류별 기본값(일괄 적용): 셀러·파트너·에이전시. 셀러·파트너의 '결제 후 N영업일' 값은 기존 설정 칸
//    (settlementBusinessDays · middleSettleDays)을 그대로 써서 다른 정산 화면과 어긋나지 않게 한다.
//  - 개별 값(klivebox_settle_rules)이 있으면 그 값이 기본값보다 우선한다.
//  - 방식 2가지: BIZ_DAYS = 결제일(한국 날짜) + N영업일 / MONTHLY = 결제한 달의 다음 달 N일(그달 말일보다 크면 말일)
//  - 확정 시각은 기존 규칙 그대로 확정일 낮 12시(KST) — lib/businessDays.isSettlementReleased
//  - 새 표가 없으면(SQL 실행 전) 개별 값 없이 기본값만 쓴다(저장만 막음). K 라이브 박스 코드는 이 파일을 쓰지 않는다.
// 서버 전용(prisma) 함수와 화면에서도 쓰는 순수 함수가 같이 있다 — 순수 함수는 settleRuleShared 로 분리.
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_MIDDLE_SETTLE_DAYS,
  DEFAULT_SETTLEMENT_BUSINESS_DAYS,
  MIDDLE_SETTLE_DAYS_KEY,
  SETTLEMENT_BUSINESS_DAYS_KEY,
  getSettingsMap,
  setSettings,
} from "@/lib/settings";
import {
  SETTLE_TARGETS,
  normalizeRule,
  parseRuleJson,
  type SettleRule,
  type SettleTarget,
} from "@/lib/settleRuleShared";

export * from "@/lib/settleRuleShared";

type Db = any;

export const SETTLE_RULE_DEFAULT_KEY: Record<SettleTarget, string> = {
  SELLER: "klivebox.settleRule.SELLER",
  PARTNER: "klivebox.settleRule.PARTNER",
  AGENCY: "klivebox.settleRule.AGENCY",
};
/** 에이전시 기본값: 매월 10일(지난달분) — 그동안의 월 1회 정산과 가장 비슷 */
export const DEFAULT_AGENCY_RULE: SettleRule = { mode: "MONTHLY", value: 10 };

export class SettleRuleError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const missingTable = (e: unknown) => {
  const c = (e as { code?: string })?.code;
  return c === "P2021" || c === "P2010" || /klivebox_settle_rules/.test(String((e as { message?: string })?.message ?? ""));
};

/** 종류별 기본값(일괄 적용 값) */
export async function getSettleDefaults(): Promise<Record<SettleTarget, SettleRule>> {
  const map = await getSettingsMap().catch(() => ({}) as Record<string, string>);
  const days = (raw: string | undefined, fb: number) => {
    const n = raw === undefined ? NaN : parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? n : fb;
  };
  const seller = parseRuleJson(map[SETTLE_RULE_DEFAULT_KEY.SELLER]);
  const partner = parseRuleJson(map[SETTLE_RULE_DEFAULT_KEY.PARTNER]);
  const agency = parseRuleJson(map[SETTLE_RULE_DEFAULT_KEY.AGENCY]);
  return {
    // 영업일 방식이면 기존 설정 칸 값을 따른다(관리자 설정 화면에서 바꾼 값과 항상 같게)
    SELLER: seller && seller.mode === "MONTHLY" ? seller : { mode: "BIZ_DAYS", value: days(map[SETTLEMENT_BUSINESS_DAYS_KEY], DEFAULT_SETTLEMENT_BUSINESS_DAYS) },
    PARTNER: partner && partner.mode === "MONTHLY" ? partner : { mode: "BIZ_DAYS", value: days(map[MIDDLE_SETTLE_DAYS_KEY], DEFAULT_MIDDLE_SETTLE_DAYS) },
    AGENCY: agency ?? DEFAULT_AGENCY_RULE,
  };
}

/** 일괄 적용 — 종류별 기본값 저장. 개별 값은 그대로 둔다(개별 값이 우선) */
export async function saveSettleDefault(target: SettleTarget, raw: unknown) {
  if (!SETTLE_TARGETS.includes(target)) throw new SettleRuleError("정산 대상을 확인해 주세요.");
  const rule = normalizeRule(raw);
  if (!rule) throw new SettleRuleError("정산 확정일을 확인해 주세요. (영업일 0~60일 / 매월 1~31일)");
  const entries: Record<string, string> = { [SETTLE_RULE_DEFAULT_KEY[target]]: JSON.stringify(rule) };
  if (rule.mode === "BIZ_DAYS" && target === "SELLER") entries[SETTLEMENT_BUSINESS_DAYS_KEY] = String(rule.value);
  if (rule.mode === "BIZ_DAYS" && target === "PARTNER") entries[MIDDLE_SETTLE_DAYS_KEY] = String(rule.value);
  await setSettings(entries);
  return rule;
}

/** 개별 값 한 건(없으면 null) */
export async function getOwnRule(target: SettleTarget, targetId: string, db: Db = prisma): Promise<SettleRule | null> {
  if (!targetId || !db.kliveboxSettleRule) return null;
  try {
    const r = await db.kliveboxSettleRule.findUnique({ where: { targetType_targetId: { targetType: target, targetId } } });
    return r ? normalizeRule({ mode: r.mode, value: r.value }) : null;
  } catch (e) {
    if (missingTable(e)) return null;
    throw e;
  }
}

/** 개별 값 여러 건 */
export async function getOwnRules(target: SettleTarget, ids: string[], db: Db = prisma): Promise<Map<string, SettleRule>> {
  const out = new Map<string, SettleRule>();
  if (!ids.length || !db.kliveboxSettleRule) return out;
  try {
    const rows = await db.kliveboxSettleRule.findMany({ where: { targetType: target, targetId: { in: ids } } });
    for (const r of rows) {
      const rule = normalizeRule({ mode: r.mode, value: r.value });
      if (rule) out.set(r.targetId, rule);
    }
  } catch (e) {
    if (!missingTable(e)) throw e;
  }
  return out;
}

/** 이 회원에게 실제로 쓰는 값 = 개별 값 ?? 종류별 기본값 */
export async function resolveSettleRule(target: SettleTarget, targetId: string | null | undefined, db: Db = prisma): Promise<{ rule: SettleRule; own: boolean }> {
  const own = targetId ? await getOwnRule(target, targetId, db) : null;
  if (own) return { rule: own, own: true };
  return { rule: (await getSettleDefaults())[target], own: false };
}

/** 선택한 회원의 개별 일정을 한 번에 저장하거나 기본 일정으로 되돌린다. */
export async function saveOwnRules(target: SettleTarget, targetIds: string[], raw: unknown, updatedBy: string | null, db: Db = prisma) {
  if (!SETTLE_TARGETS.includes(target)) throw new SettleRuleError("정산 대상을 확인해 주세요.");
  if (!targetIds.length) throw new SettleRuleError("회원을 확인해 주세요.");
  if (!db.kliveboxSettleRule) throw new SettleRuleError("서버가 새 DB 구조를 아직 몰라요. 'npx prisma generate' 후 서버를 다시 켜 주세요.", 503);
  try {
    if (raw === null) {
      await db.kliveboxSettleRule.deleteMany({ where: { targetType: target, targetId: { in: targetIds } } });
      return null;
    }
    const rule = normalizeRule(raw);
    if (!rule) throw new SettleRuleError("정산 확정일을 확인해 주세요. (영업일 0~60일 / 매월 1~31일)");
    const fields = { mode: rule.mode, value: rule.value, updatedBy };
    await db.$transaction([
      db.kliveboxSettleRule.createMany({
        data: [...targetIds].sort().map((targetId) => ({ targetType: target, targetId, ...fields })),
        skipDuplicates: true,
      }),
      db.kliveboxSettleRule.updateMany({ where: { targetType: target, targetId: { in: targetIds } }, data: fields }),
    ]);
    return rule;
  } catch (e) {
    if (missingTable(e)) throw new SettleRuleError("DB 에 정산 확정일 표가 아직 없어요. 배포 안내의 추가 SQL 을 먼저 실행해 주세요.", 503);
    throw e;
  }
}
