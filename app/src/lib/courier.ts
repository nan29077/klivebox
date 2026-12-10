/**
 * 택배사 목록 · 배송조회 링크 · 운송장 번호 정규화.
 *
 * 셀러샵 주문서(SocialOrder) 의 택배사/송장 기능에서 서버·화면이 함께 쓴다.
 * 순수 함수만 두어 어디서든 import 할 수 있게 한다(브라우저·서버 공용).
 *
 * trackUrl 은 각 택배사 '공식' 조회 페이지다. 통합 조회 서비스(스마트택배 등)는
 * 연동 키가 필요하고 기존 코드에도 없어 쓰지 않는다.
 * URL 형식이 바뀌면 링크만 깨지고 송장번호 텍스트는 그대로 남는다(화면에서 fallback).
 */

export interface Courier {
  code: string;
  label: string;
  /** 송장번호로 바로 조회되는 공식 페이지 URL. 없으면 링크를 보여주지 않는다. */
  trackUrl?: (tracking: string) => string;
}

export const COURIER_OTHER = "OTHER";

export const COURIERS: Courier[] = [
  {
    code: "CJ",
    label: "CJ대한통운",
    trackUrl: (t) => `https://trace.cjlogistics.com/next/tracking.html?wblNo=${encodeURIComponent(t)}`,
  },
  {
    code: "EPOST",
    label: "우체국택배",
    trackUrl: (t) =>
      `https://service.epost.go.kr/trace.RetrieveDomRigiTraceList.comm?sid1=${encodeURIComponent(t)}`,
  },
  {
    code: "LOTTE",
    label: "롯데택배",
    trackUrl: (t) => `https://www.lotteglogis.com/home/reservation/tracking/linkView?InvNo=${encodeURIComponent(t)}`,
  },
  {
    code: "HANJIN",
    label: "한진택배",
    trackUrl: (t) =>
      `https://www.hanjin.com/kor/CMS/DeliveryMgr/WaybillResult.do?mCode=MN038&schLang=KR&wblnumText2=${encodeURIComponent(t)}`,
  },
  {
    code: "LOGEN",
    label: "로젠택배",
    trackUrl: (t) => `https://www.ilogen.com/web/personal/trace/${encodeURIComponent(t)}`,
  },
  {
    code: "KYUNGDONG",
    label: "경동택배",
    // 공식 조회 메인 페이지 — 송장 자동 입력 미확인
    trackUrl: () => "https://kdexp.com/service/delivery/etc/delivery.do",
  },
  {
    code: "CU",
    label: "CU편의점택배",
    // 공식 조회 메인 페이지 — 송장 자동 입력 미확인
    trackUrl: () => "https://www.cupost.co.kr/postbox/delivery/local.cupost",
  },
  {
    code: "GS25",
    label: "GS25편의점택배",
    // 공식 조회 메인 페이지 — 송장 자동 입력 미확인
    trackUrl: () => "https://www.cvsnet.co.kr/invoice/tracking.do",
  },
  {
    code: "DAESIN",
    label: "대신택배",
    trackUrl: (t) => `https://www.ds3211.co.kr/freight/internalFreightSearch.ht?billno=${encodeURIComponent(t)}`,
  },
  {
    code: "ILYANG",
    label: "일양로지스",
    // 공식 조회 메인 페이지 — 송장 자동 입력 미확인
    trackUrl: () => "https://www.ilyanglogis.com/functionality/tracking.asp",
  },
  // 기타 — 셀러가 택배사명을 직접 적는다. 조회 링크 없음.
  { code: COURIER_OTHER, label: "기타" },
];

/** 코드표에 있는 택배사인가 (없으면 '기타' 로 직접 적은 이름이다) */
export function findCourier(code?: string | null): Courier | undefined {
  const v = String(code ?? "").trim();
  if (!v) return undefined;
  // 코드로 찾고, 없으면 이름으로도 찾는다(2026-12-03 — 송장관리 엑셀로 넣은 옛 주문은 'CJ대한통운' 처럼 이름으로 저장돼 있다)
  return COURIERS.find((c) => c.code === v) ?? COURIERS.find((c) => c.code !== COURIER_OTHER && c.label === v);
}

/**
 * 저장된 택배사 값 → 화면에 보일 이름.
 * 코드표에 있으면 라벨, 없으면 셀러가 직접 적은 이름을 그대로 보여 준다.
 */
export function courierLabel(code?: string | null): string {
  const v = String(code ?? "").trim();
  if (!v) return "";
  return findCourier(v)?.label ?? v;
}

/** 배송조회 링크 — 코드표에 없는 택배사나 송장이 없으면 null */
export function courierTrackUrl(code?: string | null, tracking?: string | null): string | null {
  const t = String(tracking ?? "").trim();
  if (!t) return null;
  const c = findCourier(code);
  if (!c?.trackUrl) return null;
  return c.trackUrl(t);
}

/**
 * 운송장 번호 정규화.
 *  - 공백·하이픈을 지운다 ("1234-5678-9012" → "123456789012")
 *  - 영문·숫자만, 6~30 자리만 허용. 아니면 null (형식 오류)
 *  - 빈 값도 null — 호출하는 쪽이 '지움' 과 '형식 오류' 를 구분해야 하면 먼저 빈 값을 검사한다
 */
export function normalizeTracking(s?: string | null): string | null {
  // 엑셀·메신저에서 복사한 전각 숫자·유니코드 하이픈도 받아들인다 (NFKC 로 반각 정규화)
  const v = String(s ?? "").normalize("NFKC").replace(/[\s\-\u2010-\u2015\u2212\uFF0D]/g, "");
  if (!v) return null;
  if (v.length < 6 || v.length > 30) return null;
  if (!/^[A-Za-z0-9]+$/.test(v)) return null;
  return v;
}
