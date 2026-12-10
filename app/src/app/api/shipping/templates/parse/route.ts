import { NextRequest, NextResponse } from "next/server";
import { SpreadsheetError } from "@/lib/shipping/safeSheet";
import { ShipError } from "@/lib/shipping/scope";
import { guessField } from "@/lib/shipping/fields";
import { findHeaderRow, readGrid } from "@/lib/shipping/sheetRead";
import { shipErrorResponse, shipViewer } from "@/lib/shipping/server";

export const dynamic = "force-dynamic";

/**
 * POST /api/shipping/templates/parse (form-data file)
 * 택배사·3PL 에서 받은 양식 엑셀의 제목 줄을 읽어, 칸마다 들어갈 값을 추측해 돌려준다.
 * 저장은 하지 않는다 — 화면에서 확인·수정한 뒤 POST /api/shipping/templates 로 저장.
 */
export async function POST(req: NextRequest) {
  try {
    await shipViewer();
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof Blob) || file.size === 0) throw new ShipError("양식 엑셀 파일을 골라 주세요.");
    let grid: string[][];
    try {
      grid = await readGrid(file, 30);
    } catch (e) {
      if (e instanceof SpreadsheetError) throw new ShipError(e.message);
      throw e;
    }
    const h = findHeaderRow(grid);
    if (h < 0) throw new ShipError("엑셀에서 제목 줄을 찾지 못했어요. 첫 줄에 칸 제목이 있는지 확인해 주세요.");
    const headers = (grid[h] ?? []).map((c) => c.trim());
    // 뒤쪽 빈 칸은 버리고, 중간 빈 칸은 '빈칸' 열로 남긴다(양식 칸 위치 유지)
    let last = headers.length - 1;
    while (last >= 0 && !headers[last]) last--;
    const cols = headers.slice(0, last + 1).map((header, i) => ({
      header: header || `(빈 제목 ${i + 1})`,
      field: header ? guessField(header) : "blank",
    }));
    if (!cols.length) throw new ShipError("양식에 칸 제목이 없어요.");
    if (cols.length > 80) throw new ShipError("칸이 너무 많아요(80칸 이하).");
    const sample = (grid[h + 1] ?? []).slice(0, cols.length);
    const name = String((file as File).name ?? "").slice(0, 191);
    return NextResponse.json({ columns: cols, sample, headerRow: h + 1, fileName: name });
  } catch (e) {
    return shipErrorResponse(e, "templates:parse");
  }
}
