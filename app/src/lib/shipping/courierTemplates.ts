/**
 * 송장관리 — 택배사별 기본 엑셀 양식 (2026-12-02).
 *
 * 각 택배사 업무 프로그램의 '엑셀 일괄 접수(대량 등록)' 에 올리기 쉬운 열 구성이다.
 * 택배사·지점·계약마다 실제 양식이 조금씩 다를 수 있어서,
 * 계약 택배사에서 받은 양식 파일을 [양식 관리]에 올리면 그 양식이 우선한다.
 * (실제 양식 파일을 받으면 이 기본값도 거기에 맞춰 고친다)
 *
 * 공통 원칙
 *  · '관리번호' 열을 꼭 넣는다 — 택배사 결과 파일(송장번호)에 그대로 돌아와야 송장을 자동으로 붙일 수 있다.
 *  · 받는 분 이름·휴대폰·주소·상품명·수량·배송 메모는 모든 양식에 들어간다.
 */
import type { ShipColumn } from "./fields";

export interface BuiltinTemplate {
  key: string; // "builtin:CJ"
  courierCode: string;
  name: string;
  /** 택배사 프로그램 이름(안내용) */
  program?: string;
  columns: ShipColumn[];
}

const c = (header: string, field: ShipColumn["field"], fixed?: string): ShipColumn =>
  fixed !== undefined ? { header, field, fixed } : { header, field };

/** 어느 택배사든 쓸 수 있는 표준 양식 */
const STANDARD: ShipColumn[] = [
  c("관리번호", "orderRef"),
  c("받는분", "receiverName"),
  c("받는분 휴대폰", "receiverPhone"),
  c("받는분 기타연락처", "receiverPhone2"),
  c("우편번호", "receiverZip"),
  c("받는분 주소", "receiverAddress"),
  c("상품명", "itemName"),
  c("수량", "quantity"),
  c("배송메시지", "memo"),
  c("보내는분", "senderName"),
  c("보내는분 전화", "senderPhone"),
  c("보내는분 주소", "senderAddress"),
  c("주문번호", "orderNo"),
];

export const BUILTIN_TEMPLATES: BuiltinTemplate[] = [
  {
    key: "builtin:CJ",
    courierCode: "CJ",
    name: "CJ대한통운 기본 양식",
    program: "CJ대한통운 기업 고객용 프로그램(엑셀 일괄 등록)",
    columns: [
      c("고객주문번호", "orderRef"),
      c("받는분성명", "receiverName"),
      c("받는분전화번호", "receiverPhone"),
      c("받는분기타연락처", "receiverPhone2"),
      c("받는분우편번호", "receiverZip"),
      c("받는분주소(전체, 분할)", "receiverAddress"),
      c("품목명", "itemName"),
      c("내품수량", "quantity"),
      c("박스수량", "boxQty"),
      c("운임구분", "freightType"),
      c("배송메세지1", "memo"),
      c("보내는분성명", "senderName"),
      c("보내는분전화번호", "senderPhone"),
      c("보내는분우편번호", "senderZip"),
      c("보내는분주소(전체, 분할)", "senderAddress"),
      c("고객코드", "customerCode"),
    ],
  },
  {
    key: "builtin:LOGEN",
    courierCode: "LOGEN",
    name: "로젠택배 기본 양식",
    program: "로젠택배 기업 고객용 프로그램(엑셀 일괄 등록)",
    columns: [
      c("주문번호", "orderRef"),
      c("수하인명", "receiverName"),
      c("수하인주소", "receiverAddress"),
      c("수하인우편번호", "receiverZip"),
      c("수하인전화번호", "receiverPhone2"),
      c("수하인휴대폰번호", "receiverPhone"),
      c("택배수량", "boxQty"),
      c("운임구분", "freightType"),
      c("물품명", "itemName"),
      c("수량", "quantity"),
      c("배송메세지", "memo"),
      c("송하인명", "senderName"),
      c("송하인전화번호", "senderPhone"),
      c("송하인주소", "senderAddress"),
      c("거래처코드", "customerCode"),
    ],
  },
  {
    key: "builtin:EPOST",
    courierCode: "EPOST",
    name: "우체국택배 기본 양식",
    program: "우체국 계약 소포(엑셀 일괄 접수)",
    columns: [
      c("주문번호", "orderRef"),
      c("받는분", "receiverName"),
      c("우편번호", "receiverZip"),
      c("주소", "receiverAddress"),
      c("휴대전화", "receiverPhone"),
      c("일반전화", "receiverPhone2"),
      c("내용품명", "itemName"),
      c("수량", "quantity"),
      c("배송시요청사항", "memo"),
      c("고객번호", "customerCode"),
    ],
  },
  {
    key: "builtin:LOTTE",
    courierCode: "LOTTE",
    name: "롯데택배 기본 양식",
    program: "롯데택배 기업 고객용 프로그램(엑셀 일괄 등록)",
    columns: [
      c("주문번호", "orderRef"),
      c("받는분", "receiverName"),
      c("받는분전화", "receiverPhone2"),
      c("받는분핸드폰", "receiverPhone"),
      c("받는분우편번호", "receiverZip"),
      c("받는분주소", "receiverAddress"),
      c("상품명", "itemName"),
      c("수량", "quantity"),
      c("박스수량", "boxQty"),
      c("운임구분", "freightType"),
      c("배송메시지", "memo"),
      c("보내는분", "senderName"),
      c("보내는분전화", "senderPhone"),
      c("보내는분주소", "senderAddress"),
      c("거래처코드", "customerCode"),
    ],
  },
  {
    key: "builtin:HANJIN",
    courierCode: "HANJIN",
    name: "한진택배 기본 양식",
    program: "한진택배 기업 고객용 프로그램(엑셀 일괄 등록)",
    columns: [
      c("주문번호", "orderRef"),
      c("받으시는분", "receiverName"),
      c("전화번호", "receiverPhone2"),
      c("핸드폰", "receiverPhone"),
      c("우편번호", "receiverZip"),
      c("주소", "receiverAddress"),
      c("품명", "itemName"),
      c("수량", "quantity"),
      c("박스수량", "boxQty"),
      c("운임구분", "freightType"),
      c("배송메시지", "memo"),
      c("보내는분", "senderName"),
      c("보내는분전화", "senderPhone"),
      c("보내는분주소", "senderAddress"),
      c("고객코드", "customerCode"),
    ],
  },
  {
    key: "builtin:KYUNGDONG",
    courierCode: "KYUNGDONG",
    name: "경동택배 기본 양식",
    columns: [
      c("주문번호", "orderRef"),
      c("받는분", "receiverName"),
      c("받는분핸드폰", "receiverPhone"),
      c("받는분전화", "receiverPhone2"),
      c("받는분주소", "receiverAddress"),
      c("품명", "itemName"),
      c("수량", "quantity"),
      c("포장수량", "boxQty"),
      c("운임구분", "freightType"),
      c("비고", "memo"),
      c("보내는분", "senderName"),
      c("보내는분전화", "senderPhone"),
      c("보내는분주소", "senderAddress"),
    ],
  },
  { key: "builtin:DAESIN", courierCode: "DAESIN", name: "대신택배 기본 양식", columns: STANDARD },
  { key: "builtin:ILYANG", courierCode: "ILYANG", name: "일양로지스 기본 양식", columns: STANDARD },
  { key: "builtin:CU", courierCode: "CU", name: "CU편의점택배 기본 양식", columns: STANDARD },
  { key: "builtin:GS25", courierCode: "GS25", name: "GS25편의점택배 기본 양식", columns: STANDARD },
  { key: "builtin:OTHER", courierCode: "OTHER", name: "표준 양식(모든 택배사)", columns: STANDARD },
];

export function builtinTemplate(key?: string | null): BuiltinTemplate | undefined {
  return BUILTIN_TEMPLATES.find((t) => t.key === key);
}

/** 택배사 코드 → 그 택배사 기본 양식(없으면 표준 양식) */
export function builtinForCourier(code?: string | null): BuiltinTemplate {
  return BUILTIN_TEMPLATES.find((t) => t.courierCode === code) ?? (builtinTemplate("builtin:OTHER") as BuiltinTemplate);
}
