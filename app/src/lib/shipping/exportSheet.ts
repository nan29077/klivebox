/**
 * 송장관리 — 서버 전용. 주문 목록 + 양식 열 구성 + 계약 정보 → 엑셀 파일.
 * 모든 칸은 글자(text)로 넣는다 — 전화번호 앞 0, 긴 주문번호가 숫자로 바뀌지 않게.
 */
import * as XLSX from "xlsx";
import { fmtPhone } from "@/lib/format";
import { courierLabel, COURIER_OTHER } from "@/lib/courier";
import { freightLabel, type ShipColumn } from "./fields";
import { itemSummary, type ShipRow } from "./scope";

export interface ContractInfo {
  courierCode: string;
  courierName?: string | null;
  customerCode?: string | null;
  senderName?: string | null;
  senderPhone?: string | null;
  senderZip?: string | null;
  senderAddress?: string | null;
  freightType?: string | null;
  boxQty?: number | null;
}

const kstDate = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
};

/** 엑셀 수식으로 해석될 수 있는 글자 앞에 ' 를 붙이지 않고 공백을 넣어 막는다 (CSV/수식 주입 방지) */
const safeText = (v: unknown) => {
  const s = String(v ?? "").replace(/[\r\n\t]+/g, " ").trim();
  return /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? ` ${s}` : s;
};

export function cellValue(row: ShipRow, col: ShipColumn, contract: ContractInfo | null, index: number): string {
  const qty = row.items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
  switch (col.field) {
    case "orderRef":
      return row.ref;
    case "orderNo":
      return row.orderNo;
    case "orderDate":
      return kstDate(row.orderedAt);
    case "receiverName":
      return row.receiverName;
    case "receiverPhone":
    case "receiverPhone2":
      return row.receiverPhone ? fmtPhone(row.receiverPhone) : "";
    case "receiverZip":
      return row.receiverZip;
    case "receiverAddress":
      return row.receiverAddress;
    case "itemName":
      return itemSummary(row.items, 200);
    case "itemNameFirst": {
      const first = row.items[0]?.name ?? "";
      return row.items.length > 1 ? `${first} 외 ${row.items.length - 1}건` : first;
    }
    case "optionName":
      return row.items.map((it) => it.option).filter(Boolean).join(", ");
    case "quantity":
      return String(qty || 1);
    case "itemCount":
      return String(row.items.length || 1);
    case "memo":
      return row.memo;
    case "amount":
      return String(Math.round(row.amount));
    case "sellerName":
      return row.sellerName;
    case "senderName":
      return contract?.senderName ?? "";
    case "senderPhone":
      return contract?.senderPhone ? fmtPhone(contract.senderPhone) : "";
    case "senderZip":
      return contract?.senderZip ?? "";
    case "senderAddress":
      return contract?.senderAddress ?? "";
    case "customerCode":
      return contract?.customerCode ?? "";
    case "freightType":
      return contract ? freightLabel(contract.freightType) : "";
    case "boxQty":
      return String(contract?.boxQty && contract.boxQty > 0 ? contract.boxQty : 1);
    case "courierName":
      return contract ? (contract.courierCode === COURIER_OTHER ? contract.courierName ?? "" : courierLabel(contract.courierCode)) : row.courier ?? "";
    case "trackingNo":
      return row.tracking ?? "";
    case "rowNo":
      return String(index + 1);
    case "fixed":
      return col.fixed ?? "";
    default:
      return "";
  }
}

export function buildShippingWorkbook(rows: ShipRow[], columns: ShipColumn[], contract: ContractInfo | null): Buffer {
  // 올린 양식에서 제목이 비어 있던 칸은 빈 제목 그대로 내보낸다(양식 칸 위치 유지)
  const aoa: string[][] = [columns.map((c) => (/^\(빈 제목 \d+\)$/.test(c.header) ? "" : c.header))];
  rows.forEach((r, i) => aoa.push(columns.map((c) => safeText(cellValue(r, c, contract, i)))));
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  // 모든 칸을 글자 형식으로
  for (const key of Object.keys(ws)) {
    if (key.startsWith("!")) continue;
    const cell = (ws as any)[key];
    if (cell && typeof cell === "object") {
      cell.t = "s";
      cell.z = "@";
    }
  }
  ws["!cols"] = columns.map((c) => {
    const w = c.field === "receiverAddress" || c.field === "senderAddress" ? 40 : c.field === "itemName" ? 36 : Math.max(10, Math.min(24, c.header.length * 2 + 2));
    return { wch: w };
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "송장");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
