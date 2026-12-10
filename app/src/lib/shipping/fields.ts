/**
 * 송장관리 — 엑셀 칸에 넣을 수 있는 값(필드) 목록과 양식 열 구성.
 *
 * 브라우저·서버 공용(순수 함수만). 기본 양식(courierTemplates.ts)과
 * 사용자가 올린 택배사·3PL 양식이 모두 이 필드 이름으로 열을 정의한다.
 */

export type ShipFieldKey =
  | "orderRef"
  | "orderNo"
  | "orderDate"
  | "receiverName"
  | "receiverPhone"
  | "receiverPhone2"
  | "receiverZip"
  | "receiverAddress"
  | "itemName"
  | "itemNameFirst"
  | "optionName"
  | "quantity"
  | "itemCount"
  | "memo"
  | "amount"
  | "sellerName"
  | "senderName"
  | "senderPhone"
  | "senderZip"
  | "senderAddress"
  | "customerCode"
  | "freightType"
  | "boxQty"
  | "courierName"
  | "trackingNo"
  | "rowNo"
  | "fixed"
  | "blank";

export interface ShipField {
  key: ShipFieldKey;
  label: string;
  /** 엑셀 제목 줄을 읽어 자동으로 맞출 때 쓰는 단어 (소문자·공백 제거 후 포함 여부) */
  match: RegExp[];
  hint?: string;
}

export const SHIP_FIELDS: ShipField[] = [
  { key: "orderRef", label: "관리번호(송장 되돌려받기용)", match: [/고객주문번호/, /관리번호/, /주문관리/, /고객관리/, /참조번호/, /^ref/], hint: "송장번호를 다시 올릴 때 이 번호로 주문을 찾아요" },
  { key: "orderNo", label: "주문번호", match: [/^주문번호$/, /주문no/, /orderno/, /주문코드/] },
  { key: "orderDate", label: "주문일", match: [/주문일/, /결제일/, /접수일/] },
  { key: "receiverName", label: "받는 분 이름", match: [/받는.*(명|분|이름|성함)/, /받으시는분/, /수하인명?$/, /수령인/, /수취인/, /고객명/, /^받는분$/] },
  { key: "receiverPhone", label: "받는 분 휴대폰", match: [/받는.*(휴대|핸드폰|폰)/, /수하인.*(휴대|핸드폰)/, /수(령|취)인.*(휴대|전화|연락)/, /휴대폰/, /핸드폰/, /받는.*(전화|연락)/, /수하인.*(전화|연락)/] },
  { key: "receiverPhone2", label: "받는 분 기타 연락처", match: [/기타연락처/, /추가연락처/, /연락처2/, /전화번호2/] },
  { key: "receiverZip", label: "받는 분 우편번호", match: [/받는.*우편/, /수하인.*우편/, /^우편번호$/, /zip/] },
  { key: "receiverAddress", label: "받는 분 주소", match: [/받는.*주소/, /수하인.*주소/, /수령.*주소/, /배송지/, /^주소$/, /주소\(전체\)/] },
  { key: "itemName", label: "상품명(전체·옵션 포함)", match: [/품목명/, /상품명/, /품명/, /내용품/, /제품명/, /물품명/] },
  { key: "itemNameFirst", label: "첫 상품명 외 n건", match: [/대표상품/] },
  { key: "optionName", label: "옵션", match: [/옵션/] },
  { key: "quantity", label: "총 수량", match: [/내품수량/, /^수량$/, /상품수량/, /주문수량/, /품목수량/] },
  { key: "itemCount", label: "상품 종류 수", match: [/품목수/] },
  { key: "memo", label: "배송 메모", match: [/배송메(세|시)지/, /배송메모/, /요청사항/, /배송요청/, /비고/] },
  { key: "amount", label: "결제 금액", match: [/결제금액/, /주문금액/, /물품가/, /상품가격/] },
  { key: "sellerName", label: "판매처(샵 이름)", match: [/판매처/, /쇼핑몰/, /샵명/] },
  { key: "senderName", label: "보내는 분 이름", match: [/보내는.*(명|분|이름)/, /송하인명?$/, /발송인/, /출고자/] },
  { key: "senderPhone", label: "보내는 분 전화", match: [/보내는.*(전화|연락|휴대)/, /송하인.*(전화|연락|휴대)/] },
  { key: "senderZip", label: "보내는 분 우편번호", match: [/보내는.*우편/, /송하인.*우편/] },
  { key: "senderAddress", label: "보내는 분 주소", match: [/보내는.*주소/, /송하인.*주소/, /출고지/] },
  { key: "customerCode", label: "계약 고객코드", match: [/고객코드/, /거래처코드/, /신용코드/, /계약코드/, /화주코드/] },
  { key: "freightType", label: "운임 구분(신용·선불·착불)", match: [/운임구분/, /운임타입/, /지불방법/, /결제구분/] },
  { key: "boxQty", label: "박스 수량", match: [/박스수량/, /택배수량/, /박스/, /수량\(박스\)/] },
  { key: "courierName", label: "택배사", match: [/택배사/, /배송사/, /운송사/] },
  { key: "trackingNo", label: "운송장 번호(이미 있으면)", match: [/운송장/, /송장번호/] },
  { key: "rowNo", label: "순번", match: [/^순번$/, /^no\.?$/, /^번호$/] },
  { key: "fixed", label: "고정 글자(직접 입력)", match: [] },
  { key: "blank", label: "빈칸", match: [] },
];

export const SHIP_FIELD_MAP: Record<string, ShipField> = Object.fromEntries(SHIP_FIELDS.map((f) => [f.key, f]));

export interface ShipColumn {
  header: string;
  field: ShipFieldKey;
  /** field === "fixed" 일 때 넣을 글자 */
  fixed?: string;
}

/** 제목 글자 비교용 — 공백·괄호 안 '*' 표시 등을 지운다 */
export function normHeader(s: unknown): string {
  return String(s ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s*·:_\- ]/g, "")
    .trim();
}

/**
 * 자동 맞춤 검사 순서 — "받는분전화번호" 가 '받는 분 이름' 으로, "보내는분주소" 가 '보내는 분 이름' 으로
 * 잘못 잡히지 않도록 연락처·우편번호·주소·보내는 분을 이름보다 먼저 본다.
 */
const GUESS_ORDER: ShipFieldKey[] = [
  "orderRef", "trackingNo", "courierName", "customerCode", "freightType", "boxQty",
  "senderPhone", "senderZip", "senderAddress", "senderName",
  "receiverPhone2", "receiverPhone", "receiverZip", "receiverAddress", "receiverName",
  "orderNo", "orderDate", "itemNameFirst", "itemName", "optionName", "quantity", "itemCount", "memo", "amount", "sellerName", "rowNo",
];

/** 엑셀 제목 한 칸 → 가장 그럴듯한 필드. 못 찾으면 빈칸 */
export function guessField(header: string): ShipFieldKey {
  const h = normHeader(header);
  if (!h) return "blank";
  for (const key of GUESS_ORDER) {
    const f = SHIP_FIELD_MAP[key];
    if (f && f.match.some((re) => re.test(h))) return f.key;
  }
  return "blank";
}

/** 저장된 열 구성(JSON) 검사 — 모르는 필드·빈 제목은 버린다 */
export function sanitizeColumns(raw: unknown): ShipColumn[] {
  let arr: unknown = raw;
  if (typeof raw === "string") {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  const out: ShipColumn[] = [];
  for (const c of arr.slice(0, 80)) {
    if (!c || typeof c !== "object") continue;
    const o = c as Record<string, unknown>;
    const header = String(o.header ?? "").trim().slice(0, 100);
    const field = String(o.field ?? "") as ShipFieldKey;
    if (!header || !SHIP_FIELD_MAP[field]) continue;
    const col: ShipColumn = { header, field };
    if (field === "fixed") col.fixed = String(o.fixed ?? "").slice(0, 200);
    out.push(col);
  }
  return out;
}

export const FREIGHT_TYPES = [
  { value: "CREDIT", label: "신용(월정산)" },
  { value: "PREPAID", label: "선불" },
  { value: "COD", label: "착불" },
] as const;

export function freightLabel(v?: string | null): string {
  return FREIGHT_TYPES.find((f) => f.value === v)?.label.replace(/\(.*\)/, "") ?? "신용";
}

/** 출처 표시 */
export const SHIP_SOURCE_LABEL: Record<string, string> = {
  ORDER: "상품 주문",
  SHOP: "셀러샵 주문서",
  MALL: "폐쇄몰 주문",
  PACKAGE: "패키지 발주서",
};
