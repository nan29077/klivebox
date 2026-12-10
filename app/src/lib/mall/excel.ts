// 폐쇄몰 상품 엑셀 대량 등록 — 열 정의와 행 검증(순수 함수)
export const MALL_EXCEL_COLUMNS = [
  { key: "externalId", label: "상품코드", hint: "본사 상품코드. 같은 코드가 있으면 수정됩니다(선택)" },
  { key: "name", label: "상품명", hint: "필수" },
  { key: "brandName", label: "브랜드", hint: "" },
  { key: "sourceCategory", label: "본사분류", hint: "카테고리 연결표로 자동 연결" },
  { key: "categoryName", label: "카테고리", hint: "우리 카테고리 이름(비우면 본사분류로 연결)" },
  { key: "listPrice", label: "정상가", hint: "필수, 숫자" },
  { key: "supplyPrice", label: "공급가", hint: "필수, 숫자" },
  { key: "shippingFee", label: "배송비", hint: "비우면 기본 배송비" },
  { key: "stock", label: "재고", hint: "비우면 재고 관리 안 함" },
  { key: "thumbnail", label: "대표이미지URL", hint: "" },
  { key: "images", label: "추가이미지URL", hint: "여러 개는 쉼표(,)로" },
  { key: "options", label: "옵션", hint: "예: 레드:0|블루:2000 (이름:추가금)" },
  { key: "description", label: "상세설명", hint: "HTML 또는 글" },
  { key: "livePrice", label: "라이브특가", hint: "선택. 라이브 판매가(원). 폐쇄몰 회원가가 이보다 낮으면 등록이 막혀요. 비우면 기존 값 유지" },
  { key: "coupangPrice", label: "쿠팡최저가", hint: "선택. 쿠팡 최저 상품가(원, 배송비 제외). 비우면 기존 값 유지" },
  { key: "naverPrice", label: "네이버최저가", hint: "선택. 네이버 최저 상품가(원, 배송비 제외). 비우면 기존 값 유지" },
] as const;

export type MallExcelRow = {
  row: number;
  externalId: string | null;
  name: string;
  brandName: string | null;
  sourceCategory: string | null;
  categoryName: string | null;
  listPrice: number;
  supplyPrice: number;
  shippingFee: number;
  stock: number | null;
  thumbnail: string | null;
  images: string[];
  options: { label: string; extraPrice: number }[];
  description: string | null;
  /** 라이브 특가(원). null = 칸이 비어 있음(기존 값 유지) */
  livePrice: number | null;
  /** 쿠팡·네이버 최저가(원). null = 칸이 비어 있음(기존 값 유지) — 2026-11-23 */
  coupangPrice: number | null;
  naverPrice: number | null;
};

const cell = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const toNum = (v: unknown) => {
  const s = cell(v).replace(/[,원\s]/g, "");
  return s === "" ? NaN : Number(s);
};

/** 헤더 이름(한글 라벨)으로 열을 찾는다. 행 배열 → 검증된 행 + 오류 목록 */
export function parseMallExcel(rows: Record<string, unknown>[]): { items: MallExcelRow[]; errors: string[] } {
  const items: MallExcelRow[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  rows.forEach((r, idx) => {
    const row = idx + 2; // 1행은 헤더
    const get = (label: string) => r[label];
    const name = cell(get("상품명"));
    if (!name && Object.values(r).every((v) => cell(v) === "")) return; // 빈 줄
    const listPrice = toNum(get("정상가"));
    const supplyPrice = toNum(get("공급가"));
    const ship = toNum(get("배송비"));
    const stock = toNum(get("재고"));
    const live = toNum(get("라이브특가"));
    const cp = toNum(get("쿠팡최저가"));
    const nv = toNum(get("네이버최저가"));
    const problems: string[] = [];
    if (!name) problems.push("상품명 없음");
    if (!(listPrice > 0)) problems.push("정상가 확인");
    if (!(supplyPrice >= 0)) problems.push("공급가 확인");
    if (listPrice > 0 && supplyPrice > listPrice) problems.push("공급가가 정상가보다 큼");
    if (cell(get("라이브특가")) !== "" && !(live >= 0)) problems.push("라이브특가 확인");
    if (cell(get("쿠팡최저가")) !== "" && !(cp >= 0)) problems.push("쿠팡최저가 확인");
    if (cell(get("네이버최저가")) !== "" && !(nv >= 0)) problems.push("네이버최저가 확인");
    const externalId = cell(get("상품코드")) || null;
    if (externalId) {
      if (seen.has(externalId)) problems.push("상품코드 중복");
      seen.add(externalId);
    }
    const options = cell(get("옵션"))
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const i = s.lastIndexOf(":");
        const label = (i > 0 ? s.slice(0, i) : s).trim();
        const extra = i > 0 ? Number(s.slice(i + 1).replace(/[,원\s]/g, "")) : 0;
        return { label, extraPrice: Number.isFinite(extra) && extra > 0 ? Math.floor(extra) : 0 };
      })
      .filter((o) => o.label);
    if (problems.length) {
      errors.push(`${row}행: ${problems.join(", ")}`);
      return;
    }
    items.push({
      row,
      externalId,
      name: name.slice(0, 200),
      brandName: cell(get("브랜드")) || null,
      sourceCategory: cell(get("본사분류")) || null,
      categoryName: cell(get("카테고리")) || null,
      listPrice: Math.floor(listPrice),
      supplyPrice: Math.floor(supplyPrice),
      shippingFee: ship > 0 ? Math.floor(ship) : 0,
      stock: Number.isFinite(stock) && stock >= 0 ? Math.floor(stock) : null,
      thumbnail: cell(get("대표이미지URL")) || null,
      images: cell(get("추가이미지URL")).split(",").map((s) => s.trim()).filter(Boolean).slice(0, 20),
      options,
      description: cell(get("상세설명")) || null,
      livePrice: Number.isFinite(live) && live > 0 ? Math.floor(live) : null,
      coupangPrice: Number.isFinite(cp) && cp > 0 ? Math.floor(cp) : null,
      naverPrice: Number.isFinite(nv) && nv > 0 ? Math.floor(nv) : null,
    });
  });
  return { items, errors };
}
