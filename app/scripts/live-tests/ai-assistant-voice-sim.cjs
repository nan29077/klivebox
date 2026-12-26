// AI 비서 말 해석·마이크 구간과 상품명 카드 검사. 실제 마이크, 외부 API, DB를 쓰지 않는다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function load(name, imports = {}, globals = {}) {
  const file = path.resolve(__dirname, "../../src/lib/live", name + ".ts");
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  const req = (id) => {
    if (id === "server-only") return {};
    assert.ok(Object.hasOwn(imports, id), id);
    return imports[id];
  };
  new Function("exports", "require", ...Object.keys(globals), js)(exports, req, ...Object.values(globals));
  return exports;
}

let count = 0;
function check(actual, expected, label) {
  assert.deepEqual(actual, expected, label);
  console.log("통과", ++count, label);
}

const shipping = load("../quickProductShipping");
const voice = load("voiceCommand", { "../quickProductShipping": shipping });

async function commands() {
  let calls = 0;
  const ai = load("voiceAi", { "./voiceCommand": voice }, { fetch: async () => { calls++; return { ok: false }; } });
  for (const input of [
    "3번 가격이 얼마예요?", "3번 품절하지 마", "3번 원피스 품절 아니에요", "방금 거 취소하지 말아 줘",
    "배송비가 3천 원인가요?", "배송비 3천 원 안 받을게요", "3번 무료배송으로 바꾸지 마", "3번 5만 원 이상 무료배송 맞나요",
  ]) {
    const { command } = await ai.understandVoice(input, { apiKey: "mock", model: "mock" });
    check(command.kind, "unknown", input);
  }
  check(calls, 0, "질문과 부정문은 AI로 다시 해석하지 않음");
  for (const input of ["배송비 3천 원?", "배송비는 무료 아니에요", "3번 배송비 삼천 원으로 할까요?"]) {
    const { command } = await ai.understandVoice(input, { apiKey: "mock", model: "mock" });
    check(command.kind, "unknown", `배송비를 확정하거나 판매가로 바꾸지 않음 — ${input}`);
  }
  check((await ai.understandVoice("3번 배송비 삼천 원으로", { apiKey: "mock", model: "mock" })).command,
    { kind: "set_shipping", no: 3, shippingFee: 3000, freeShippingThreshold: null }, "명확한 번호·배송비 변경 요청은 판매가와 구분");
  check(calls, 0, "모호한 배송비 요청으로 AI가 상품 변경을 추측하지 않음");
  check(voice.ruleParse("3번 이 원피스 보여 줘"), { kind: "feature", no: 3 }, "‘이 원피스’를 2원으로 오인하지 않음");
  check(voice.ruleParse("3번 이름 로즈 원피스로"), { kind: "rename", no: 3, name: "로즈 원피스" }, "이름 중간의 ‘로’ 보존");
  check(voice.ruleParse("3번 가격이 만 원으로 변경"), { kind: "set_price", no: 3, price: 10000 }, "가격이 뒤의 금액");
  check(voice.ruleParse("3번 가격 이만 원으로 바꿔 줘"), { kind: "set_price", no: 3, price: 20000 }, "가격 뒤의 이만 원");
  check(voice.ruleParse("가격이 2만 9천 원"), { kind: "fill", price: 29000 }, "되묻기에 가격만 대답");
  check(voice.fillAnswer("name", "꽃무늬 원피스"), { kind: "fill", name: "꽃무늬 원피스" }, "상품명만 대답");
  check(voice.fillAnswer("price", "2만 9천"), { kind: "fill", price: 29000 }, "원 단위 생략");
  check(voice.fillAnswer("stock", "열"), { kind: "fill", stock: 10 }, "개 단위 생략");
  check(voice.fillAnswer(undefined, "열"), { kind: "unknown" }, "완성된 상품의 값은 임의로 바꾸지 않음");

  for (const text of [
    "응 등록 해 줘.", "네, 등록해 주세요!", "등록해 줘", "이대로 등록", "이대로 등록해 주세요",
  ]) {
    check([voice.isVoiceConfirmation(text), voice.ruleParse(text).kind], [true, "confirm"], `명확한 별도 승인 — ${text}`);
  }
  for (const text of ["네","응","확인","등록","그래","예","좋아","맞아","오케이","맞습니다","네 확인"]) check(voice.isVoiceConfirmation(text), false, "단순 대답으로 등록 차단 "+text);
  for (const text of ["아니", "응 등록하지 마.", "등록 취소해 줘", "네, 등록하지 마세요.", "아니요, 다시", "틀렸어"]) {
    check([voice.isVoiceConfirmation(text), voice.ruleParse(text).kind], [false, "retry"], `거절 — ${text}`);
  }
  for (const text of ["등록할까요?", "등록할까요", "응?", "등록해 주세요？", "확인?", "네, 등록해도 될까요?"]) {
    check([voice.isVoiceConfirmation(text), voice.ruleParse(text).kind], [false, "unknown"], `질문 — ${text}`);
  }
  check(voice.ruleParse("아니, 가격은 3만 원"), { kind: "fill", price: 30000 }, "가격만 정정할 때 기존 상품명 유지");
  const offer = "꽃무늬 원피스 2만 9천 원 재고 열 개 등록해 줘";
  check([voice.isVoiceConfirmation(offer), voice.ruleParse(offer).kind], [false, "register"], "상품과 함께 말한 ‘등록해 줘’는 새 상품 초안");
  check(voice.findWake(offer + " 박스야 확인", "박스야").found, false, "상품 설명 뒤에 붙은 부르는 말과 확인으로는 승인하지 않음");
  check(voice.ruleParse(voice.findWake("박스야, 확인?", "박스야").rest).kind, "unknown", "부르는 말을 제거해도 물음표 유지");
  check(voice.DEFAULT_WAKE_WORD, "박스야", "기본 부르는 말");
  for (const [text, rest] of [
    ["박스야 상품 등록 원피스", "상품 등록 원피스"], ["박스 야, 3번 품절", "3번 품절"], ["박쓰야 3번 품절", "3번 품절"],
    ["박스야.", ""], ["네. 박스야, 원피스 만 원", "원피스 만 원"], ["박스야, 응, 등록해 줘", "응, 등록해 줘"],
  ]) check(voice.findWake(text, "박스야"), { found: true, rest }, `부르면 켜짐 — ${text}`);
  for (const text of [
    "박스 3번 품절", "박스 하나 더 드릴게요", "이 상품은 박스야 정말 예쁘죠", "오늘은 한 박스야", "박스야말로 최고예요",
    "박스도 예쁘죠", "넷플릭스야", "택배 박스야",
  ]) check(voice.findWake(text, "박스야").found, false, `켜지지 않음 — ${text}`);
  check(voice.findWake("하늘아 3번 품절", "하늘아"), { found: true, rest: "3번 품절" }, "셀러가 바꾼 부르는 말");
  check(voice.findWake("클로버 3번 품절", "클로버"), { found: true, rest: "3번 품절" }, "야·아로 끝나지 않는 말도 사용");
  const falseConfirm = load("voiceAi", { "./voiceCommand": voice }, {
    fetch: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{"intent":"confirm"}' } }] }) }),
  });
  const guessed = await falseConfirm.understandVoice("오늘 오신 분들 반가워요", { apiKey: "mock", model: "mock" });
  check(guessed.command.kind, "unknown", "AI가 임의로 확인을 제시해도 실제 발화가 다르면 승인하지 않음");
}

function shippingCommands() {
  const item = { name: "꽃무늬 원피스", price: 29000, stock: 10, freeShippingThreshold: null };
  const paid = { ...item, shippingFee: 3000 };
  const free = { ...item, shippingFee: 0 };
  const conditional = { ...paid, freeShippingThreshold: 50000 };
  const input = "꽃무늬 원피스, 2만 9천 원, 재고 10개";
  check(voice.ruleParse(input + ", 배송비 3천 원"), { kind: "register", ...paid }, "상품명·가격·재고·배송비 한 번에 등록 요청");
  check(voice.ruleParse(input + ", 무료배송"), { kind: "register", ...free }, "무료배송과 상품 가격을 구분");
  check(voice.ruleParse("꽃무늬 원피스, 배송비 삼천 원, 가격 29,000원, 재고 열 개"),
    { kind: "register", ...paid }, "배송비를 판매가보다 먼저 말해도 서로 바뀌지 않음");
  check(voice.ruleParse("상품 등록 꽃무늬 원피스 재고 열 개 배송비 3천 원"),
    { kind: "register", ...paid, price: null }, "판매가를 빼먹어도 배송비가 판매가로 들어가지 않음");
  check(voice.ruleParse(input + ", 배송비 3천 원, 5만 원 이상 무료배송"),
    { kind: "register", ...conditional }, "판매가·배송비·무료배송 기준의 세 금액을 구분");
  check(voice.ruleParse("상품 등록. 꽃무늬 원피스, 2만 9천 원, 재고 수량 열 개. 배송비 삼천 원이고 오만 원 이상은 무료배송"),
    { kind: "register", ...conditional }, "한글로 읽은 조건부 무료배송");
  check(voice.ruleParse("꽃무늬 원피스, 29,000원, 재고 1,000개, 배송비는 3,000원으로 하고 50,000원 이상 무료배송"),
    { kind: "register", ...conditional, stock: 1000 }, "쉼표가 들어간 판매가·재고·배송비·조건을 서로 구분");
  check(voice.ruleParse("상품 등록 꽃무늬 원피스 재고 열 개 배송비 3천 원, 5만 원 이상 무료배송"),
    { kind: "register", ...conditional, price: null }, "무료배송 기준을 판매가로 쓰지 않음");
  for (const [text, shippingFee, freeShippingThreshold] of [
    ["3번 배송비 삼천 원", 3000, null],
    ["3번 무료배송", 0, null],
    ["3번 배송비 3천 원, 5만 원 이상 무료배송", 3000, 50000],
    ["3번 배송비 3,500원 50,000원 이상 무료 배송으로 바꿔 줘", 3500, 50000],
    ["3번 배송비 999,999원, 99,999,999원 이상 무료배송", 999999, 99999999],
  ]) {
    check(voice.ruleParse(text), { kind: "set_shipping", no: 3, shippingFee, freeShippingThreshold }, text);
  }
  check(voice.ruleParse("3번 5만 원 이상 무료배송"), {kind:"set_threshold", no:3, freeShippingThreshold:50000}, "등록 후 무료배송 기준만 정정");
  for (const text of [
    "3번 배송비 100만 원", "3번 배송비 -100원", "3번 배송비 1.5원",
    "3번 배송비 0원, 5만 원 이상 무료배송", "3번 배송비 3천 원, 1억 원 이상 무료배송",
    input + ", 배송비 100만 원", input + ", 배송비 3천 원, 0원 이상 무료배송", input + ", -5만 원 이상 무료배송",
    input + ", -15,500원 이상 무료배송", input + ", 배송비 3,00원", input + ", 조건부 무료배송",
  ]) {
    check(voice.ruleParse(text), { kind: "unknown" }, `잘못된 배송 조건은 기본값으로 대신하지 않음 — ${text}`);
  }
  for (const [wake, words] of [["루비", ["루비", "루비야", "헤이 루비", "Hey 루비"]], ["친구", ["친구", "친구야"]], ["헤이친구", ["헤이친구", "헤이 친구", "Hey 친구"]]]) {
    for (const w of words) check(voice.findWake(w, wake), {found:true,rest:""}, "설정한 이름으로 부르기 " + w);
  }
  const missing = voice.ruleParse(input);
  check(missing, { kind: "register", ...item, shippingFee: null }, "배송비 미입력을 무료로 처리하지 않음");
  const defaults = { shippingFee: 3000, freeShippingThreshold: 50000 };
  const freeDefaults = { shippingFee: 0, freeShippingThreshold: null };
  check(voice.missingFields(missing), ["shippingFee"], "배송비를 말하지 않으면 기본값을 넣지 않고 묻기");
  const say = (text, d) => voice.resolveAnswer("shippingFee", text, voice.ruleParse(text), d);
  for (const text of ["기본 배송비", "기본", "기본 배송비로 해 줘", "그냥 기본으로", "배송비는 기본이요"]) {
    check(voice.mergeFill(missing, say(text, defaults)), conditional, `저장해 둔 기본 배송비로 대답 — ${text}`);
  }
  check(voice.mergeFill(missing, say("기본 배송비", freeDefaults)), free, "기본값이 무료배송인 경우");
  check([say("기본 배송비", null).kind, say("기본 배송비?", defaults).kind], ["unknown", "unknown"], "기본값을 모르거나 질문이면 채우지 않음");
  const thresholdOnly = voice.ruleParse(input + ", 5만 원 이상 무료배송");
  const askFee = thresholdOnly;
  check(voice.missingFields(askFee), ["shippingFee"], "무료배송 기준만 말하면 배송비 되묻기");
  check(voice.missingFields(voice.ruleParse("꽃무늬 원피스 2만 9천 원")), ["stock", "shippingFee"], "한 번에 일부만 말하면 빠진 것만 묻기");

  const answer = text => voice.resolveAnswer("shippingFee", text, voice.ruleParse(text));
  for (const text of ["3000원", "3,000원", "3천 원", "삼천 원이요", "배송비 삼천 원", "삼천 원 삼천 원", "배송비 3천 원", "삼천 원", "3,000", "삼천", "삼천이요", "3000이에요"]) {
    check(answer(text), { kind: "fill", shippingFee: 3000 }, `배송비 답변 — ${text}`);
  }
  for (const text of ["무료배송", "무료", "무료예요", "0원"]) {
    check(answer(text), { kind: "fill", shippingFee: 0 }, `무료배송 답변 — ${text}`);
  }
  check(voice.mergeFill(askFee, answer("삼천 원 사천 원")), askFee, "충돌하는 배송비는 기존 기준을 보존하고 다시 묻는다");
  check(voice.mergeFill(missing, answer("삼천 원")), paid, "배송비 질문에 금액만 답해도 상품 가격과 재고 보존");
  check(voice.mergeFill(askFee, answer("삼천 원")), conditional, "기준만 말한 뒤 배송비 답변 시 기준 보존");
  check(voice.mergeFill(free, voice.ruleParse("배송비 3천 원, 5만 원 이상 무료배송")), conditional, "등록 전 조건부 무료배송으로 정정");
  check(voice.mergeFill(conditional, voice.ruleParse("배송비 3천 원")), conditional, "등록 전 배송비만 다시 말하면 조건 보존");
  check(voice.mergeFill(conditional, voice.ruleParse("무료배송")), free, "등록 전 무료배송으로 정정하면 조건 해제");
  check(voice.mergeFill(paid, voice.ruleParse("5만 원 이상 무료배송")), conditional, "유료 배송에 조건만 추가");
  check(voice.missingFields(voice.mergeFill(free, voice.ruleParse("5만 원 이상 무료배송"))), ["shippingFee"], "무료 배송에 조건만 추가하면 배송비 되묻기");
  check(voice.mergeFill(paid, voice.ruleParse("무료배송")), free, "유료 배송비를 0원으로 정정");
  check(voice.missingFields(free), [], "명시적으로 답한 0원은 다시 묻지 않음");
  check(voice.mergeFill(free, voice.ruleParse("아니, 배송비는 삼천오백 원")),
    { ...item, shippingFee: 3500 }, "배송비만 정정할 때 가격과 상품명 유지");
  check(voice.mergeFill(paid, voice.ruleParse("아니, 가격은 3만 원")),
    { ...paid, price: 30000 }, "판매가만 정정할 때 배송비 유지");
  check(answer("가격 2만 원"), { kind: "fill", price: 20000 }, "배송비를 묻는 중에도 명시한 가격은 판매가로 정정");
  check(voice.resolveAnswer("price", "삼천 원", voice.ruleParse("삼천 원")),
    { kind: "fill", price: 3000 }, "판매가 질문의 금액은 배송비와 구분");
  for (const text of ["-1원", "1.5원", ".5원", "100만 원"]) {
    check(answer(text), { kind: "unknown" }, `허용하지 않는 배송비 답변 — ${text}`);
  }
  const guessed = voice.normalizeAiCommand({ intent: "register", ...free }, input);
  check(guessed.shippingFee, null, "말하지 않은 무료배송을 AI가 임의로 넣지 못함");
  check(voice.normalizeAiCommand({ intent: "register", ...conditional }, input).freeShippingThreshold, null, "AI가 임의로 무료배송 기준을 넣지 못함");
  check(voice.normalizeAiCommand({ intent: "set_shipping", no: 3, ...defaults }, "오늘 반가워요"), { kind: "unknown" }, "AI가 배송 변경을 추측하지 못함");
  check(voice.isVoiceConfirmation(input + " 배송비 3천 원 등록해 줘"), false, "배송비를 포함해 한 번에 한 등록 요청은 별도 승인이 아님");
}

function stepByStep() {
  const talk = (answers, d) => {
    let draft = voice.emptyDraft();
    const order = [];
    for (const text of answers) {
      const field = voice.missingFields(draft)[0];
      order.push(field);
      draft = voice.mergeFill(draft, voice.resolveAnswer(field, text, voice.ruleParse(text), d));
    }
    return { draft, order, left: voice.missingFields(draft) };
  };
  const full = { name: "꽃무늬 원피스", price: 29000, stock: 10, shippingFee: 3000, freeShippingThreshold: null };
  check(talk(["꽃무늬 원피스", "2만 9천 원", "10개", "3천 원"]), { draft: full, order: [...voice.VOICE_FIELDS], left: [] }, "상품명 → 가격 → 재고 → 배송비 차례로 묻고 채움");
  check(talk(["상품명은 꽃무늬 원피스예요.", "판매가는 이만 구천 원입니다", "재고 수량은 열 개요", "배송비는 삼천 원이에요"]).draft, full, "문장으로 답해도 각 칸에만 들어감");
  check(talk(["음, 꽃무늬 원피스요", "이만 구천", "열", "삼천"]).draft, full, "단위와 말투를 빼고 답해도 같은 결과");
  check(talk(["꽃무늬 원피스 2만 9천 원", "10개", "무료"]).draft, { ...full, shippingFee: 0 }, "한 번에 두 가지를 말하면 다음 질문으로 건너뜀");
  check(talk(["꽃무늬 원피스", "2만 9천 원", "10개", "3천 원, 5만 원 이상 무료배송"]).draft, { ...full, freeShippingThreshold: 50000 }, "배송비 대답에 무료배송 기준까지 말함");
  check(talk(["네", "꽃무늬 원피스", "글쎄요", "2만 9천 원", "많아요", "10개", "모르겠어요", "3천 원"]),
    { draft: full, order: ["name", "name", "price", "price", "stock", "stock", "shippingFee", "shippingFee"], left: [] }, "못 알아들은 대답은 같은 질문에 머묾");

  const at = (field, text) => voice.resolveAnswer(field, text, voice.ruleParse(text));
  for (const [text, name] of [
    ["귤", "귤"], ["마스크 50개입", "마스크 50개입"], ["물티슈 10개 세트", "물티슈 10개 세트"], ["목걸이요", "목걸이"], ["목걸이예요", "목걸이"],
    ["머그컵이요", "머그컵"], ["머그컵이에요", "머그컵"], ["양털 담요", "양털 담요"], ["3번 수세미", "3번 수세미"], ["상품 이름은 로즈 원피스", "로즈 원피스"], ["저기, 유자차입니다", "유자차"], ["이름 스티커", "이름 스티커"],
  ]) check(at("name", text), { kind: "fill", name }, `상품명 대답 — ${text}`);
  for (const text of ["음", "어…", "이름이 뭐예요?"]) check(at("name", text).kind, "unknown", `상품명으로 받지 않음 — ${text}`);
  for (const [text, stock] of [["천이백오십 개", 1250], ["1,000개", 1000], ["스무 장", 20], ["서른다섯", 35], ["재고는 열두 벌이요", 12], ["백 개 있어요", 100]]) {
    check(at("stock", text), { kind: "fill", stock }, `재고 대답 — ${text}`);
  }
  for (const text of ["0개", "없어요", "십만 개"]) check(voice.missingFields(voice.mergeFill({ ...full, stock: null }, at("stock", text))), ["stock"], `팔 수 없는 재고는 다시 묻기 — ${text}`);
  check(at("shippingFee", "공짜"), { kind: "fill", shippingFee: 0 }, "배송비 대답 — 공짜");
  check(voice.mergeFill(full, at(undefined, "이름은 로즈 원피스")), { ...full, name: "로즈 원피스" }, "확인 단계에서 이름만 고치기");
  check(voice.mergeFill(full, at(undefined, "판매가는 3만 원")), { ...full, price: 30000 }, "확인 단계에서 가격만 고치고 이름 유지");
  check(["다시", "아니 다시 해 줘", "취소", "아니", "3번 다시 찍어 줘"].map(voice.wantsRestart), [true, true, false, false, false], "‘다시’는 처음부터, ‘취소’와 ‘아니’는 처음부터 다시 하지 않음");
  for (const field of voice.VOICE_FIELDS) check([at(field, "취소").kind, at(field, "응, 등록해 줘").kind], ["retry", "confirm"], `${field}을 묻는 중에도 취소와 확인을 구분`);
  check(voice.isVoiceConfirmation("등록할까요? 맞으면, 응 등록해 줘, 라고 말해 주세요."), false, "비서가 읽은 확인 질문은 승인이 아님");
  check(["응 등록해 줘, 라고 말해 주세요", "말해 주세요"].map(voice.isVoiceConfirmation), [false, false], "질문 뒷부분만 다시 들려도 승인이 아님");
}

function shippingApprovals() {
  const { issueVoiceApproval, voiceApprovalId } = load("voiceApproval", {
    "./voiceOptions": load("voiceOptions", { "../productInput": load("../productInput"), "./voiceCommand": voice }),
    "node:crypto": require("node:crypto"),
    "@/lib/productInput": load("../productInput"),
    "@/lib/live/liveShipping": load("liveShipping", { "@/lib/productInput": load("../productInput"), "@/lib/quickProductShipping": shipping }),
  }, { process: { env: { AUTH_SECRET: "local-voice-test-only" } } });
  const item = { liveId: "shop", name: "머그컵", price: 15000, stock: 20, freeShippingThreshold: null };
  const issue = shippingFee => issueVoiceApproval("seller", JSON.stringify({ ...item, shippingFee }));
  for (const fee of [undefined, null, "", "0", false, -1, 1.5, shipping.SHIPPING_FEE_MAX + 1]) {
    check(issue(fee), null, `배송비 누락 또는 형식 오류 시 승인 거절 — ${JSON.stringify(fee)}`);
  }
  for (const fee of [0, 3000, shipping.SHIPPING_FEE_MAX]) {
    const token = issue(fee);
    const valid = shippingFee => !!voiceApprovalId("seller", { ...item, shippingFee }, token);
    check(valid(fee), true, `확인한 배송비 ${fee}원으로 등록 가능`);
    check([valid(undefined), valid(fee === 0 ? 3000 : 0), valid(fee + 1)], [false, false, false], `확인한 배송비 ${fee}원을 누락하거나 바꾸면 등록 거절`);
  }
  const conditional = { ...item, shippingFee: 3000, freeShippingThreshold: 50000 };
  const token = issueVoiceApproval("seller", JSON.stringify(conditional));
  check(!!voiceApprovalId("seller", conditional, token), true, "확인한 조건부 무료배송 기준으로 승인");
  for (const threshold of [null, 30000, 60000]) {
    check(voiceApprovalId("seller", { ...conditional, freeShippingThreshold: threshold }, token), null, "무료배송 기준 변경 시 이전 승인 무효");
  }
  for (const [fee, threshold] of [[0, 50000], [3000, -1], [3000, 0], [3000, 1.5], [3000, 100000000], [3000, "50000"]]) {
    check(issueVoiceApproval("seller", JSON.stringify({ ...item, shippingFee: fee, freeShippingThreshold: threshold })), null, `잘못된 무료배송 조건 거절 — ${fee}, ${threshold}`);
  }
  const { computeOrderShipping } = load("../shipping");
  check([49999, 50000, 50001].map(amount => computeOrderShipping([{ ...conditional, freeShipping: false }], amount)), [3000, 0, 0], "조건부 무료배송 기준 직전·일치·초과 주문 배송비");
}

function registrationConversation() {
  const {applyAnswer,applyDefaults,blank,missing,registrationError}=require("../../src/lib/live/voiceRegistration.ts");
  const answer=(p,s)=>applyAnswer(p,s,voice.ruleParse(s),null,"루비");
  const product=answer(blank(),"원피스");
  const {withoutRegistrationCue}=require("../../src/lib/live/voiceOptions.ts");
  check(withoutRegistrationCue("등록 완료. 꽃무늬 원피스"),"꽃무늬 원피스","완료음에 겹친 다음 상품명 보존");
  check(withoutRegistrationCue("등록완료"),"","완료음 단독 차단");
  check(withoutRegistrationCue("상품 등록이 완료되었습니다. 수분 크림입니다. 여름 모자", "수분 크림"),"여름 모자","상품명 포함 완료 안내와 다음 답변 분리");
  check(withoutRegistrationCue("수분크림입니다.", "수분 크림"),"","상품명 포함 완료 안내 꼬리 차단");
  check(withoutRegistrationCue("수분 크림", "수분 크림"),"수분 크림","같은 이름의 다음 상품 유지");
  check(withoutRegistrationCue("등록 완료, 등록 완료. 스카프"),"스카프","반복된 완료음 제거");
  const hint="헤이브로, 상품 등록, 재고, 배송비, 무료배송, 확인, 품절";
  for(const s of [hint,"루비야","상품명을 말해 주세요.","시청자 여러분","구독과 좋아요","네","응","확인","품절","등록해 줘","등록 완료","상품 등록이 완료되었습니다."]){
    for(const p of [blank(),product]) {
      let next;
      try {next=answer(p,s)} catch(e){assert.match(e.message,/다시 알려/)}
      check(!!(p.name?next?.variants.length:next?.name),false,missing(p)[0]+" 오인식 차단 "+s);
    }
  }
  for(const s of ["없음","없어요","없는데요","옵션 없이","단일 상품","패스"]){
    check(missing(answer(product,s))[0],"price",s+" 후 가격 질문");
  }
  for(const s of ["2만 3천 원","2만, 3천, 원","판매가 23000원"]) {
    const p=answer(product,s);
    check([p.variants.length,p.price,missing(p)[0]],[0,23000,"stock"],"옵션 대신 가격 "+s);
  }
  const options=answer(product,"블랙하고 화이트");
  const combined=answer(product,"색상 빨간 파랑 23000원 각각 10개");
  check([combined.name,combined.price,combined.stock,combined.variants.length],["원피스",23000,20,2],"한 녹음에 묶인 옵션과 가격을 분리하고 상품명 보존");
  check(options.variants.map(v=>v.name),["블랙","화이트"],"접속어 분리");
  check(answer(product,"색상 블랙 화이트 사이즈 S M 용량 100ml 200ml").variants.length,8,"색상·사이즈·용량 8종");
  assert.throws(()=>answer(product,"블랙 블랙"),/중복/);
  const ambiguous=answer(answer(options,"2만 3천 원"),"10개");
  check(ambiguous.unallocated,10,"옵션 수량 배분 확인");
  const p=answer(ambiguous,"각각");
  const more=answer(answer(answer(p,"블랙 추가금 3천 원"),"화이트 가격 2만 5천 원"),"가격 3만 원");
  const grouped=answer(more,"사이즈 S M");
  check(grouped.variants.map(v=>[v.name,v.stock,v.price]),[["블랙/S",5,33000],["블랙/M",5,33000],["화이트/S",5,25000],["화이트/M",5,25000]],"추가금·고정 가격과 기존 옵션 재고를 유지해 조합 확장");
  check(answer(grouped,"추가 옵션 없어").variants,grouped.variants,"추가 종료 시 보존");
  check(answer(grouped,"옵션 지워 줘").variants,[],"전체 삭제");
  const done=answer(blank(),"원피스 빨간 파랑 노랑 세 가지, 2만 3천 원, 각각 10개, 배송비 3천 원에 5만 원 이상 무료");
  const steps=["빨간·파랑·노랑","23,000원","각각 10개","배송비 3천 원에 5만 원 이상 무료"].reduce(answer,product);
  check([registrationError(done),done.stock,done.shippingFee,done.freeShippingThreshold,done.variants],["",30,3000,50000,steps.variants],"한 문장과 단계별 일치");
  const defaults={shippingFee:3500,freeShippingThreshold:60000};
  const partial=answer(p,"5만 원 이상 무료배송");
  check(applyDefaults(partial,10,defaults).shippingFee,null,"별도 기준 입력 중 기본 배송비 자동 적용 방지");
  const single=applyDefaults(answer(blank(),"꽃무늬 원피스 옵션 없이 2만 3천 원"),10,defaults);
  check([registrationError(single),single.stock,single.shippingFee,single.freeShippingThreshold],["",10,3500,60000],"저장된 기본값 사용");
}

// 옵션별 가격, 말끝이 섞인 옵션 이름, 사이즈 숫자(2026-12-25 점검에서 나온 말)
function spokenOptions() {
  const {applyAnswer,askText,blank}=require("../../src/lib/live/voiceRegistration.ts");
  const {readGroups}=require("../../src/lib/live/voiceOptions.ts");
  const answer=(p,s)=>applyAnswer(p,s,voice.ruleParse(s),null,"박스야");
  const product=answer(blank(),"티셔츠");
  const values=(s)=>readGroups(s).map(g=>[g.groupName,...g.options]);
  for(const [said,...groups] of [
    ["블랙이랑 화이트요",["색상","블랙","화이트"]],["블루랑 레드",["색상","블루","레드"]],["파랑이랑 노랑이요",["색상","파랑","노랑"]],
    ["화이트 블랙 두 가지요",["색상","화이트","블랙"]],["화이트 블랙 이렇게 두 가지 있어요",["색상","화이트","블랙"]],
    ["빨강, 파랑 있어요",["색상","빨강","파랑"]],["S M L 사이즈요",["사이즈","S","M","L"]],
    ["블랙 화이트 색상 S M 사이즈",["색상","블랙","화이트"],["사이즈","S","M"]],["55 66 77",["옵션","55","66","77"]],
    ["오십오 육십육 칠십칠",["옵션","55","66","77"]],["사과랑 배랑 감이요",["옵션","사과","배","감"]],["사과 배",["옵션","사과","배"]],
    ["한과랑 약과",["옵션","한과","약과"]],["담요 베개",["옵션","담요","베개"]],["목걸이랑 귀걸이요",["옵션","목걸이","귀걸이"]],
    ["0.5kg 1kg",["옵션","0.5kg","1kg"]],["5kg과 10kg이요",["옵션","5kg","10kg"]],
  ]) check(values(said),groups,"옵션 말 — "+said);
  const priced=(options,said)=>{const p=answer(options?answer(product,options):product,said);return [p.price,...p.variants.map(v=>v.name+" "+v.price)]};
  for(const [options,said,...rows] of [
    ["5kg 10kg","5kg 이만 원 10kg 삼만 오천 원",20000,"5kg 20000","10kg 35000"],
    ["5kg 10kg","오 킬로는 이만원이고요 십 킬로는 삼만오천원입니다",20000,"5kg 20000","10kg 35000"],
    ["빨강 파랑","빨강은 만원 파랑은 만이천원",10000,"빨강 10000","파랑 12000"],
    ["55 66","55 이만 원 66 이만 천 원",20000,"55 20000","66 21000"],
    ["색상 블랙 화이트 사이즈 S M","블랙 S는 만 원, 블랙 M은 만 천 원, 화이트는 만 이천 원",10000,"블랙/S 10000","블랙/M 11000","화이트/S 12000","화이트/M 12000"],
    [null,"5kg 이만 원 10kg 삼만 오천 원",20000,"5kg 20000","10kg 35000"],
    ["5kg 10kg","이만 원",20000,"5kg 20000","10kg 20000"],
  ]) check(priced(options,said),rows,"옵션별 가격 — "+said);
  for(const said of ["이만 원 삼만 원","오케이글 이만원 십키로 삼만오천원"])
    assert.throws(()=>answer(answer(product,"5kg 10kg"),said),/옵션별 가격/,"첫 가격만 넣지 않고 다시 물음 "+said);
  check(askText(answer(answer(product,"5kg 10kg"),"5kg은 이만 원")),"10kg 가격을 말해 주세요.","가격을 못 들은 옵션만 다시 물음");
  const done=answer(answer(product,"S M"),"S는 만 원 M은 만 이천 원 재고 각각 10개 배송비 3천 원에 5만 원 이상 무료배송");
  check([done.stock,done.shippingFee,done.freeShippingThreshold,...done.variants.map(v=>v.price)],[20,3000,50000,10000,12000],"옵션별 가격 뒤의 재고와 배송비");
  const later=answer(["이만 원","각각 열 개","삼천 원, 오만 원 이상 무료배송","10kg은 삼만 원"].reduce(answer,answer(product,"5kg 10kg")),"이름은 제주 참외");
  check([later.shippingFee,later.freeShippingThreshold,...later.variants.map(v=>v.price)],[3000,50000,20000,30000],"배송비 답은 옵션 가격으로 읽지 않고, 나중에 한 옵션만 고침");
  for(const name of ["수분 화이트 크림","천원의 행복 양말","백만원대 노트북"]) check([answer(blank(),name).name,answer(blank(),name).optionGroups],[name,null],"상품명 그대로 — "+name);
  check(answer(blank(),"여름 티셔츠 블랙 화이트").variants.length,2,"상품명 뒤 색상 두 개는 옵션");
  for(const s of ["좋아 등록해","그래 등록해줘","어 등록해 줘"]) check([voice.isVoiceConfirmation(s),voice.ruleParse(s).kind],[true,"confirm"],"등록 승인 — "+s);
  for(const s of ["좋아 등록하지 마","등록해도 돼?","그래 다시"]) check(voice.isVoiceConfirmation(s),false,"승인 아님 — "+s);
  assert.throws(()=>answer(["옵션 없어","만 원","열 개"].reduce(answer,product),"착불이요"),/착불/);
}

async function microphone() {
  const clips = [];
  let node, cleanup, stopped = 0, rate = 16_000, startedAt;
  const hooks = {
    useCallback: (fn) => fn,
    useEffect: (fn) => { cleanup = fn(); },
    useRef: (current) => ({ current }),
    useState: (initial) => [initial, () => {}],
  };
  class AudioContext {
    sampleRate = rate;
    createMediaStreamSource() { return { connect() {} }; }
    createScriptProcessor() { return node = { connect() {}, disconnect() {} }; }
    async close() {}
  }
  const mediaDevices = { getUserMedia: async () => ({ getTracks: () => [{ stop() { stopped++; } }] }) };
  const { useVoiceEars } = load("useVoiceEars", { react: hooks }, {
    window: { AudioContext, setInterval:()=>0,clearInterval(){},addEventListener(){},removeEventListener(){} }, navigator: { mediaDevices },
    document: { addEventListener() {}, removeEventListener() {} },
  });
  const start = async (mode, opts = {}) => {
    const ears = useVoiceEars({ enabled: true, mode, ...opts, onSegment: (wav, at) => { startedAt = at; clips.push(wav); } });
    await Promise.resolve();
    return ears;
  };
  const speak = (level, frames) => {
    for (let i = 0; i < frames; i++) {
      node.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(level) } });
    }
  };
  await start("wake");
  speak(0.5, 2);
  speak(0, 5);
  check(clips.length, 1, "부르는 말 모드에서 말소리 전송");
  check(new DataView(await clips[0].arrayBuffer()).getUint32(24, true), 16000, "16kHz WAV");
  speak(0.5, 2);
  cleanup();
  check(node.onaudioprocess, null, "모드 변경 시 이전 녹음 중단");
  const button = await start("button");
  speak(-0.5, 6);
  button.arm();
  speak(0.25, 1);
  speak(0.75, 1);
  speak(0, 6);
  check(clips.length, 2, "버튼 모드에서 한 번 전송");
  const samples = new Int16Array(await clips[1].arrayBuffer(), 44);
  check(samples[0], 8191, "16kHz에서 첫 음절 보존");
  check(samples.some((v) => v < 0), false, "버튼 누르기 전 소리를 전송하지 않음");
  speak(0.5, 6);
  speak(0, 6);
  check(clips.length, 2, "다시 누를 때까지 추가 전송하지 않음");
  cleanup();
  check(stopped, 2, "중단 시 마이크 모두 해제");

  rate = 48_000;
  const prompting = { current: true };
  await start("wake", { prompting, waitingForAnswer: true });
  speak(-0.5, 6);
  speak(0, 12);
  check(clips.length, 2, "등록할까요 안내 중에는 비서 목소리를 명령으로 전송하지 않음");
  const askedAt = Date.now();
  prompting.current = false;
  speak(0.25, 2);
  speak(0, 12);
  check(clips.length, 3, "질문 뒤 약 170ms의 짧은 발화도 인식용으로 전송");
  check(startedAt >= askedAt, true, "발화 시작 시각이 질문 이후인지 확인 가능");
  const before = clips.length;
  // 3개 음이 섞인 합성 음악과 연속 배경 잡음 위에서 긴 구간을 자른다.
  for (let i = 0; i < 180; i++) {
    const frame = Float32Array.from({length:4096},(_,j)=>{
      const t = (4096*i+j)/rate;
      return 0.12 * (Math.sin(1382*t) + Math.sin(1742*t) + Math.sin(2073*t)) + 0.06 * Math.sin(j*j);
    });
    node.onaudioprocess({inputBuffer:{getChannelData:()=>frame}});
  }
  check(clips.length>before && clips.slice(before).every(wav=>wav.size<4200*32+44),true,"연속 음악과 소음에도 답변 녹음 4.2초 이내");
  cleanup();
  for (rate of [44100,48000]) {
    for (const field of ["name","options","price","stock","shippingFee","confirm"]) {
      await start("wake",{waitingForAnswer:true,field,fast:true});
      const n=clips.length;
      speak(.35,4);
      speak(0,10);
      const delay=(clips.at(-1).size-44)/32-4*4096*1000/rate;
      check([clips.length-n,delay>=249 && delay<=350],[1,true],rate+"Hz "+field+" 짧은 답변 무음 "+Math.round(delay)+"ms");
      cleanup();
    }
  }
  for (const field of ["name","options","price","stock","shippingFee"]) {
    await start("wake",{waitingForAnswer:true,field,fast:true});
    const n=clips.length;
    speak(.35,10);
    speak(0,4);
    speak(.28,4);
    speak(0,12);
    check(clips.length-n,1,field+" 긴 답변과 단위 사이 341ms 쉼 보존");
    cleanup();
  }
}

function checkCards() {
  const { NAME_CARD_DESIGNS } = require("../../src/lib/live/nameCardDesigns.tsx");
  const { contrastRatio, NAME_CARD_MIN_CONTRAST, nameCardPath, nameCardDisplaySrc } = require("../../src/lib/live/nameCardShared.ts");
  const saved = nameCardPath("product123", "abc");
  const display = nameCardDisplaySrc(saved);
  check(display.startsWith(saved + "?design="), true, "기존 상품의 카드도 새 디자인 주소로 표시");
  check(nameCardDisplaySrc(display), display, "카드에 디자인 버전을 중복해서 붙이지 않음");
  check(nameCardDisplaySrc("/uploads/seller.png"), "/uploads/seller.png", "직접 올린 상품 사진의 주소 유지");
  assert.deepEqual(NAME_CARD_DESIGNS.map(d => d.id), Array.from({ length: 20 }, (_, i) => i + 1), "카드 번호 1~20");
  let lowest = Infinity;
  for (const { id, pairs } of NAME_CARD_DESIGNS) {
    assert.ok(pairs.length, `카드 ${id} 색상 쌍 누락`);
    for (const [text, background] of pairs) {
      for (const color of [text, background]) assert.match(color, /^#[0-9a-f]{6}$/i, `카드 ${id} 색상 표기`);
      const ratio = contrastRatio(text, background);
      assert.ok(ratio >= NAME_CARD_MIN_CONTRAST, `카드 ${id} ${text} / ${background} 명암비 ${ratio}`);
      lowest = Math.min(lowest, ratio);
    }
  }
  console.log(`카드 ${NAME_CARD_DESIGNS.length}종 통과 · 최소 명암비 ${lowest.toFixed(2)}:1`);
}

(async () => {
  await commands();
  await microphone();
  checkCards();
  shippingCommands();
  stepByStep();
  shippingApprovals();
  registrationConversation();
  spokenOptions();
  console.log(`음성 검사 모두 통과: ${count}건`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
