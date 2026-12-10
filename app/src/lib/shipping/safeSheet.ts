/**
 * 송장관리 전용 사본 — lib/safe-spreadsheet.ts 와 같은 내용(K 라이브 박스에는 원본이 없어 두 앱이 같은 코드를 쓰도록 복사).
 */
import * as XLSX from "xlsx";

/**
 * 업로드된 엑셀 파일을 "파싱 전에" 검사한 뒤 첫 번째 시트만 읽는다.
 *
 * - 파일 크기 제한
 * - 내용(매직 바이트) 기준 형식 확인: xlsx(ZIP)·xls(CFB)만 허용, CSV는 옵션
 *   → SheetJS가 HTML·SYLK·XML 등 다른 형식으로 자동 판별해 파싱하는 경로 차단
 * - xlsx(ZIP)는 압축 해제 후 총 크기·파일 개수를 미리 계산해 압축 폭탄 차단
 * - 첫 시트만, 최대 행 수까지만 파싱(sheetRows), 수식·서식·매크로 파싱 끔
 */

export class SpreadsheetError extends Error {}

type ReadOptions = {
  /** 업로드 파일 최대 크기(바이트) */
  maxBytes?: number;
  /** 파싱할 최대 행 수(제목 행 포함). 이보다 많으면 잘려서 읽힘 → 호출부의 행 수 검사가 초과로 판정 */
  maxRows: number;
  /** CSV 허용 여부 (기본 false) */
  allowCsv?: boolean;
};

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024; // 5MB
const MAX_UNZIPPED_BYTES = 60 * 1024 * 1024; // 압축 해제 총량 60MB
const MAX_ZIP_ENTRIES = 1000;

function isZip(buf: Buffer) {
  return buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50;
}

function isCfb(buf: Buffer) {
  return buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
}

/** ZIP 중앙 디렉터리를 읽어 압축 해제 총 크기와 항목 수를 검사 */
function assertZipSafe(buf: Buffer) {
  // End of Central Directory(EOCD)는 파일 끝 22~65557바이트 안에 있음
  const minPos = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new SpreadsheetError("엑셀 파일이 손상되었습니다");

  const entries = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (entries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new SpreadsheetError("지원하지 않는 엑셀 파일 형식입니다"); // ZIP64
  }
  if (entries > MAX_ZIP_ENTRIES) throw new SpreadsheetError("엑셀 파일 구성이 올바르지 않습니다");
  if (cdOffset + cdSize > buf.length) throw new SpreadsheetError("엑셀 파일이 손상되었습니다");

  let pos = cdOffset;
  let total = 0;
  for (let n = 0; n < entries; n++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new SpreadsheetError("엑셀 파일이 손상되었습니다");
    }
    const uncompressed = buf.readUInt32LE(pos + 24);
    if (uncompressed === 0xffffffff) throw new SpreadsheetError("지원하지 않는 엑셀 파일 형식입니다");
    total += uncompressed;
    if (total > MAX_UNZIPPED_BYTES) throw new SpreadsheetError("엑셀 파일 내용이 너무 큽니다");
    pos += 46 + buf.readUInt16LE(pos + 28) + buf.readUInt16LE(pos + 30) + buf.readUInt16LE(pos + 32);
  }
}

/** CSV로 허용할 때도 HTML·SYLK 등으로 자동 판별되는 내용은 거절 */
function assertPlainCsv(buf: Buffer) {
  const head = buf.subarray(0, 512).toString("utf8").replace(/^﻿/, "").trimStart();
  if (head.startsWith("<") || /^ID;/i.test(head) || /^TABLE\r?\n/i.test(head) || /^\{\\rtf/i.test(head)) {
    throw new SpreadsheetError("CSV 파일 형식이 올바르지 않습니다");
  }
}

/** 파일 → 첫 시트 워크시트. 검사 실패 시 SpreadsheetError(사용자에게 보여줄 메시지) */
export async function readFirstSheet(file: Blob, opts: ReadOptions): Promise<XLSX.WorkSheet> {
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  if (file.size === 0) throw new SpreadsheetError("빈 파일입니다");
  if (file.size > maxBytes) {
    throw new SpreadsheetError(`${Math.floor(maxBytes / 1024 / 1024)}MB 이하 파일만 올릴 수 있습니다`);
  }

  const buf = Buffer.from(await file.arrayBuffer());
  if (isZip(buf)) {
    assertZipSafe(buf);
  } else if (isCfb(buf)) {
    // xls: 압축이 없어 파싱 크기가 파일 크기에 묶임
  } else if (opts.allowCsv) {
    assertPlainCsv(buf);
  } else {
    throw new SpreadsheetError("엑셀(.xlsx, .xls) 파일만 올릴 수 있습니다");
  }

  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(buf, {
      type: "buffer",
      sheets: 0, // 첫 시트만
      sheetRows: opts.maxRows,
      cellFormula: false,
      cellHTML: false,
      cellStyles: false,
      bookVBA: false,
      bookFiles: false,
    });
  } catch {
    throw new SpreadsheetError("엑셀 파일을 읽을 수 없습니다. 양식을 확인해주세요");
  }
  const first = wb.SheetNames[0];
  const ws = first ? wb.Sheets[first] : undefined;
  if (!ws) throw new SpreadsheetError("엑셀에 시트가 없습니다");
  return ws;
}
