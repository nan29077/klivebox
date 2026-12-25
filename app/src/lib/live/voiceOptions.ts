import { parsePositivePrice, parseStock, ProductInputError } from "../productInput";

// 받아쓰기 원문, 화면에서 만든 초안, 서버 승인 및 저장에 같은 차단 기준을 적용한다.
const compact = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s,.!?·、，。~…'"“”]/g, "");
export const hasMoney = (s: string) =>
  /(?:\d|[영일이삼사오육칠팔구십백천만억])\s*원(?!피스)|\d\s*[천만억](?![가-힣])|^[일이삼사오육칠팔구십백천만억]+[천만억]$/.test(
    s,
  );

// 연속 등록 완료음과 다음 상품명이 한 구간으로 전사된 경우 상품명만 보존한다.
export function withoutRegistrationCue(text: string, previous = "") {
  const rest = text.replace(/^\s*(?:(?:모의\s*|상품\s*)?등록(?:이)?\s*완료(?:되었습니다|됐습니다)?[\s,!.。·]*)+/u, "").trim();
  // 등록 안내에 포함된 직전 상품명만 걷어 낸다. 같은 이름을 새로 말하는 경우는 유지한다.
  const ending = rest.match(/^(.{1,190}?)입니다[\s,!.。·]*/u);
  if (previous && ending && compact(ending[1]) === compact(previous)) return rest.slice(ending[0].length);
  return rest;
}

export function isNoise(text: string) {
  const s = compact(text);
  if (/등록이?완료|^완료$/.test(s)) return true;
  const keywords = s.match(/상품등록|재고|배송비|무료배송|확인|품절|가격/g) ?? [];
  if (new Set(keywords).size >= 3 && !/\d|[천만]원/.test(s)) return true;
  return (
    /시청해주셔서|시청자|여러분|구독과좋아요|좋아요와구독|알림설정|채팅창|어서오세요|감사합니다|안녕하세요|반갑습니다|들어오세요|보이시죠|댓글로|잠깐만요|답변을기다|말해주세요|말씀해주세요|입력해주세요|등록할까요|몇개인가요|얼마인가요|개조합이에요|개조합판매가|단일상품판매가|기준금액미만의|등록했어요|등록해주세요라고|등록해줘라고/.test(
      s,
    ) ||
    /^(?:네|응|예|확인|그래요?|맞아요?|맞습니다|좋아요?|오케이|ok|음+|어+|아+|잠깐|박수|음악|무음|잡음|감사해요|안녕|자막제공)$/.test(
      s,
    )
  );
}

export function checkVoiceLabel(value: string, wakeWord = "", option = false) {
  const s = compact(value);
  const wake = compact(wakeWord).replace(/^hey/, "헤이");
  const call = s.replace(/^hey/, "헤이");
  const called = !!wake && [wake, "헤이" + wake].some((w) => call === w || call === w + "야" || call === w + "아");
  if (
    !/[a-z0-9가-힣]/i.test(s) ||
    called ||
    isNoise(value) ||
    hasMoney(value) ||
    /상품등록|배송비|무료배송|등록해줘|등록해주세요|이대로등록|이전단계|처음부터다시|옵션삭제|옵션지워|재고수량/.test(
      s,
    ) ||
    /^(?:상품|상품명|옵션|재고|가격|판매가|등록|품절|취소|다시|수량|없음|없어요?|패스|단일상품|아니야?|원|기본배송|맞으면|질문|대답하기|박스야)$/.test(
      s,
    ) ||
    (option && /^(?:가격|재고|품절|등록|확인|배송|취소|각각|전체|금액|판매가)|^\d+(?:만|천|원|개)$/.test(s))
  ) {
    throw new ProductInputError(option ? "옵션 값만 다시 알려 주세요." : "상품명만 다시 알려 주세요.");
  }
  return value;
}

export type OptionGroup = { groupName: string; options: string[] };
export type VoiceVariant = { name: string; price: number; stock: number; extra?: number; fixedPrice?: boolean };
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
      seen.has(compact(g.groupName)) ||
      !Array.isArray(g.options) ||
      !g.options.length ||
      g.options.length * names.length > 100 ||
      !g.options.every((s) => valid(s, 100)) ||
      new Set(g.options.map(compact)).size !== g.options.length
    ) {
      throw new ProductInputError("옵션 이름과 값을 중복 없이 입력해 주세요. 최대 100개 조합까지 가능해요.");
    }
    if (g.groupName !== "옵션") checkVoiceLabel(g.groupName, "", true);
    for (const value of g.options) checkVoiceLabel(value, "", true);
    seen.add(compact(g.groupName));
    names = names.flatMap((a) => g.options.map((b) => (a ? a + "/" + b : b)));
  }
  if (names.some((s) => s.length > 190)) throw new ProductInputError("조합 이름은 190자까지 가능해요.");
  return names;
}

export function validateVoiceOptions(
  input: Partial<VoiceOptions>,
  stock: number,
  wakeWord = "",
  basePrice?: number,
): VoiceOptions {
  const { optionGroups = [], variants = [] } = input;
  const names = optionNames(optionGroups);
  if (wakeWord) for (const g of optionGroups) for (const v of g.options) checkVoiceLabel(v, wakeWord, true);
  if (!Array.isArray(variants) || names.length !== variants.length)
    throw new ProductInputError("옵션 조합을 확인해 주세요.");
  const rows = names.map((name, i) => {
    const v = variants[i];
    if (
      v?.name !== name ||
      !Number.isSafeInteger(v.price) ||
      !Number.isSafeInteger(v.stock) ||
      (v.extra != null && (!Number.isSafeInteger(v.extra) || basePrice == null || basePrice + v.extra !== v.price))
    ) {
      throw new ProductInputError("옵션별 가격과 재고를 확인해 주세요.");
    }
    return { name, price: parsePositivePrice(v.price, name), stock: parseStock(v.stock, name) };
  });
  if (rows.length && rows.reduce((n, v) => n + v.stock, 0) !== stock)
    throw new ProductInputError("옵션 재고 합계가 맞지 않아요.");
  return { optionGroups: optionGroups.map(({ groupName, options }) => ({ groupName, options })), variants: rows };
}

export const color =
  /^(?:빨간|빨강|파란|파랑|노란|노랑|검정|검은|하얀|흰|초록|녹색|보라|주황|분홍|회색|하늘|남색|블랙|화이트|핑크|그린|레드|블루|옐로우|브라운|그레이|베이지|크림|네이비|아이보리|카키|차콜)(?:색)?$/;

// 음성은 알려진 그룹명과 띄어쓰기, 직접 입력은 임의의 그룹명과 쉼표도 지원한다.
export function readGroups(text: string): OptionGroup[] {
  const raw = text
    .trim()
    .replace(/[.!。]+$/, "")
    .replace(/^옵션(?!:)(?:은|는|을)?\s*/, "");
  if (
    /^(?:없음|없이|없어(?:요)?|없는데요|없네요|없고요?|안\s*해요|패스|단일\s*상품|없습니다|없다|생략)(?:이요|요)?$/.test(
      raw,
    )
  )
    return [];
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
      const separated = raw.includes(":")
        ? values
        : values
            .replace(/(?:하고|이랑)(?=\s|블랙|화이트|빨강|파랑|노랑)/g, ",")
            .replace(/([가-힣]+)(와|과)(?=\s)/g, (all, before) => (color.test(before) ? before + "," : all))
            .replace(/(?:^|\s)(?:그리고|또는|및)\s+/g, ",");
      const options = separated
        .split(raw.includes(":") && separated.includes(",") ? /[,，·]+/ : /[\s,，·、]+/)
        .map((o) => o.trim())
        .filter(Boolean);
      return { groupName, options };
    });
  if (!groups.length) throw new ProductInputError("옵션 값을 입력하거나 ‘없음’을 선택해 주세요.");
  if (groups.length === 1 && groups[0].groupName === "옵션" && groups[0].options.every((v) => color.test(v)))
    groups[0].groupName = "색상";
  optionNames(groups);
  return groups;
}
