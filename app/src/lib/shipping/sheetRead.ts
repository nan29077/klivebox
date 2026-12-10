/** 송장관리 — 서버 전용. 올린 엑셀의 제목 줄 찾기 */
import * as XLSX from "xlsx";
import { readFirstSheet } from "@/lib/shipping/safeSheet";
import { guessField, normHeader } from "./fields";

export async function readGrid(file: Blob, maxRows: number): Promise<string[][]> {
  const ws = await readFirstSheet(file, { maxRows, allowCsv: true });
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "", raw: false, blankrows: false });
  return aoa.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? "").trim()) : []));
}

/**
 * 제목 줄 위치 — 처음 10줄 가운데 '알아볼 수 있는 제목' 이 가장 많은 줄.
 * extra 로 꼭 있어야 하는 제목(예: 송장번호)이 있는 줄에 가산점을 준다.
 */
export function findHeaderRow(grid: string[][], extra?: RegExp): number {
  let best = -1;
  let bestScore = 0;
  for (let i = 0; i < Math.min(grid.length, 10); i++) {
    const row = grid[i] ?? [];
    const filled = row.filter((c) => c).length;
    if (filled < 2) continue;
    let score = row.filter((c) => c && guessField(c) !== "blank").length;
    if (extra && row.some((c) => extra.test(normHeader(c)))) score += 5;
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  }
  if (best >= 0) return best;
  // 알아보는 제목이 없으면 처음으로 2칸 이상 채워진 줄
  return grid.findIndex((r) => r.filter((c) => c).length >= 2);
}
