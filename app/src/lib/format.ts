/**
 * 화면 표시용 형식 함수 — 날짜는 모두 한국 시간(KST, UTC+9) 기준.
 *
 * 한국은 서머타임이 없으므로 UTC 에 9시간을 더한 뒤 UTC 필드로 읽는다.
 * Intl·서버 TZ 설정에 기대지 않아 서버(UTC)와 브라우저(KST·해외)에서 결과가 같다(하이드레이션 불일치 없음).
 * 순수 모듈 — 서버/클라이언트 어디서나 import 가능.
 */
export { formatPrice } from "@/lib/utils";
import { formatPhone } from "@/lib/moTemplate";

export type DateInput = Date | string | number | null | undefined;

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const pad = (n: number) => String(n).padStart(2, "0");

function kstParts(input: DateInput) {
  if (input == null || input === "") return null;
  const d = input instanceof Date ? input : new Date(input);
  const t = d.getTime();
  if (Number.isNaN(t)) return null;
  const k = new Date(t + KST_OFFSET_MS);
  return {
    y: k.getUTCFullYear(),
    m: k.getUTCMonth() + 1,
    d: k.getUTCDate(),
    hh: k.getUTCHours(),
    mm: k.getUTCMinutes(),
  };
}

/** "2026.10.08" — 값이 없거나 잘못되면 fallback("-") */
export function fmtDate(input: DateInput, fallback: string = "-"): string {
  const p = kstParts(input);
  return p ? `${p.y}.${pad(p.m)}.${pad(p.d)}` : fallback;
}

/** "2026.10.08 15:30" */
export function fmtDateTime(input: DateInput, fallback: string = "-"): string {
  const p = kstParts(input);
  return p ? `${p.y}.${pad(p.m)}.${pad(p.d)} ${pad(p.hh)}:${pad(p.mm)}` : fallback;
}

/** "10월 8일" */
export function fmtMonthDay(input: DateInput, fallback: string = "-"): string {
  const p = kstParts(input);
  return p ? `${p.m}월 ${p.d}일` : fallback;
}

/** "15:30" */
export function fmtTime(input: DateInput, fallback: string = "-"): string {
  const p = kstParts(input);
  return p ? `${pad(p.hh)}:${pad(p.mm)}` : fallback;
}

/** 전화번호 "010-1234-5678" / 서울 "02-123-4567"·"02-1234-5678" (나머지는 lib/moTemplate formatPhone) */
export function fmtPhone(phone?: string | null): string {
  const d = String(phone ?? "").replace(/\D/g, "");
  if (d.startsWith("02") && (d.length === 9 || d.length === 10)) {
    return d.length === 9 ? `02-${d.slice(2, 5)}-${d.slice(5)}` : `02-${d.slice(2, 6)}-${d.slice(6)}`;
  }
  return formatPhone(phone as any);
}
