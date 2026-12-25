import { checkProductName, parsePositivePrice, parseStock } from "../productInput";
import { parseLiveShipping, type LiveShipping } from "./liveShipping";
import { optionNames, readGroups, validateVoiceOptions, type OptionGroup, type VoiceVariant } from "./voiceOptions";
import {
  emptyDraft,
  isVoiceQuestionOrNegation,
  mergeFill,
  missingFields,
  parseCount,
  resolveAnswer,
  ruleParse,
  wantsDefaultShipping,
  type VoiceDraft,
  type VoiceCommand,
} from "./voiceCommand";

export type Pending = VoiceDraft & {
  optionGroups: OptionGroup[] | null;
  variants: VoiceVariant[];
  unallocated?: number;
};
export const labels = { name: "상품명", options: "옵션", price: "가격", stock: "재고", shippingFee: "배송비" };
export type Step = keyof typeof labels;
export const steps = Object.keys(labels) as Step[];
export const blank = (): Pending => ({ ...emptyDraft(), optionGroups: null, variants: [] });
export const groupText = (groups: OptionGroup[]) =>
  groups.map((g) => g.groupName + ": " + g.options.join(", ")).join("\n");
export const won = (n: number | null) => (n == null ? "입력 전" : n.toLocaleString("ko-KR") + "원");

export function missing(p: Pending) {
  const fields = new Set<Step>(missingFields(p));
  if (!p.optionGroups) fields.add("options");
  if (p.unallocated !== undefined) fields.add("stock");
  return steps.filter((f) => fields.has(f));
}

export function askText(p: Pending) {
  switch (missing(p)[0]) {
    case "name":
      return "상품명을 말해 주세요.";
    case "options":
      return "옵션을 말해 주세요. 없으면 ‘없음’이라고 해 주세요.";
    case "price":
      return "가격을 말해 주세요.";
    case "stock":
      return p.variants.length > 1
        ? p.unallocated
          ? p.unallocated + "개는 전체인가요, 각각인가요?"
          : p.variants.length + "개 조합이에요. 전체 또는 각각 몇 개인가요?"
        : "재고 수량을 말해 주세요.";
    case "shippingFee":
      return p.freeShippingThreshold ? "기준 금액 미만의 배송비는 얼마인가요?" : "배송비를 말해 주세요.";
    default:
      return "등록할까요?";
  }
}
export function summary(p: Pending) {
  const prices = p.variants.map((v) => v.price);
  const detail = p.variants.length
    ? p.variants.length +
      "개 조합, " +
      (prices.some((n) => n !== p.price)
        ? "옵션 가격 " + won(Math.min(...prices)) + "에서 " + won(Math.max(...prices)) + ", "
        : "")
    : "단일 상품, ";
  return (
    p.name +
    ", " +
    detail +
    "판매가 " +
    won(p.price) +
    ", 총 " +
    p.stock +
    "개, " +
    (p.shippingFee === 0
      ? "무료배송"
      : "배송비 " +
        won(p.shippingFee) +
        (p.freeShippingThreshold ? ", " + won(p.freeShippingThreshold) + " 이상 무료배송" : "")) +
    "."
  );
}

export function withGroups(p: Pending, groups: OptionGroup[]): Pending {
  const names = optionNames(groups);
  const variants = names.map(
    (name) => p.variants.find((v) => v.name === name) ?? { name, price: p.price ?? 0, stock: 0 },
  );
  const same = variants.length === p.variants.length && variants.every((v) => p.variants.includes(v));
  const qty = p.unallocated ?? p.stock;
  const next = { ...p, optionGroups: groups, variants };
  if (same || !variants.length)
    return { ...next, stock: qty, unallocated: variants.length ? p.unallocated : undefined };
  if (!p.variants.length && qty != null) return allocate(next, qty);
  return { ...next, stock: variants.reduce((n, v) => n + v.stock, 0) || null, unallocated: undefined };
}

export function allocate(p: Pending, qty: number, scope?: "total" | "each"): Pending {
  const n = p.variants.length;
  if (n > 1 && !scope) return { ...p, unallocated: parseStock(qty) };
  const stock = parseStock(scope === "each" && n ? qty * n : qty);
  return {
    ...p,
    stock,
    unallocated: undefined,
    variants: p.variants.map((v, i) => ({
      ...v,
      stock: Math.floor(stock / n) + (i < stock % n ? 1 : 0),
    })),
  };
}

export function changePrice(p: Pending, price: number | null): Pending {
  return {
    ...p,
    price,
    variants: p.variants.map((v) => (v.price && v.price !== p.price ? v : { ...v, price: price ?? 0 })),
  };
}

export function changeVariant(p: Pending, i: number, patch: Partial<Pick<VoiceVariant, "price" | "stock">>): Pending {
  const variants = p.variants.map((v, index) => (i === index ? { ...v, ...patch } : v));
  return {
    ...p,
    variants,
    ...(patch.stock != null && { stock: variants.reduce((n, v) => n + v.stock, 0), unallocated: undefined }),
  };
}

export function registrationError(p: Pending) {
  if (missing(p).length) return askText(p);
  if (!Number.isSafeInteger(p.price)) return "판매가는 원 단위로 입력해 주세요.";
  try {
    checkProductName(p.name);
    parsePositivePrice(p.price, "판매가");
    parseStock(p.stock);
    parseLiveShipping(p);
    validateVoiceOptions({ optionGroups: p.optionGroups ?? [], variants: p.variants }, p.stock!);
    return "";
  } catch (error) {
    return (error as Error).message;
  }
}

// null이면 어떤 값도 바꾸지 않는다. 수정 대상이 명시되면 질문 순서와 무관하게 해당 값만 변경한다.
export function applyAnswer(
  p: Pending,
  said: string,
  command: VoiceCommand = ruleParse(said),
  defaults?: LiveShipping | null,
): Pending | null {
  const field = missing(p)[0];
  const text = said
    .trim()
    .replace(/[.。!]+$/, "")
    .replace(/^(?:아니(?:야|요)?|정정)[,\s]+/, "");
  if (!text || /[?？]/.test(said) || isVoiceQuestionOrNegation(said)) return null;
  const clean = (s: string) => s.replace(/[\s/,]/g, "").toLowerCase();
  const target = text.match(/^(.+?)\s*(?:가격|재고|품절)/)?.[1];
  const row = target ? p.variants.findIndex((v) => clean(target) === clean(v.name)) : -1;
  if (row >= 0) {
    if (/품절$/.test(text)) return changeVariant(p, row, { stock: 0 });
    const patch = ruleParse(text.slice(text.search(/가격|재고/)));
    if ((patch.kind === "fill" || patch.kind === "register") && (patch.price || patch.stock != null)) {
      return changeVariant(p, row, {
        ...(patch.price && { price: patch.price }),
        ...(patch.stock != null && { stock: patch.stock }),
      });
    }
    return null;
  }
  const scope = /각각|각\s*옵션|씩|개별/.test(text) ? "each" : /전체|합계|총/.test(text) ? "total" : undefined;
  if (p.variants.length && (scope || field === "stock" || /^재고/.test(text))) {
    const count = text.replace(/재고|수량|각각|각\s*옵션|개별|전체|합계|총|씩|개|장|벌|입니다|이에요|이요|요|\s/g, "");
    const qty = count ? parseCount(count) : p.unallocated;
    if (qty && qty <= 99999) return allocate(p, qty, scope);
  }
  if (
    /^옵션/.test(text) ||
    (field === "options" &&
      !/^(?:이름|상품명|가격|판매가|재고|수량|배송|무료배송)|이상\s*무료/.test(text) &&
      !/원(?:$|이상)|\d+\s*개$/.test(text))
  ) {
    if (/^(?:음+|어+|아+|잠깐|다시|네|예|응)$/.test(text)) return null;
    return withGroups(p, readGroups(text));
  }
  // 배송비 답변이 두 음성 구간으로 나뉘어도 다음 구간으로 판매가를 변경하지 않는다.
  if (!field && /원/.test(text) && !/가격|판매가|금액|값|재고|이름|상품명/.test(text)) {
    const fee = resolveAnswer("shippingFee", text, command, defaults);
    if (fee.kind !== "fill" || fee.price !== undefined) return null;
    if (!/배송|택배|이상/.test(text) && fee.shippingFee !== p.shippingFee) return null;
    return { ...p, ...mergeFill(p, fee) };
  }
  if (defaults && wantsDefaultShipping(text)) {
    const freeShippingThreshold = defaults.shippingFee ? p.freeShippingThreshold ?? defaults.freeShippingThreshold : null;
    return { ...p, shippingFee: defaults.shippingFee, freeShippingThreshold };
  }
  const cmd = resolveAnswer(field === "options" ? undefined : field, said, command, defaults);
  if (cmd.kind !== "register" && cmd.kind !== "fill") return null;
  const merged = mergeFill(p, cmd);
  let next = { ...p, ...merged };
  if (merged.price !== p.price) next = changePrice({ ...next, price: p.price }, merged.price);
  if (cmd.stock != null) next = allocate(next, cmd.stock, scope);
  return next;
}
