import { checkProductName, parsePositivePrice, parseStock, ProductInputError } from "../productInput";
import { parseLiveShipping, type LiveShipping } from "./liveShipping";
import {
  checkVoiceLabel,
  color,
  isNoise,
  hasMoney,
  optionNames,
  readGroups,
  readNumberOptions,
  validateVoiceOptions,
  type OptionGroup,
  type VoiceVariant,
} from "./voiceOptions";
import { labelsBeforePrices, readOptionPrices, saysManyPrices } from "./voiceOptionPrices";
import {
  emptyDraft,
  fillAnswer,
  parseKoreanNumber,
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
  editing?: Step;
  last?: Step;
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
  return p.editing
    ? [p.editing, ...steps.filter((f) => f !== p.editing && fields.has(f))]
    : steps.filter((f) => fields.has(f));
}

export function askText(p: Pending) {
  switch (missing(p)[0]) {
    case "name":
      return "상품명을 말해 주세요.";
    case "options":
      return "옵션을 말해 주세요.";
    case "price": {
      // 일부 옵션의 가격만 들었으면 남은 옵션을 콕 집어 묻는다.
      const left = p.variants.filter((v) => !v.price).map((v) => v.name);
      return left.length && left.length < p.variants.length && left.length <= 3
        ? left.join(", ") + " 가격을 말해 주세요."
        : "가격을 말해 주세요.";
    }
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
  const groups = p.optionGroups?.map((g) => g.groupName + " " + g.options.join(", ")).join(", ") ?? "";
  const sameStock = p.variants.every((v) => v.stock === p.variants[0].stock);
  const detail = p.variants.length
    ? (groups.length <= 60 ? groups + ", " : "") +
      p.variants.length +
      "개 조합, " +
      (sameStock && p.variants.length > 1 ? "각각 " + p.variants[0].stock + "개, " : "") +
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
  const previous = p.optionGroups ?? [];
  const indices = previous.map((g) => groups.findIndex((next) => g.groupName === next.groupName));
  const lookup = new Map(p.variants.map((v) => [v.name, v]));
  // 사이즈 등 새 축을 더할 때 기존 옵션의 실판매가와 추가금은 상속하고, 재고는 중복시키지 않는다.
  const source = names.map((name) => {
    if (!indices.length || indices.includes(-1)) return undefined;
    const values = name.split("/");
    return lookup.get(indices.map((i) => values[i]).join("/"));
  });
  const variants = names.map((name, i) => {
    const row = source[i];
    if (!row) return { name, price: p.price ?? 0, stock: 0 };
    if (row.name === name) return row;
    const siblings = source.filter((v) => v === row).length;
    const index = source.slice(0, i).filter((v) => v === row).length;
    return { ...row, name, stock: Math.floor(row.stock / siblings) + Number(index < row.stock % siblings) };
  });
  const same = variants.length === p.variants.length && variants.every((v) => p.variants.includes(v));
  const qty = p.unallocated ?? p.stock;
  const next = { ...p, optionGroups: groups, variants };
  if (same || !variants.length)
    return { ...next, stock: qty, unallocated: variants.length ? p.unallocated : undefined };
  if ((!p.variants.length || p.unallocated != null) && qty != null) return allocate(next, qty);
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
    variants: p.variants.map((v) =>
      v.extra != null
        ? { ...v, price: (price ?? 0) + v.extra }
        : v.fixedPrice || (v.price && v.price !== p.price)
          ? v
          : { ...v, price: price ?? 0 },
    ),
  };
}

export function changeVariant(
  p: Pending,
  i: number,
  patch: Partial<Pick<VoiceVariant, "price" | "stock" | "extra">>,
): Pending {
  const variants = p.variants.map((v, index) =>
    i === index
      ? { ...v, ...patch, ...(patch.price != null && { extra: patch.extra, fixedPrice: patch.extra == null }) }
      : v,
  );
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
    checkVoiceLabel(checkProductName(p.name));
    parsePositivePrice(p.price, "판매가");
    parseStock(p.stock);
    parseLiveShipping(p);
    validateVoiceOptions({ optionGroups: p.optionGroups ?? [], variants: p.variants }, p.stock!, "", p.price!);
    return "";
  } catch (error) {
    return (error as Error).message;
  }
}

// 기본값은 셀러가 직접 저장한 값만 사용한다. 옵션 재고는 배분 단위가 명확할 때만 채운다.
export function applyDefaults(p: Pending, stock: number | null, shipping: LiveShipping | null) {
  if (!p.name || !p.optionGroups || !p.price || p.editing || p.unallocated != null) return p;
  const next = stock && p.stock == null && p.variants.length < 2 ? allocate(p, stock) : p;
  if (!next.stock || next.shippingFee != null || !shipping || next.freeShippingThreshold != null) return next;
  return { ...next, ...shipping };
}

const optionHeader = /^(?:색상|색깔|컬러|사이즈|크기|중량|용량|종류|구성|맛|길이|디자인)(?:은|는|이|가)?[\s:]/;
const none =
  /^(?:옵션(?:은|이|도)?\s*)?(?:없음|없어(?:요)?|없는데요|없습니다|없네요|없이|그만|끝|패스|단일\s*상품)(?:이요|요)?$/;
function splitDescription(raw: string) {
  const head = raw.trim().replace(/[\s,]+$/, "");
  const explicit = /(?:^|[\s,]+)(옵션|색상|색깔|컬러|사이즈|중량|용량|구성|종류)(?:은|는|이|가)?(?=[\s:])/.exec(head);
  if (explicit && explicit.index > 0)
    return { name: head.slice(0, explicit.index), groups: readGroups(head.slice(explicit.index)) };
  const parts = head.replace(/\s*(?:[한두세네다섯여섯일곱여덟아홉열]+|\d+)\s*가지$/, "").split(/[,·、\s]+/);
  let i = parts.length;
  while (i > 1 && color.test(parts[i - 1].replace(/(?:하고|이랑|랑)$/, "")) || (i > 1 && color.test(parts[i - 1]))) i--;
  // “수분 화이트 크림”의 크림은 색이 아니라 상품이다. 색 이름 사이에 있을 때만 색으로 본다.
  if (parts.at(-1) === "크림") i = parts.length;
  while (parts[i] === "크림") i++;
  if (parts.length - i >= 2)
    return { name: parts.slice(0, i).join(" "), groups: readGroups("색상 " + parts.slice(i).join(" ")) };
  return { name: head, groups: null };
}

function optionAnswer(p: Pending, text: string, wakeWord: string) {
  if (
    /^(?:추가\s*)?옵션(?:을|은)?\s*(?:전부|모두|전체|다)?\s*(?:지워|삭제|없애|빼)(?:\s*해)?(?:\s*(?:줘|주세요))?$/.test(
      text,
    )
  )
    return withGroups(p, []);
  if (/^(?:옵션(?:은|이)?\s*없이|단일\s*상품)$/.test(text)) return withGroups(p, []);
  if (none.test(text) || /^(?:추가\s*옵션|더|추가할\s*옵션)(?:은|이)?\s*(?:없.*|그만|끝)$/.test(text))
    return withGroups(p, p.optionGroups ?? []);
  const groups = readGroups(text.replace(/^옵션\s*추가\s*/, ""));
  for (const g of groups) for (const value of g.options) checkVoiceLabel(value, wakeWord, true);
  const existing = p.optionGroups ?? [];
  const combined = new Map(existing.map((group) => [group.groupName, group]));
  for (const group of groups) {
    const old = combined.get(group.groupName);
    combined.set(
      group.groupName,
      old && /^옵션\s*추가/.test(text) ? { ...group, options: [...old.options, ...group.options] } : group,
    );
  }
  return withGroups(p, [...combined.values()]);
}

/** 옵션마다 다른 가격을 한 번에 답한 경우. 해당하지 않으면 null이고 기존 해석을 이어 간다. */
function optionPriceAnswer(p: Pending, text: string, defaults?: LiveShipping | null): Pending | null {
  const field = missing(p)[0];
  if (field === "name" || (field !== "price" && !hasMoney(text))) return null;
  const many = saysManyPrices(text);
  let base = p;
  if (field === "options" && many) {
    // “5kg 이만 원, 10kg 삼만 원”을 옵션 질문에 바로 답하면 금액 앞의 말이 옵션이다.
    const labels = labelsBeforePrices(text);
    const words = labels.flatMap((s) => s.split(/[\s,]+/));
    if (labels.length > 1) {
      base =
        words.length === labels.length || words.every((s) => color.test(s))
          ? withGroups(p, readGroups(labels.join(", ")))
          : withGroups(p, [{ groupName: "옵션", options: labels.map((s) => s.replace(/[,/]+/g, " ").replace(/\s+/g, " ")) }]);
    }
  }
  if (base.variants.length < 2 || (!many && field && field !== "price")) return null;
  // 배송비만 답한 말은 옵션 가격이 아니다. 가격 뒤에 이어 말한 배송비는 나머지 답변으로 처리한다.
  const found = readOptionPrices(base.optionGroups ?? [], base.variants.map((v) => v.name), text, field === "price" || field === "options");
  if (!found) return null;
  const variants = base.variants.map((v, i) =>
    found.prices[i] == null ? v : { ...v, price: found.prices[i]!, extra: undefined, fixedPrice: true },
  );
  const filled = variants.every((v) => v.price > 0);
  const next = { ...base, variants, price: filled ? Math.min(...variants.map((v) => v.price)) : base.price, editing: undefined };
  if (!found.rest) return next;
  const rest = found.rest.replace(/재고\s*(?=각각|전체|총)/, "");
  const more = interpret(next, rest, ruleParse(rest), defaults);
  if (!more) throw new ProductInputError("옵션별 가격만 먼저 다시 말해 주세요.");
  return more;
}

export function applyAnswer(
  p: Pending,
  said: string,
  command: VoiceCommand = ruleParse(said),
  defaults?: LiveShipping | null,
  wakeWord = "",
): Pending | null {
  const text = said.trim().replace(/[.。!]+$/, "");
  if (!text || /[?？]/.test(said) || isVoiceQuestionOrNegation(said) || isNoise(said)) return null;
  const field = missing(p)[0];
  if (/^(?:이전\s*(?:항목|단계|질문)(?:로)?|뒤로)(?:\s*가(?:줘)?)?$/.test(text)) {
    const i = field ? steps.indexOf(field) : steps.length;
    return { ...p, editing: steps[Math.max(0, i - 1)] };
  }
  if (/^(?:아니(?:야|요|오|에요)?|아뇨|틀렸어요?)$/.test(text))
    return { ...p, editing: field ?? p.last ?? "shippingFee" };
  if (/^(?:그대로|다음(?: 단계)?|넘어가)$/.test(text) && p.editing) return { ...p, editing: undefined };
  if (command.kind === "retry" || command.kind === "confirm") return null;
  const clean = text.replace(/^(?:아니(?:야|요)?|정정)[,\s]+/, "");
  const current = { ...p, editing: undefined };
  let next: Pending | null;
  if (field === "shippingFee" && /착불/.test(clean))
    throw new ProductInputError("착불은 아직 지원하지 않아요. 배송비를 금액으로 말하거나 ‘무료배송’이라고 답해 주세요.");
  if (field === "name" && saysManyPrices(clean))
    throw new ProductInputError("가격이 여러 개로 들렸어요. 상품명을 먼저 말하면 옵션과 가격은 이어서 물어볼게요.");
  const numbers = field === "options" ? readNumberOptions(clean) : null;
  const priceAnswer = numbers ? ({ kind: "unknown" } as const) : fillAnswer("price", clean.replace(/원(?:이요|이에요|입니다|요)?$/, ""));
  const optionPrices = optionPriceAnswer(p, clean, defaults);
  const explicitName = /^(?:상품\s*(?:명|이름)|이름은)/.test(clean);
  if (optionPrices) {
    next = optionPrices;
  } else if (numbers) {
    next = optionAnswer(current, clean, wakeWord);
  } else if (
    field === "options" &&
    !explicitName &&
    (command.kind === "register" || command.kind === "fill") &&
    command.price
  ) {
    // 마이크가 두 답을 한 문장으로 묶은 경우 가격 앞부분은 옵션이다.
    const options = command.name
      ? optionAnswer(current, command.name, wakeWord)
      : withGroups(current, p.optionGroups ?? []);
    next = interpret(
      { ...options, editing: "price" },
      clean,
      {
        kind: "fill",
        price: command.price,
        stock: command.stock ?? undefined,
        shippingFee: command.shippingFee ?? undefined,
        freeShippingThreshold: command.freeShippingThreshold ?? undefined,
      },
      defaults,
    );
  } else if (field === "options" && priceAnswer.kind === "fill" && priceAnswer.price) {
    next = changePrice(withGroups(current, p.optionGroups ?? []), priceAnswer.price);
  } else if (
    (none.test(clean) && field === "options") ||
    /^(?:추가\s*)?옵션|^추가할\s*옵션|^더\s*없/.test(clean) ||
    (optionHeader.test(clean) && field !== "name")
  ) {
    next = optionAnswer(current, clean, wakeWord);
  } else if (
    field === "options" &&
    !explicitName &&
    !hasMoney(clean) &&
    !/이상\s*무료|배송|택배|재고|수량|상품명|가격|판매가|품절|등록|확인|(?:\d+|[한두세네열]+)\s*개/.test(clean)
  ) {
    next = optionAnswer(current, clean, wakeWord);
  } else {
    next = interpret(p, clean, command, defaults);
  }
  if (!next) return null;
  if (next.name) checkVoiceLabel(next.name, wakeWord);
  if (next.optionGroups)
    for (const g of next.optionGroups) for (const v of g.options) checkVoiceLabel(v, wakeWord, true);
  // 옵션마다 가격이 다르면 가장 낮은 가격을 대표 판매가로 쓴다.
  if (p.price == null && next.price != null && next.variants.some((v) => v.fixedPrice) && next.variants.every((v) => v.price > 0))
    next = { ...next, price: Math.min(...next.variants.map((v) => v.price)) };
  return { ...next, editing: undefined, last: field ?? p.last };
}

// null이면 어떤 값도 바꾸지 않는다. 수정 대상이 명시되면 질문 순서와 무관하게 해당 값만 변경한다.
function interpret(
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
  const target = text.match(/^(.+?)\s*(?:가격|재고|품절|추가금)/)?.[1];
  const row = target ? p.variants.findIndex((v) => clean(target) === clean(v.name)) : -1;
  if (row >= 0) {
    if (/추가금/.test(text)) {
      const extra = parseKoreanNumber(text.split("추가금")[1].replace(/원$/, ""));
      return extra != null && p.price ? changeVariant(p, row, { price: p.price + extra, extra }) : null;
    }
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
  // 배송비 답변이 두 음성 구간으로 나뉘어도 다음 구간으로 판매가를 변경하지 않는다.
  if (!field && /원/.test(text) && !/가격|판매가|금액|값|재고|이름|상품명/.test(text)) {
    const fee = resolveAnswer("shippingFee", text, command, defaults);
    if (fee.kind !== "fill" || fee.price !== undefined) return null;
    if (!/배송|택배|이상/.test(text) && fee.shippingFee !== p.shippingFee) return null;
    return { ...p, ...mergeFill(p, fee) };
  }
  if (defaults && wantsDefaultShipping(text)) {
    const freeShippingThreshold = defaults.shippingFee
      ? (p.freeShippingThreshold ?? defaults.freeShippingThreshold)
      : null;
    return { ...p, shippingFee: defaults.shippingFee, freeShippingThreshold };
  }
  const cmd = resolveAnswer(field === "options" ? undefined : field, said, command, defaults);
  if (cmd.kind !== "register" && cmd.kind !== "fill") return null;
  if (p.name && field !== "name" && cmd.name && !/^(?:상품\s*(?:명|이름)|이름은)/.test(text)) return null;
  const merged = mergeFill(p, cmd);
  let next = { ...p, ...merged };
  if (cmd.name && field === "name") {
    const parsed = splitDescription(cmd.name);
    next.name = parsed.name;
    if (parsed.groups) next = withGroups({ ...next, stock: p.stock }, parsed.groups);
  }
  if (
    p.editing &&
    p.editing !== "options" &&
    cmd.name == null &&
    cmd.price == null &&
    cmd.stock == null &&
    cmd.shippingFee == null &&
    cmd.freeShippingThreshold === undefined
  )
    return null;
  if (merged.price !== p.price) next = changePrice({ ...next, price: p.price }, merged.price);
  if (cmd.stock != null) next = allocate(next, cmd.stock, scope);
  return next;
}

// 서버에 저장된 실제 판매가와 각 조합을 비교한다. 추가금은 판매가에 이미 반영된다.
export function matchesRegistration(
  draft: Pending,
  saved: {
    name: string;
    price: number;
    stock: number;
    shippingFee: number;
    freeShippingThreshold: number | null;
    variants?: VoiceVariant[];
    optionGroups?: OptionGroup[];
  },
) {
  return (
    saved.name === draft.name?.trim() &&
    saved.price === draft.price &&
    saved.stock === draft.stock &&
    saved.shippingFee === draft.shippingFee &&
    saved.freeShippingThreshold === draft.freeShippingThreshold &&
    saved.optionGroups?.length === draft.optionGroups?.length &&
    saved.optionGroups?.every(
      (g, i) =>
        g.groupName === draft.optionGroups?.[i].groupName &&
        JSON.stringify(g.options) === JSON.stringify(draft.optionGroups[i].options),
    ) &&
    saved.variants?.length === draft.variants.length &&
    saved.variants.every(
      (v, i) =>
        v.name === draft.variants[i].name && v.stock === draft.variants[i].stock && v.price === draft.variants[i].price,
    )
  );
}
