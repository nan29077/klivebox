// K 라이브 박스 메인 "배너 아래 통계" 숫자 3개 — 수동/자동 선택 공통 규칙 (2026-12-04)
// prisma 를 쓰지 않는 순수 함수라 관리자 화면(브라우저)·서버·설정 검사(config.ts) 모두에서 쓴다.
//
// 저장 형식(izbeau.home.banners.v2 의 landing.metrics 한 줄):
//   { value, label, mode?, autoKey?, format? }
//   - mode 가 없거나 "manual" 이면 수동: value 를 그대로 보여 준다 (예전 저장값과 100% 같음).
//   - mode 가 "auto" 이면 autoKey 로 DB 에서 센 숫자를 format 대로 보여 준다.
//     자동 계산이 실패했을 때만 value(예비 숫자)를 보여 준다. 0 이어도 실제 숫자를 그대로 보여 준다.

export const LANDING_AUTO_KEYS = ["BRANDS", "BRANDS_REGISTERED", "PRODUCTS", "SELLERS"] as const;
export const METRIC_FORMATS = ["plain", "plus", "korean"] as const;

export type LandingAutoKey = (typeof LANDING_AUTO_KEYS)[number];
export type MetricFormat = (typeof METRIC_FORMATS)[number];
export type MetricAutoFields = { mode?: "manual" | "auto"; autoKey?: LandingAutoKey; format?: MetricFormat };

export const LANDING_AUTO_OPTIONS: { key: LandingAutoKey; label: string; desc: string; defaultFormat: MetricFormat }[] = [
  { key: "BRANDS", label: "함께하는 브랜드 (상품 연결 기준)", desc: "판매 중인 브랜드 상품에 연결된 브랜드 수(중복 제거)", defaultFormat: "plus" },
  { key: "BRANDS_REGISTERED", label: "함께하는 브랜드 (등록 브랜드 기준)", desc: "승인된 등록 브랜드 수 — 나중에 브랜드 등록 기준으로 바꿀 때 사용", defaultFormat: "plus" },
  { key: "PRODUCTS", label: "판매 가능한 상품", desc: "브랜드 상품 목록과 같은 기준: 판매 중 + 노출 승인 (셀러 자체 상품·파트너 전용 상품 제외)", defaultFormat: "plus" },
  { key: "SELLERS", label: "이용 셀러", desc: "승인된 셀러 수 (테스트 계정 제외)", defaultFormat: "plus" },
];

export const METRIC_FORMAT_OPTIONS: { value: MetricFormat; label: string; example: string }[] = [
  { value: "plain", label: "그대로", example: "1,234" },
  { value: "plus", label: "어림 +", example: "1,200+" },
  { value: "korean", label: "억·만 단위", example: "3.2억+" },
];

export function isLandingAutoKey(v: unknown): v is LandingAutoKey {
  return typeof v === "string" && (LANDING_AUTO_KEYS as readonly string[]).includes(v);
}

function comma(n: number): string {
  const [i, d] = String(n).split(".");
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (d ? `.${d}` : "");
}

/** 2자리 유효숫자로 내림 (1,234 → 1,200 / 98 → 98) */
function floorTwoDigits(n: number): number {
  if (n < 100) return n;
  const p = Math.pow(10, Math.floor(Math.log10(n)) - 1);
  return Math.floor(n / p) * p;
}

/** 숫자 → 화면 글자. 내림으로 잘린 경우에만 "+" 를 붙인다. */
export function formatMetricNumber(input: number, format: MetricFormat = "plain"): string {
  const n = Number.isFinite(input) ? Math.max(0, Math.floor(input)) : 0;
  if (format === "plus") {
    const f = floorTwoDigits(n);
    return `${comma(f)}${f < n ? "+" : ""}`;
  }
  if (format === "korean") {
    const unit = n >= 1e8 ? { size: 1e8, name: "억" } : n >= 1e4 ? { size: 1e4, name: "만" } : null;
    if (!unit) return comma(n);
    const raw = n / unit.size;
    const v = raw >= 100 ? Math.floor(raw) : Math.floor(raw * 10) / 10;
    return `${comma(v)}${unit.name}${v * unit.size < n ? "+" : ""}`;
  }
  return comma(n);
}

export type LandingAutoValues = Partial<Record<LandingAutoKey, number | null>>;

/** 메인에 보여 줄 글자: 수동이면 value, 자동이면 계산값(실패 시 value) */
export function resolveMetricValue(item: { value: string } & MetricAutoFields, values: LandingAutoValues): string {
  if (item.mode !== "auto" || !isLandingAutoKey(item.autoKey)) return item.value;
  const v = values[item.autoKey];
  if (typeof v !== "number" || !Number.isFinite(v)) return item.value;
  return formatMetricNumber(v, item.format ?? "plain");
}

export function metricAutoKeys(items: (MetricAutoFields | null | undefined)[]): LandingAutoKey[] {
  const set = new Set<LandingAutoKey>();
  for (const it of items) if (it?.mode === "auto" && isLandingAutoKey(it.autoKey)) set.add(it.autoKey);
  return Array.from(set);
}
