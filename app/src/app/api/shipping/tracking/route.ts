import { NextRequest, NextResponse } from "next/server";
import { normalizeTracking, COURIER_OTHER } from "@/lib/courier";
import { SpreadsheetError } from "@/lib/shipping/safeSheet";
import { collectShipRows, parseRef, refOf, rowsByRefs, ShipError, type ShipRow } from "@/lib/shipping/scope";
import { guessField, normHeader } from "@/lib/shipping/fields";
import { findHeaderRow, readGrid } from "@/lib/shipping/sheetRead";
import { applyTracking, courierDisplay, courierFromText, type CourierPick } from "@/lib/shipping/apply";
import { getContract, validCourierCode } from "@/lib/shipping/templates";
import { shipErrorResponse, shipViewer } from "@/lib/shipping/server";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_LINES = 2000;
const TRACK_RE = /운송장|송장번호|^송장$|invoice|waybill|trackingno/;
const REF_STRONG = /고객주문번호|관리번호|주문관리|고객관리|참조번호/;
const REF_WEAK = /^주문번호$|주문no|orderno|주문코드/;
const COURIER_RE = /^(택배사|배송사|운송사|택배사명)$/;

type Line = {
  rowNo: number;
  refText: string;
  tracking: string | null;
  trackingRaw: string;
  courier: CourierPick | null;
  name: string;
  phone: string;
};

type Preview = {
  rowNo: number;
  ref: string | null;
  orderNo: string | null;
  receiverName: string | null;
  courier: string | null;
  tracking: string | null;
  prevTracking: string | null;
  action: "new" | "update" | "same" | "skip";
  reason: string | null;
};

const digits = (s: string) => s.replace(/\D/g, "");

function recipientKey(name: string, phone: string): string | null {
  const normalizedName = name.normalize("NFKC").replace(/\s+/g, "");
  const normalizedPhone = phone.normalize("NFKC").trim();
  const number = digits(normalizedPhone);
  if (!normalizedName || !/^[+\d\s()-]+$/.test(normalizedPhone) || number.length < 8 || number.length > 15) return null;
  return `${normalizedName}|${number}`;
}

/**
 * POST /api/shipping/tracking (form-data)
 *   file        택배사·3PL 이 돌려준 엑셀(송장번호가 들어 있는 파일)
 *   contractId  계약 택배사(엑셀에 택배사 칸이 없을 때 쓸 택배사) — 또는 courierCode(+courierName)
 *   mode        preview(기본) | apply
 *
 * 주문 찾는 순서: ① 관리번호(O-/S-/M-/P- 로 시작) ② 주문번호 ③ 받는 분 이름+휴대폰(딱 1건일 때만)
 * 내가 처리할 수 없는 주문·취소된 주문은 건너뛰고 이유를 알려 준다.
 */
export async function POST(req: NextRequest) {
  try {
    const v = await shipViewer();
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof Blob) || file.size === 0) throw new ShipError("송장번호가 들어 있는 엑셀 파일을 골라 주세요.");
    const mode = form.get("mode") === "apply" ? "apply" : "preview";

    // 기본 택배사 (엑셀에 택배사 칸이 없을 때)
    let fallback: CourierPick | null = null;
    const contractId = String(form.get("contractId") ?? "").trim();
    if (contractId) {
      const c = await getContract(v, contractId);
      fallback = { code: c.courierCode, name: c.courierName };
    } else {
      const code = validCourierCode(form.get("courierCode"));
      if (code) fallback = { code, name: String(form.get("courierName") ?? "").trim() || null };
    }

    let grid: string[][];
    try {
      grid = await readGrid(file, MAX_LINES + 12);
    } catch (e) {
      if (e instanceof SpreadsheetError) throw new ShipError(e.message);
      throw e;
    }
    const h = findHeaderRow(grid, TRACK_RE);
    if (h < 0) throw new ShipError("엑셀에서 제목 줄을 찾지 못했어요.");
    const head = (grid[h] ?? []).map((c) => normHeader(c));
    const trackCol = head.findIndex((c) => TRACK_RE.test(c) && !/택배사/.test(c));
    if (trackCol < 0) throw new ShipError("'운송장번호' 또는 '송장번호' 칸을 찾지 못했어요. 제목 줄을 확인해 주세요.");
    let refCol = head.findIndex((c) => REF_STRONG.test(c));
    if (refCol < 0) refCol = head.findIndex((c) => REF_WEAK.test(c));
    const courierCol = head.findIndex((c) => COURIER_RE.test(c));
    const nameCol = head.findIndex((c, i) => i !== refCol && guessField(c) === "receiverName");
    const phoneCol = head.findIndex((c, i) => i !== refCol && i !== trackCol && guessField(c) === "receiverPhone");

    const body = grid.slice(h + 1);
    if (body.length > MAX_LINES) throw new ShipError(`한 번에 ${MAX_LINES.toLocaleString()}줄까지 올릴 수 있어요.`);
    const lines: Line[] = [];
    body.forEach((r, i) => {
      const raw = String(r[trackCol] ?? "").trim();
      if (!raw) return; // 송장 칸이 빈 줄은 조용히 건너뜀
      let refText = refCol >= 0 ? String(r[refCol] ?? "").trim() : "";
      // 관리번호가 다른 칸으로 옮겨져 돌아온 경우 — 줄 전체에서 찾는다
      if (!parseRef(refText)) {
        const any = r.find((c) => parseRef(c));
        if (any) refText = any;
      }
      lines.push({
        rowNo: h + 2 + i,
        refText,
        tracking: normalizeTracking(raw),
        trackingRaw: raw,
        courier: courierCol >= 0 ? courierFromText(r[courierCol]) : null,
        name: nameCol >= 0 ? String(r[nameCol] ?? "").trim() : "",
        phone: phoneCol >= 0 ? String(r[phoneCol] ?? "").trim() : "",
      });
    });
    if (!lines.length) throw new ShipError("송장번호가 적힌 줄이 없어요.");

    // ① 관리번호·② 주문번호로 찾기
    const refsWanted = new Set<string>();
    for (const l of lines) {
      const p = parseRef(l.refText);
      if (p) refsWanted.add(refOf(p.source, p.key));
      else if (l.refText) {
        refsWanted.add(`O-${l.refText}`);
        refsWanted.add(`M-${l.refText}`);
      }
    }
    const byRef = new Map<string, ShipRow>();
    if (refsWanted.size) for (const r of await rowsByRefs(v, [...refsWanted])) byRef.set(r.ref, r);

    // 관리번호가 없으면 이름과 전체 연락처가 모두 일치하는 주문만 후보로 둔다.
    const byRecipient = new Map<string, ShipRow[]>();
    const wanted = new Set(lines.filter((l) => !l.refText).map((l) => recipientKey(l.name, l.phone)).filter(Boolean));
    if (wanted.size) {
      const candidates = await collectShipRows(v, { from: new Date(Date.now() - 120 * 24 * 3600 * 1000), includeExportMarks: false });
      for (const candidate of candidates) {
        const key = recipientKey(candidate.receiverName, candidate.receiverPhone);
        if (!key || !wanted.has(key)) continue;
        const group = byRecipient.get(key);
        if (group) group.push(candidate);
        else byRecipient.set(key, [candidate]);
      }
    }

    const seen = new Set<string>();
    const preview: Preview[] = [];
    const todo: { line: Line; row: ShipRow; courier: CourierPick; idx: number }[] = [];
    for (const l of lines) {
      const base: Preview = { rowNo: l.rowNo, ref: null, orderNo: null, receiverName: l.name || null, courier: null, tracking: l.tracking, prevTracking: null, action: "skip", reason: null };
      if (!l.tracking) {
        preview.push({ ...base, tracking: l.trackingRaw, reason: "송장번호 형식이 맞지 않음(영문·숫자 6~30자)" });
        continue;
      }
      let row: ShipRow | undefined;
      const p = parseRef(l.refText);
      if (p) row = byRef.get(refOf(p.source, p.key));
      else if (l.refText) {
        const order = byRef.get(`O-${l.refText}`);
        const mallOrder = byRef.get(`M-${l.refText}`);
        if (order && mallOrder) {
          preview.push({ ...base, reason: "주문번호가 여러 주문과 일치함(관리번호를 넣어 주세요)" });
          continue;
        }
        row = order ?? mallOrder;
      } else {
        const key = recipientKey(l.name, l.phone);
        const hits = key ? byRecipient.get(key) ?? [] : [];
        if (!key || hits.length !== 1) {
          const reason = !key ? "관리번호가 없으면 받는 분 이름과 전체 연락처가 모두 필요함"
            : hits.length ? "같은 이름·연락처 주문이 여러 건임(관리번호를 넣어 주세요)"
            : "이름과 연락처가 일치하는 주문이 없음";
          preview.push({ ...base, reason });
          continue;
        }
        if (hits[0].tracking && hits[0].tracking !== l.tracking) {
          preview.push({ ...base, reason: "기존 송장을 변경하려면 관리번호를 넣어 주세요" });
          continue;
        }
        row = hits[0];
      }
      if (!row) {
        preview.push({ ...base, ref: l.refText || null, reason: l.refText ? "주문을 찾을 수 없음(또는 내가 처리할 주문이 아님)" : "관리번호·주문번호 칸이 비어 있음" });
        continue;
      }
      const filled: Preview = { ...base, ref: row.ref, orderNo: row.orderNo, receiverName: row.receiverName, prevTracking: row.tracking };
      if (seen.has(row.ref)) {
        preview.push({ ...filled, reason: "같은 주문이 파일에 두 번 있음(앞 줄만 반영)" });
        continue;
      }
      seen.add(row.ref);
      const courier = l.courier ?? fallback;
      if (!courier) {
        preview.push({ ...filled, reason: "택배사를 알 수 없음 — 계약 택배사를 골라 주세요" });
        continue;
      }
      if (courier.code === COURIER_OTHER && !courier.name) {
        preview.push({ ...filled, reason: "택배사 이름이 비어 있음" });
        continue;
      }
      filled.courier = courierDisplay(courier);
      if (!row.canApply) {
        preview.push({ ...filled, reason: row.blockReason || "처리할 수 없는 주문" });
        continue;
      }
      const same = row.tracking === l.tracking && (row.courier ?? "") === filled.courier;
      filled.action = same ? "same" : row.tracking ? "update" : "new";
      preview.push(filled);
      if (!same) todo.push({ line: l, row, courier, idx: preview.length - 1 });
    }

    if (mode === "apply") {
      for (const t of todo) {
        try {
          const r = await applyTracking(v, t.row, t.courier, t.line.tracking as string);
          if (r.action === "same") preview[t.idx].action = "same";
        } catch (e) {
          preview[t.idx].action = "skip";
          preview[t.idx].reason = String((e as Error)?.message || "저장하지 못함").slice(0, 80);
        }
      }
    }

    const counts = {
      total: preview.length,
      new: preview.filter((p) => p.action === "new").length,
      update: preview.filter((p) => p.action === "update").length,
      same: preview.filter((p) => p.action === "same").length,
      skip: preview.filter((p) => p.action === "skip").length,
    };
    return NextResponse.json({
      mode,
      counts,
      lines: preview.slice(0, 1000),
      columns: {
        tracking: grid[h][trackCol] ?? null,
        ref: refCol >= 0 ? grid[h][refCol] : null,
        courier: courierCol >= 0 ? grid[h][courierCol] : null,
        name: nameCol >= 0 ? grid[h][nameCol] : null,
        phone: phoneCol >= 0 ? grid[h][phoneCol] : null,
      },
      fallbackCourier: fallback ? courierDisplay(fallback) : null,
    });
  } catch (e) {
    return shipErrorResponse(e, "tracking");
  }
}
