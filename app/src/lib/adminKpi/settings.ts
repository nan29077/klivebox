// K 라이브 박스 핵심 지표 설정값(최고관리자) — 서버 전용 (2026-12-06)
// settings 표(key/value)를 쓴다 — 새 표가 필요 없다.
import { prisma } from "@/lib/prisma";
import { KPI_DEFAULTS, KPI_LIMITS, KPI_SETTING_KEYS, parseKpiNumber, type KpiSettings } from "./shared";

export async function getKpiSettings(): Promise<KpiSettings> {
  const out: KpiSettings = { ...KPI_DEFAULTS };
  try {
    const rows = await prisma.setting.findMany({ where: { key: { in: Object.values(KPI_SETTING_KEYS) } } });
    const m = new Map(rows.map((r) => [r.key, r.value]));
    for (const k of Object.keys(KPI_SETTING_KEYS) as (keyof KpiSettings)[]) {
      const n = parseKpiNumber(m.get(KPI_SETTING_KEYS[k]));
      if (n !== null && n >= KPI_LIMITS[k].min && n <= KPI_LIMITS[k].max) out[k] = n;
    }
  } catch (e) {
    console.error("[adminKpi] 설정 읽기 실패 — 기본값 사용:", (e as Error)?.message ?? e);
  }
  return out;
}

export class KpiSettingError extends Error {}

const LABEL: Record<keyof KpiSettings, string> = {
  convWindowMin: "전환 인정 시간(분)",
  defaultCostRate: "기본 원가율(%)",
  shipCostMain: "일반 주문 1건당 물류비",
  shipCostMall: "K 브랜드몰 주문 1건당 물류비",
};

/** 넘어온 값만 저장. 잘못된 값이면 KpiSettingError */
export async function saveKpiSettings(raw: Record<string, unknown>): Promise<KpiSettings> {
  const writes: { key: string; value: string }[] = [];
  for (const k of Object.keys(KPI_SETTING_KEYS) as (keyof KpiSettings)[]) {
    if (!(k in raw)) continue;
    const n = parseKpiNumber(raw[k]);
    const lim = KPI_LIMITS[k];
    if (n === null || n < lim.min || n > lim.max) throw new KpiSettingError(`${LABEL[k]} 값을 확인해 주세요. (${lim.min.toLocaleString()} ~ ${lim.max.toLocaleString()})`);
    const v = k === "defaultCostRate" ? Math.round(n * 100) / 100 : Math.round(n);
    writes.push({ key: KPI_SETTING_KEYS[k], value: String(v) });
  }
  if (writes.length) {
    await prisma.$transaction(writes.map((w) => prisma.setting.upsert({ where: { key: w.key }, create: w, update: { value: w.value } })));
  }
  return getKpiSettings();
}
