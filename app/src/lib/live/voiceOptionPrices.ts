import { ProductInputError } from "../productInput";
import { MONEY_CHARS, mentionsShipping, parseKoreanNumber } from "./voiceCommand";
import type { OptionGroup } from "./voiceOptions";

// “5kg 이만 원 10kg 삼만 오천 원”처럼 옵션마다 다른 가격을 한 번에 말한 경우를 읽는다.
// 일부만 알아들었으면 첫 가격을 모든 옵션에 넣지 않고 다시 묻는다.

const PRICE = `[${MONEY_CHARS}][${MONEY_CHARS},.\\s]*?`;
const AMOUNT = new RegExp(`(^|[\\s,(])(${PRICE})\\s*원(?!피스|(?:의|대)(?:\\s|$))`, "g");
const TAIL = String.raw`(?:씩)?(?:이고요?|이에요|예요|이요|이며|입니다|이랑|하고|고요?|로|요)?(?:\s*(?:해\s*줘요?|해\s*주세요))?`;
const PRICED = new RegExp(`^(${PRICE})\\s*원${TAIL}(?:[\\s,.]+(?:그리고\\s*)?|$)(.*)$`);
const BARE = new RegExp(`^(${PRICE})${TAIL}[\\s,.]*(?:그리고)?\\s*$`);

const RETRY = "옵션별 가격을 다 알아듣지 못했어요. “5kg은 2만 원, 10kg은 3만 원”처럼 옵션과 가격을 함께 다시 말해 주세요.";

/** 단위와 한글 숫자를 맞춘다. “십 킬로”와 “10kg”을 같은 옵션으로 본다. */
function canonical(s: string) {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/킬로그램|킬로|키로|㎏/g, "kg")
    .replace(/밀리리터|미리/g, "ml")
    .replace(/그램|그람/g, "g")
    .replace(/리터/g, "l")
    .replace(new RegExp(`(^|[\\s,원])([${MONEY_CHARS}]+)\\s*(?=(?:kg|g|ml|l)(?![a-z]))`, "g"), (all, before, n) => {
      const value = /^[\d,.]+$/.test(n) ? n : parseKoreanNumber(n);
      return value == null ? all : before + value;
    });
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function optionPattern(value: string) {
  const s = canonical(value).replace(/\s/g, "");
  const body = Array.from(s, escape).join("\\s*");
  // “XS” 속의 “S”나 “2만 원”의 “2”를 옵션으로 읽지 않는다.
  return (/^[a-z0-9]/.test(s) ? "(?<![a-z0-9])" : "") + body + (/\d$/.test(s) ? "(?![a-z0-9]|[천만백십억원,]|kg)" : /[a-z]$/.test(s) ? "(?![a-z0-9])" : "");
}

/** 서로 다른 판매가를 두 개 이상 말했는가. 배송비와 무료배송 기준은 세지 않는다. */
export function saysManyPrices(text: string) {
  const said = text.replace(new RegExp(`(^|[\\s,])${PRICE}\\s*원?\\s*이상`, "g"), "$1배송");
  const shipping = said.search(/배송|택배/);
  const product = shipping < 0 ? said : said.slice(0, shipping);
  const prices = Array.from(product.matchAll(AMOUNT), (m) => parseKoreanNumber(m[2]));
  return new Set(prices).size > 1;
}

/** 옵션을 아직 모를 때 금액 앞의 말을 차례로 옵션 값으로 본다. */
export function labelsBeforePrices(text: string): string[] {
  const labels: string[] = [];
  let at = 0;
  for (const m of text.matchAll(AMOUNT)) {
    const label = text
      .slice(at, m.index! + m[1].length)
      .replace(new RegExp(`^${TAIL}(?=[\\s,])`), "")
      .replace(/^[\s,.]+|[\s,.]+$/g, "")
      .replace(/^(?:옵션|색상|색깔|컬러|사이즈|크기|용량|중량|종류|맛)(?:은|는|이|가)?\s+/, "")
      .replace(/\s*(?:판매가|가격)(?:은|는|이)?$/, "")
      .replace(/(?:은|는)$/, "")
      .trim();
    if (!label || mentionsShipping(label)) return [];
    labels.push(label);
    at = m.index! + m[0].length;
  }
  return labels;
}

/**
 * 옵션별 판매가를 읽는다. 조합 순서(names)와 같은 자리에 가격을 넣어 돌려준다.
 * 옵션 이름과 가격이 짝지어지지 않으면 null, 일부만 짝지어지면 다시 말해 달라고 한다.
 */
export function readOptionPrices(groups: OptionGroup[], names: string[], said: string, required: boolean): { prices: (number | null)[]; rest: string } | null {
  const many = saysManyPrices(said);
  const fail = () => {
    if (many && required) throw new ProductInputError(RETRY);
    return null;
  };
  const text = canonical(said);
  const values = groups
    .flatMap((g, group) => g.options.map((value) => ({ group, value, pattern: optionPattern(value) })))
    .sort((a, b) => b.value.length - a.value.length);
  if (!values.length) return null;
  const hits = Array.from(text.matchAll(new RegExp(values.map((v) => `(${v.pattern})`).join("|"), "g")), (m) => ({
    ...values[m.slice(1).findIndex((v) => v !== undefined)],
    start: m.index!,
    end: m.index! + m[0].length,
  }));
  if (!hits.length || /추가금|추가\s*(?:요금|$)|더\s*(?:비싸|받)/.test(text)) return fail();
  if (/[^\s,.]/.test(text.slice(0, hits[0].start).replace(/옵션|색상|사이즈|용량|중량|판매가|가격|은|는/g, ""))) return fail();

  const prices: (number | null)[] = names.map(() => null);
  let rest = "";
  let labels: typeof hits = [];
  for (let i = 0; i < hits.length; i++) {
    labels.push(hits[i]);
    const body = text
      .slice(hits[i].end, hits[i + 1]?.start)
      .replace(/^(?:\s*(?:사이즈|색상|색|짜리|맛))?(?:은|는|가|도|만(?=\s)|이(?=\s))?(?:\s*(?:판매가|가격|값)(?:은|는|이(?=\s))?)?[\s,:]*/, "");
    // “블랙 화이트는 2만 원”, “블랙 S는 2만 원”처럼 이어 말한 옵션은 함께 적용한다.
    if (i + 1 < hits.length && !body.replace(/^(?:이랑|랑|하고|와|과|그리고)[\s,]*/, "").trim()) continue;
    const priced = PRICED.exec(body);
    const bare = priced ? null : BARE.exec(body);
    const amount = priced ?? bare;
    const price = amount && parseKoreanNumber(amount[1]);
    if (!price || (bare && price < 100) || (priced?.[2] && i + 1 < hits.length)) return fail();
    names.forEach((name, row) => {
      const parts = name.split("/");
      const matches = groups.every((_, g) => {
        const own = labels.filter((l) => l.group === g);
        return !own.length || own.some((l) => l.value === parts[g]);
      });
      if (matches) prices[row] = price;
    });
    rest = priced?.[2]?.trim() ?? "";
    labels = [];
  }
  return { prices, rest };
}
