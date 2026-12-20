// 자체 송출(Amazon IVS) 단가·비용 계산 — 클라이언트/서버 공용(프리즈마 import 없음).
// 단가는 USD 기준이며 최고관리자가 Setting(ivs.rate.*)에서 바꾼다. 원화 표시는 usdKrw 고정환율로 환산한다.

export const IVS_PLATFORM = "IVS" as const;

export const IVS_RATE_KEYS = {
  inputPerHour: "ivs.rate.inputPerHour", // 송출 입력 1시간당 USD (채널 타입별 상이: BASIC 0.2 / ADVANCED_SD 0.5 / ADVANCED_HD 0.85 / STANDARD 2.0)
  outputPerViewerHour: "ivs.rate.outputPerViewerHour", // 시청자 1명이 1시간 볼 때 USD (화질·지역별 상이, 아시아 HD 첫 구간 기준 근사)
  storagePerGbMonth: "ivs.rate.storagePerGbMonth", // 녹화 S3 보관 1GB·월당 USD
  usdKrw: "ivs.rate.usdKrw", // 원화 환산용 고정환율
  marginPct: "ivs.point.marginPct", // 포인트 차감 기본 마진(%) — 원가 × (1 + 마진/100). 셀러별 마진이 있으면 그 값
  minStartPoints: "ivs.point.minStartPoints", // 라이브 시작에 필요한 최소 잔액(포인트)
} as const;

export type IvsRateKey = keyof typeof IVS_RATE_KEYS;

export type IvsRates = Record<IvsRateKey, number>;

export const IVS_RATE_DEFAULTS: IvsRates = {
  inputPerHour: 0.85,
  outputPerViewerHour: 0.15,
  storagePerGbMonth: 0.025,
  usdKrw: 1400,
  marginPct: 30,
  minStartPoints: 3000,
};

export const IVS_RATE_LABELS: Record<IvsRateKey, { label: string; unit: string; hint: string }> = {
  inputPerHour: { label: "송출 입력 단가", unit: "USD / 시간", hint: "셀러가 송출한 시간 1시간당. 채널 타입(ADVANCED_HD 기본 0.85)에 맞춰 입력" },
  outputPerViewerHour: { label: "시청 출력 단가", unit: "USD / 시청자·시간", hint: "시청자 1명이 1시간 볼 때. 화질·지역별로 달라 대표 단가를 입력" },
  storagePerGbMonth: { label: "녹화 보관 단가", unit: "USD / GB·월", hint: "자동 녹화 파일의 S3 보관료" },
  usdKrw: { label: "달러 환율", unit: "원 / USD", hint: "원가를 원화(=포인트)로 바꿀 때 쓰는 고정환율" },
  marginPct: { label: "기본 마진", unit: "%", hint: "차감 포인트 = 원가(원) × (1 + 마진/100). 셀러별 마진을 정하면 그 값이 우선" },
  minStartPoints: { label: "시작 최소 잔액", unit: "포인트", hint: "잔액이 이보다 적으면 자체 송출 라이브를 시작할 수 없음" },
};

// 입력값 보호 범위 (단위 착오 방지)
export const IVS_RATE_RANGE: Record<IvsRateKey, [number, number]> = {
  inputPerHour: [0, 50],
  outputPerViewerHour: [0, 10],
  storagePerGbMonth: [0, 5],
  usdKrw: [500, 5000],
  marginPct: [0, 1000],
  minStartPoints: [0, 10_000_000],
};

// 1포인트 = 1원. 원가(USD) → 차감 포인트. 소수 둘째 자리까지 (5분 구간 단위로 쌓이므로 원 단위 반올림 누적 오차를 피한다)
export function costUsdToPoints(costUsd: number, marginPct: number, usdKrw: number): number {
  return Math.round(costUsd * usdKrw * (1 + marginPct / 100) * 100) / 100;
}

// 셀러별 마진이 있으면 그 값, 없으면 기본 마진
export function effectiveMarginPct(sellerMarginPct: number | null | undefined, rates: Pick<IvsRates, "marginPct">): number {
  return sellerMarginPct != null && Number.isFinite(sellerMarginPct) ? sellerMarginPct : rates.marginPct;
}

// 셀러 안내용: 송출 1시간당 / 시청자 1명·1시간당 예상 차감 포인트 (마진 포함 최종값만 보여 준다)
export function pointsPerHourGuide(rates: IvsRates, marginPct: number): { inputPerHour: number; perViewerHour: number } {
  return {
    inputPerHour: Math.round(costUsdToPoints(rates.inputPerHour, marginPct, rates.usdKrw)),
    perViewerHour: Math.round(costUsdToPoints(rates.outputPerViewerHour, marginPct, rates.usdKrw)),
  };
}

// 스트림 키를 (재)발급해도 되는 잔액인지. 시작 최소 잔액 이상이어야 한다.
// 계량 크론이 "미계량분까지 치면 바닥난다"며 키를 회수한 직후, 잔액이 아직 0보다 크다는 이유로
// 셀러 화면 폴링이 키를 곧바로 다시 발급해 차단이 무력화되던 문제를 막는다.
export function canIssueStreamKey(balance: number, rates: Pick<IvsRates, "minStartPoints">): boolean {
  return balance > 0 && balance >= rates.minStartPoints;
}

// WAIVE: 본사가 미납을 면제(2026-12-19) — 지급(GRANT) 합계·매출에 넣지 않는다
export const LIVE_POINT_TYPES ={ GRANT: "GRANT", ADJUST: "ADJUST", USAGE: "USAGE", WAIVE: "WAIVE" } as const;

export type IvsUsageInput = {
  inputSeconds: number;
  deliveredSeconds: number;
  storageMb: number;
};

export type IvsCostBreakdown = {
  inputCostUsd: number;
  outputCostUsd: number;
  storageCostUsd: number;
  totalCostUsd: number;
};

const round4 = (n: number) => Math.round(n * 10000) / 10000;

// 사용량 × 단가 → 항목별 추정 비용(USD). 녹화 보관은 "한 달 보관" 기준으로 잡는다.
export function estimateIvsCost(usage: IvsUsageInput, rates: IvsRates): IvsCostBreakdown {
  const inputCostUsd = round4((usage.inputSeconds / 3600) * rates.inputPerHour);
  const outputCostUsd = round4((usage.deliveredSeconds / 3600) * rates.outputPerViewerHour);
  const storageCostUsd = round4((usage.storageMb / 1024) * rates.storagePerGbMonth);
  return {
    inputCostUsd,
    outputCostUsd,
    storageCostUsd,
    totalCostUsd: round4(inputCostUsd + outputCostUsd + storageCostUsd),
  };
}

export function usdToKrw(usd: number, rates: Pick<IvsRates, "usdKrw">): number {
  return Math.round(usd * rates.usdKrw);
}

export function formatHours(seconds: number): string {
  if (!seconds) return "0분";
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}분`;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}
