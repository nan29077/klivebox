/** 서비스 화면에 표시하는 기존 상호를 K 라이브 박스 명칭으로 변환한다. */
export function brandText<T extends string | null | undefined>(value: T): T {
  if (!value) return value;
  return value.replace(/이즈뷰\s*셀러다|셀러\s?브릭스|셀러다/g, "K 라이브 박스")
    .replace(/브랜드다|\bBRAND:DA\b(?!\.co|\.kr|@)/gi, "K 브랜드몰")
    .replace(/\b(?:Seller\s?Bricks|Seller:DA)\b(?!\.co|\.kr|@)/gi, "K LIVE BOX") as T;
}
