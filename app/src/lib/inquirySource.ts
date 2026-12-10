// 문의(1:1 문의 · 도입문의)가 "어디를 통해" 들어왔는지 정리하는 공용 도우미.
// 서버(접수 API)와 화면(최고관리자 문의관리) 양쪽에서 같은 규칙을 쓴다.
// prisma / document 같은 환경 의존 코드는 두지 않는다.

// 도입문의 버튼 위치
export const INTRO_SOURCE_LABEL = {
  HEADER: "상단 [상담 신청] 버튼",
  FOOTER: "K LIVE BOX 하단",
  HERO_BANNER: "메인 배너",
  SHOP_FOOTER: "셀러샵 하단",
} as const;
export type IntroSource = keyof typeof INTRO_SOURCE_LABEL;

export const INTRO_MESSAGE_MAX = 1000;

export function cleanIntroSource(v: unknown): IntroSource | null {
  const s = typeof v === "string" ? v.trim() : "";
  return Object.prototype.hasOwnProperty.call(INTRO_SOURCE_LABEL, s)
    ? (s as IntroSource)
    : null;
}

// 문의한 화면 경로. 사이트 안 경로("/..." )만 받고, 물음표 뒤(토큰 등)는 버린다.
export function cleanPagePath(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const path = v.trim().split(/[?#]/)[0];
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (/[\s<>"'`\\]/.test(path)) return null;
  return path.slice(0, 255);
}

// 셀러샵 주소(slug). 공백·슬래시 없는 짧은 문자열만 받는다. 실제 셀러인지는 서버가 DB로 확인한다.
export function cleanShopSlug(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s || s.length > 191 || /[\s/?#\\<>"'`]/.test(s)) return null;
  return s;
}

// 도입문의 "문의 내용"(선택 입력). 비어 있으면 null.
export function cleanIntroMessage(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/\r\n/g, "\n").trim();
  if (!s) return null;
  return s.slice(0, INTRO_MESSAGE_MAX);
}

// 1:1 문의 접수 경로 표시
//   via 가 없으면 이 기능 이전에 접수된 문의 → "경로 기록 없음"
export type InquiryVia = "SHOP" | "MAIN" | "MALL";
export function inquiryViaInfo(i: {
  via?: InquiryVia | null;
  shopName?: string | null;
}): {
  kind: "SHOP" | "MAIN" | "MALL" | "UNKNOWN";
  label: string;
} {
  if (i.via === "MALL") return { kind: "MALL", label: "K 브랜드몰 폐쇄몰" };
  if (i.via === "SHOP" && i.shopName)
    return { kind: "SHOP", label: `${i.shopName} 통해 문의` };
  if (i.via === "SHOP" || i.via === "MAIN")
    return { kind: "MAIN", label: "K LIVE BOX 본사이트" };
  return { kind: "UNKNOWN", label: "경로 기록 없음" };
}

// 도입문의 접수 위치 표시
//   source 가 없으면 이 기능 이전에 접수된 문의
export function introSourceInfo(i: {
  source?: string | null;
  shopName?: string | null;
}): {
  kind: "SHOP" | "MAIN" | "UNKNOWN";
  label: string;
} {
  const src = cleanIntroSource(i.source);
  if (!src) return { kind: "UNKNOWN", label: "경로 기록 없음" };
  if (i.shopName) {
    return {
      kind: "SHOP",
      label:
        src === "SHOP_FOOTER"
          ? `${i.shopName} 셀러샵 하단`
          : `${i.shopName} 통해 · ${INTRO_SOURCE_LABEL[src]}`,
    };
  }
  return { kind: "MAIN", label: INTRO_SOURCE_LABEL[src] };
}

// ─────────────────────────────────────────────
// 가입 상담 (2026-11-06) — 헤더 [상담 신청] · 메인 배너 · 하단 · 셀러샵 하단에서 들어온 문의를 한곳에서 관리
// ─────────────────────────────────────────────

// 관심 서비스
export const CONSULT_INTEREST_LABEL = {
  LIVE: "라이브 커머스",
  SMS_PAY: "문자결제",
  UNDECIDED: "상담 후 결정",
} as const;
export type ConsultInterest = keyof typeof CONSULT_INTEREST_LABEL;
export const CONSULT_INTERESTS = Object.keys(
  CONSULT_INTEREST_LABEL,
) as ConsultInterest[];

export function cleanConsultInterest(v: unknown): ConsultInterest | null {
  const s = typeof v === "string" ? v.trim() : "";
  return Object.prototype.hasOwnProperty.call(CONSULT_INTEREST_LABEL, s)
    ? (s as ConsultInterest)
    : null;
}

// 상담 진행 상태 (tone = 공용 StatusBadge 색)
export const CONSULT_STATUS = {
  NEW: { label: "신규", tone: "pending" },
  CONTACTING: { label: "연락 중", tone: "info" },
  CONSULTED: { label: "상담 완료", tone: "info" },
  JOINED: { label: "가입 완료", tone: "success" },
  ON_HOLD: { label: "보류", tone: "neutral" },
  CLOSED: { label: "종료", tone: "neutral" },
} as const;
export type ConsultStatus = keyof typeof CONSULT_STATUS;
export const CONSULT_STATUSES = Object.keys(CONSULT_STATUS) as ConsultStatus[];

export function cleanConsultStatus(v: unknown): ConsultStatus | null {
  const s = typeof v === "string" ? v.trim() : "";
  return Object.prototype.hasOwnProperty.call(CONSULT_STATUS, s)
    ? (s as ConsultStatus)
    : null;
}
export function consultStatusInfo(v: unknown): {
  label: string;
  tone: "pending" | "info" | "success" | "neutral";
} {
  return CONSULT_STATUS[cleanConsultStatus(v) ?? "NEW"];
}

export const CONSULT_NAME_MAX = 100;
export const CONSULT_NOTE_MAX = 2000;
export const CONSULT_URL_MAX = 500;

// 방송 채널 주소. "youtube.com/@abc" 처럼 http 를 빼고 적어도 받는다(https:// 를 붙여 저장).
// 도메인 모양이 아니면 null.
export function cleanChannelUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  let s = v.trim();
  if (!s || /\s/.test(s) || /[<>"'`\\]/.test(s)) return null;
  if (!/^https?:\/\//i.test(s)) s = "https://" + s.replace(/^\/+/, "");
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname)) return null;
    const out = u.toString();
    return out.length > CONSULT_URL_MAX ? null : out;
  } catch {
    return null;
  }
}

// 채널 주소로 채널 종류 추정 (예전 "채널 종류" 칸을 채우는 용도)
export function channelTypeFromUrl(url: string): string {
  const h = (() => {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return "";
    }
  })();
  if (/(^|\.)(youtube\.com|youtu\.be)$/.test(h)) return "유튜브";
  if (/(^|\.)instagram\.com$/.test(h)) return "인스타";
  if (/(^|\.)tiktok\.com$/.test(h)) return "틱톡";
  if (/(^|\.)(blog\.naver\.com|tistory\.com)$/.test(h) || h.startsWith("blog."))
    return "블로그";
  if (/(^|\.)(chzzk\.naver\.com)$/.test(h)) return "치지직";
  if (/(^|\.)(sooplive\.co\.kr|afreecatv\.com)$/.test(h)) return "SOOP";
  return "기타";
}

// 전화번호 비교용 — 숫자만
export function phoneDigits(v: unknown): string {
  return typeof v === "string" ? v.replace(/[^0-9]/g, "") : "";
}
