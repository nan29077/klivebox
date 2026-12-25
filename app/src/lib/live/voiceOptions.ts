import { parsePositivePrice, parseStock, ProductInputError } from "../productInput";

export type OptionGroup = { groupName: string; options: string[] };
export type VoiceVariant = { name: string; price: number; stock: number };
export type VoiceOptions = { optionGroups: OptionGroup[]; variants: VoiceVariant[] };

// 판매 화면과 같은 순서와 구분자로 조합한다. 곱을 만들기 전에 크기를 제한한다.
export function optionNames(groups: OptionGroup[]): string[] {
  if (!Array.isArray(groups) || groups.length > 5) throw new ProductInputError("옵션 그룹은 최대 5개예요.");
  if (!groups.length) return [];
  let names = [""];
  const seen = new Set<string>();
  const valid = (s: string, max: number) =>
    typeof s === "string" && !!s && s.trim() === s && s.length <= max && !s.includes("/");
  for (const g of groups) {
    if (
      !valid(g?.groupName, 50) ||
      seen.has(g.groupName) ||
      !Array.isArray(g.options) ||
      !g.options.length ||
      g.options.length * names.length > 100 ||
      !g.options.every((s) => valid(s, 100)) ||
      new Set(g.options).size !== g.options.length
    ) {
      throw new ProductInputError("옵션 이름과 값을 중복 없이 입력해 주세요. 최대 100개 조합까지 가능해요.");
    }
    seen.add(g.groupName);
    names = names.flatMap((a) => g.options.map((b) => (a ? a + "/" + b : b)));
  }
  if (names.some((s) => s.length > 190)) throw new ProductInputError("조합 이름은 190자까지 가능해요.");
  return names;
}

export function validateVoiceOptions(input: Partial<VoiceOptions>, stock: number): VoiceOptions {
  const { optionGroups = [], variants = [] } = input;
  const names = optionNames(optionGroups);
  if (!Array.isArray(variants) || names.length !== variants.length)
    throw new ProductInputError("옵션 조합을 확인해 주세요.");
  const rows = names.map((name, i) => {
    const v = variants[i];
    if (v?.name !== name || !Number.isSafeInteger(v.price) || !Number.isSafeInteger(v.stock)) {
      throw new ProductInputError("옵션별 가격과 재고를 확인해 주세요.");
    }
    return { name, price: parsePositivePrice(v.price, name), stock: parseStock(v.stock, name) };
  });
  if (rows.length && rows.reduce((n, v) => n + v.stock, 0) !== stock)
    throw new ProductInputError("옵션 재고 합계가 맞지 않아요.");
  return { optionGroups: optionGroups.map(({ groupName, options }) => ({ groupName, options })), variants: rows };
}

// 음성은 알려진 그룹명과 띄어쓰기, 직접 입력은 임의의 그룹명과 쉼표도 지원한다.
export function readGroups(text: string): OptionGroup[] {
  const raw = text
    .trim()
    .replace(/[.!。]+$/, "")
    .replace(/^옵션(?!:)(?:은|는|을)?\s*/, "");
  if (/^(?:없음|없어(?:요)?|패스|단일\s*상품|없습니다|없다|생략)(?:이요|요)?$/.test(raw)) return [];
  const groups = (
    raw.includes(":")
      ? raw
      : raw.replace(
          /(?:^|[\s,]+)(색상|컬러|색깔|사이즈|크기|종류|구성|중량|용량|맛|길이|디자인)(?:은|는|이|가)?(?=[\s:])/g,
          "\n$1:",
        )
  )
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line) => {
      const i = line.indexOf(":");
      const groupName = i < 0 ? "옵션" : line.slice(0, i).trim();
      const values = line
        .slice(i + 1)
        .trim()
        .replace(/(?:으로|로)?\s*(?:해\s*줘|해주세요|입니다|이에요|예요|이요)$/, "");
      const options = values
        .split(values.includes(",") ? /[,，]+/ : /[\s，]+/)
        .map((o) => o.trim())
        .filter(Boolean);
      return { groupName, options };
    });
  if (!groups.length) throw new ProductInputError("옵션 값을 입력하거나 ‘없음’을 선택해 주세요.");
  optionNames(groups);
  return groups;
}
