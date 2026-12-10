/**
 * K 라이브 박스(통신판매중개자) 회사 정보 — 셀러샵·라이브 하단 고지에 쓴다.
 * 서버 전용 lib/settings.ts 의 FOOTER_DEFAULTS 도 이 값을 쓴다. 바꿀 땐 여기 한 곳만.
 */
export const PLATFORM_INFO = {
  companyName: "",
  ceoName: "",
  bizNum: "",
  mailOrderNum: "",
  // ★ 플랫폼(결제 시스템·사이트 오류) 문의 전용. 주문·배송·환불은 판매자 고객센터로.
  phone: "",
  address: "",
} as const;

/** 전화번호 → tel: 링크용 숫자 (하이픈·공백 제거) */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^0-9+]/g, "")}`;
}
