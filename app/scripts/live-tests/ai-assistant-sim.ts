// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외).
// AI 비서(말로 등록) 시뮬레이션 — 실제 서버 코드(route.ts·lib)를 그대로 불러 일회용 로컬 DB 에서 돌린다.
//  · 로그인 세션과 OpenAI 응답만 가짜다. 외부로 나가는 요청은 없다.
// 실행(app 폴더): KLIVEBOX_DATABASE_URL=…/klivebox_sim npx tsx --tsconfig tsconfig.json scripts/live-tests/ai-assistant-sim.ts
import { databaseUrl } from "../klivebox-sim-guard.cjs";
import { randomUUID } from "node:crypto";

if (!/_sim$/.test(databaseUrl.pathname)) throw new Error("시뮬레이션용 DB(klivebox_sim)에서만 실행합니다.");
require("../klivebox-og-windows.cjs");
process.env.AUTH_SECRET = "sim-secret-for-ai-assistant";
process.env.OPENAI_API_KEY = "sk-simulation-only-000000000000";
for (const k of Object.keys(process.env)) if (k.startsWith("AWS_")) delete process.env[k];

let SESSION: any = null;
const sessions=new (require("node:async_hooks").AsyncLocalStorage)();
let ROOM = "";
let SAID = "";
const aiCalls: any[] = [];
{
  const Module = require("node:module");
  const origLoad = Module._load;
  Module._load = function (request: string, ...rest: unknown[]) {
    if (request === "server-only") return {};
    if (request === "next/headers") return { headers: () => new Headers(ROOM ? { "x-klb-live-room": ROOM } : {}), cookies: () => ({ get: () => undefined }) };
    if (request === "./CheckoutClient") return ()=>null;
    if (request === "@/lib/auth") return { auth: async () => sessions.getStore() ?? SESSION, signIn: async () => {}, signOut: async () => {}, handlers: {} };
    return origLoad.call(this, request, ...rest);
  };
  const React = require("react");
  if (typeof React.cache !== "function") React.cache = (fn: unknown) => fn;
  (globalThis as any).React = React; // 카드 그림(JSX)
}
globalThis.fetch = (async (url: any, init: any) => {
  const u = String(url);
  if (u.endsWith("/audio/transcriptions")) {
    if (init.body.has("prompt")) throw Error("참고 문구가 받아쓰기 요청에 포함됨");
    return Response.json({ text: SAID });
  }
  if (u.endsWith("/chat/completions")) { aiCalls.push(JSON.parse(init.body)); return Response.json({ choices: [{ message: { content: '{"intent":"unknown"}' } }] }); }
  throw new Error("시뮬레이션에서 막은 외부 요청: " + u);
}) as any;

const { NextRequest } = require("next/server");
const { prisma } = require("@/lib/prisma");
const hearRoute = require("@/app/api/seller/live/assistant/hear/route");
const commandRoute = require("@/app/api/seller/live/assistant/command/route");
const quickRoute = require("@/app/api/seller/live/quick-product/route");
const registerRoute = require("@/app/api/products/register/route");
const productRoute = require("@/app/api/products/[id]/route");
const cardRoute = require("@/app/name-card/[id]/[file]/route");
const { orderProductProblem, liveOnlyOpenIds } = require("@/lib/productAccess");
const { endRunningLive } = require("@/lib/liveEnd");
const { autoEndManualLives, readManualState } = require("@/lib/live/manualLive");
const { mergeManualProducts } = require("@/lib/live/manualProducts");
const { partnerOrderShares, getPlatformFees, getSellerSettlementSummary } = require("@/lib/settlement");
const { recordOrderSplits, PARTNER_SPLIT_LOCK_KEY } = require("@/lib/partnerSplit");
const { isNameCardPath } = require("@/lib/live/nameCardShared");
const { NAME_CARD_DESIGNS } = require("@/lib/live/nameCardDesigns");
const { mergeFill, missingFields, resolveAnswer } = require("@/lib/live/voiceCommand");

let pass = 0;
let fail = 0;
function check(name: string, cond: unknown, detail?: unknown) {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}`, detail === undefined ? "" : JSON.stringify(detail)); }
}
const db = prisma as any;
const uid = () => randomUUID().replace(/-/g, "").slice(0, 12);
const HOUR = 3600_000;

const mkUser = (role: string, name: string) => prisma.user.create({ data: { email: `${uid()}@sim.local`, name, role, isActive: true } });
const session = (u: any, extra: any = {}) => ({ expires: "2099-01-01", user: { ...extra, id: u.id, role: u.role, name: u.name, email: u.email } });
async function mkSeller(name: string, extra: any = {}) {
  const user = await mkUser("SELLER", name);
  const profile = await prisma.sellerProfile.create({ data: { userId: user.id, slug: `s-${uid()}`, shopName: name, isApproved: true, ...extra } });
  return { user, profile };
}
const mkLive = (sellerId: string, status = "LIVE", extra: any = {}) =>
  prisma.liveStream.create({ data: { sellerId, title: "시뮬 방송", shareCode: uid(), status, platform: "YOUTUBE", ...(status === "LIVE" ? { startedAt: new Date() } : {}), ...extra } });

const out = async (res: Response) => ({ status: res.status, data: await res.json() });
const jreq = (path: string, method: string, body: any) => new NextRequest("http://localhost" + path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const command = async (body: any) => out(await commandRoute.POST(jreq("/api/seller/live/assistant/command", "POST", body)));
const items = async (liveId: string) => out(await commandRoute.GET(new NextRequest("http://localhost/api/seller/live/assistant/command?liveId=" + liveId)));
const quick = async (body: any) => out(await quickRoute.POST(jreq("/api/seller/live/quick-product", "POST", body)));
const manage = async (productId: string, action: string) => out(await quickRoute.PATCH(jreq("/api/seller/live/quick-product", "PATCH", { productId, action })));
async function hear(text: string, opts: { mode?: string; awake?: boolean; asking?: string; draft?: any } = {}) {
  SAID = text;
  const form = new FormData();
  form.append("audio", new Blob([new Uint8Array(20_000)], { type: "audio/wav" }), "voice.wav");
  form.append("mode", opts.mode ?? "wake");
  form.append("awake", opts.awake ? "1" : "0");
  if (opts.asking) form.append("asking", opts.asking);
  if (opts.draft) form.append("draft", JSON.stringify(opts.draft));
  return out(await hearRoute.POST(new NextRequest("http://localhost/api/seller/live/assistant/hear", { method: "POST", body: form })));
}
/** 화면과 같은 순서: 내용을 보여 준 뒤 "응, 등록해 줘"를 듣고 등록 */
async function sayRegister(liveId: string, name: string, price: number, stock: number, shippingFee: number) {
  const heard = await hear("응, 등록해 줘", { awake: true, draft: { liveId, name, price, stock, shippingFee } });
  return quick({ liveId, name, basePrice: price, stock, shippingFee, approval: heard.data.approval });
}
const problem = async (sellerId: string, id: string) => orderProductProblem(sellerId, await prisma.product.findUniqueOrThrow({ where: { id } }));

async function main() {
  const S = await mkSeller("하늘샵");
  const O = await mkSeller("다른샵");
  SESSION = session(S.user);

  console.log("── 1. 듣기와 등록 확인");
  const L = await mkLive(S.profile.id);
  const regular = await prisma.product.create({ data: {
    name: "미리 등록한 상품", slug: uid(), basePrice: 10000, totalStock: 5, sellerId: S.profile.id, isApproved: true,
    shippingFee: 5500, freeShipping: false, freeShippingThreshold: 25000, remoteAreaFee: 4000,
  } });
  await prisma.sellerShopProduct.create({ data: { sellerId: S.profile.id, productId: regular.id, isApproved: true } });
  // 숨긴 상품처럼 번호가 비어 있어도 시청 화면 번호(순서 + 1)와 같아야 한다
  await prisma.liveStreamProduct.create({ data: { liveStreamId: L.id, productId: regular.id, sortOrder: 2, isActive: true } });
  check("부르지 않은 말은 버림", (await hear("오늘 방송 시작합니다")).data.heard === false);
  check("'박스'만으로는 켜지지 않음", (await hear("박스 하나 더 드릴게요")).data.heard === false);
  check("문장 중간의 '박스야'로는 켜지지 않음", (await hear("이 상품은 박스야 정말 예쁘죠")).data.heard === false);
  let h = await hear("박스야, 상품 등록, 꽃무늬 원피스 2만 9천 원 재고 열 개 배송비 3천 원 등록해 줘");
  check("부르면 이름·가격·재고·배송비를 읽음", h.data.woke && h.data.command.name === "꽃무늬 원피스" && h.data.command.price === 29000 && h.data.command.stock === 10 && h.data.command.shippingFee === 3000, h.data);
  check("첫 말에 '등록해 줘'가 있어도 승인하지 않음", !h.data.approval && (await prisma.product.count({ where: { sellerId: S.profile.id, isVoiceRegistered: true } })) === 0);
  check("버튼 방식에서도 부르는 말은 상품명에 섞이지 않음", (await hear("박스야, 꽃무늬 원피스 2만 9천 원", { mode: "button" })).data.command.name === "꽃무늬 원피스");
  const incomplete = { liveId: L.id, name: "꽃무늬 원피스", price: 29000, stock: 10 };
  const draft = { ...incomplete, shippingFee: 3000 };
  const missing = await hear("박스야 꽃무늬 원피스 2만 9천 원 재고 열 개");
  const suggested = (await items(L.id)).data.shippingDefaults;
  check("배송비를 말하지 않으면 묻기", missingFields(missing.data.command).join() === "shippingFee");
  const asBasic = (d: any) => mergeFill(missing.data.command, resolveAnswer("shippingFee", "기본 배송비", { kind: "unknown" }, d));
  const initial = asBasic(suggested);
  check("설정 저장 전에는 최근 일반 상품의 배송 조건을 기본 배송비로 사용", initial.shippingFee === 5500 && initial.freeShippingThreshold === 25000);
  const defaults = await command({ action: "set_shipping_defaults", shippingFee: 3500, freeShippingThreshold: 60000 });
  const fromDefaults = asBasic((await items(L.id)).data.shippingDefaults);
  check("기본 배송비라고 답하면 셀러가 저장한 기본값 우선", defaults.status === 200 && fromDefaults.shippingFee === 3500 && fromDefaults.freeShippingThreshold === 60000);
  for (const mode of ["wake", "button"]) {
    const called = await hear("박스야", { mode });
    check(`부르기만 하면 물을 준비 (${mode})`, called.data.heard && called.data.woke && called.data.text === "");
    const steps = [["name", "마스크 50개입", { name: "마스크 50개입" }], ["price", "만 이천", { price: 12000 }], ["stock", "백오십", { stock: 150 }], ["shippingFee", "삼천", { shippingFee: 3000 }]] as const;
    for (const [asking, words, want] of steps) {
      const got = (await hear(words, { mode, awake: true, asking })).data;
      check(`${asking}을 물었을 때 "${words}" (${mode})`, got.by === "rule" && got.command.kind === "fill" && Object.entries(want).every(([k, v]) => got.command[k] === v) && !got.approval, got);
    }
  }
  const free = await hear("무료배송", { awake: true, draft: incomplete });
  check("무료배송이라고 답하면 배송비만 0원으로 채우고 따로 승인을 기다림",
    free.data.command.kind === "fill" && free.data.command.shippingFee === 0 && free.data.command.price == null && !free.data.approval);
  const corrected = await hear("아니, 배송비는 삼천오백 원", { awake: true, draft });
  check("배송비 정정은 가격 변경이나 승인이 아님",
    corrected.data.command.kind === "fill" && corrected.data.command.shippingFee === 3500 && corrected.data.command.price == null && !corrected.data.approval);
  const badFees = [undefined, null, " ", -1, 0.5, 1_000_000];
  for (const shippingFee of badFees) {
    const refused = await hear("응, 등록해 줘", { awake: true, draft: { ...incomplete, shippingFee } });
    check(`배송비가 올바르지 않으면 승인 없음 (${JSON.stringify(shippingFee)})`,
      refused.status === 200 && refused.data.command.kind === "confirm" && !refused.data.approval);
  }
  for (const no of ["네", "응", "확인", "등록", "아니", "등록할까요?", "응 등록하지 마", "잠깐만요 여러분"]) check(`"${no}"는 승인이 아님`, !(await hear(no, { awake: true, draft })).data.approval);
  check("부르지 않았고 대기 시간도 지났으면 '응'도 무시", (await hear("응, 등록해 줘", { draft })).data.heard === false);
  h = await hear("박스야, 응, 등록해 줘", { draft });
  check("'응, 등록해 줘'에만 승인", h.data.command.kind === "confirm" && !!h.data.approval, h.data);
  const body = { liveId: L.id, name: draft.name, basePrice: draft.price, stock: draft.stock, shippingFee: draft.shippingFee, approval: h.data.approval };
  check("승인 없이 등록 불가", (await quick({ ...body, approval: undefined })).status === 409);
  check("승인한 뒤 가격이 바뀌면 등록 불가", (await quick({ ...body, basePrice: 2900 })).status === 409);
  check("승인 후 조건부 무료 기준을 추가하면 등록 불가", (await quick({ ...body, freeShippingThreshold: 50000 })).status === 409);
  check("재고 없이 등록 불가", (await quick({ ...body, stock: undefined })).status === 400);
  for (const shippingFee of badFees) {
    check(`배송비가 올바르지 않으면 등록 불가 (${JSON.stringify(shippingFee)})`, (await quick({ ...body, shippingFee })).status === 400);
  }
  for (const shippingFee of [0, 3500]) {
    check(`승인 뒤 배송비를 ${shippingFee}원으로 바꾸면 등록 불가`, (await quick({ ...body, shippingFee })).status === 409);
  }
  const freeApproval = await hear("응, 등록해 줘", { awake: true, draft: { ...incomplete, shippingFee: free.data.command.shippingFee } });
  check("무료배송 승인 뒤 유료로 바꾸면 등록 불가", !!freeApproval.data.approval && (await quick({ ...body, approval: freeApproval.data.approval })).status === 409);
  check("거절한 등록 요청은 상품을 남기지 않음", await prisma.product.count({ where: { sellerId: S.profile.id, isVoiceRegistered: true } }) === 0);
  SESSION = session(O.user);
  check("다른 셀러는 그 승인을 쓸 수 없음", (await quick(body)).status === 409);
  SESSION = session(S.user);
  const twice = await Promise.all([quick(body), quick(body)]);
  check("같은 승인을 동시에 두 번 보내도 한 번만 등록", twice.map((r) => r.status).sort().join() === "200,409", twice);
  const P = twice.find((r) => r.status === 200)!.data.product;
  const row = await prisma.product.findUniqueOrThrow({ where: { id: P.id }, include: { images: true } });
  check("승인한 상품 가격과 유료 배송비를 따로 저장", Number(row.basePrice) === 29000 && Number(row.shippingFee) === 3000 && !row.freeShipping && P.shippingFee === 3000);
  check("기존 상품의 조건부 무료배송과 도서산간 추가비를 복사하지 않음", row.freeShippingThreshold === null && Number(row.remoteAreaFee) === 0);
  check("방송 전용·말로 등록 표시와 카드 번호 저장", row.isLiveOnly && row.isVoiceRegistered && row.nameCardDesign! >= 1 && row.nameCardDesign! <= NAME_CARD_DESIGNS.length);
  check("사진이 없으면 상품명·가격 카드", isNameCardPath(row.thumbnail) && row.images[0].url === row.thumbnail);
  let list = (await items(L.id)).data;
  check("방송 상품별로 승인된 배송비 표시", list.products.find((p: any) => p.productId === P.id)?.shippingFee === 3000);
  check("번호는 시청 화면과 같고 바로 소개 중", list.products.map((p: any) => p.no).join() === "3,4" && list.products[1].featured && !list.products[0].featured, list.products);
  check("기본 부르는 말", list.wakeWord === "박스야" && list.aiReady);
  check("방송 중에는 구매 가능", (await problem(S.profile.id, P.id)) === null);
  check("다른 셀러 이름으로는 구매 불가", (await problem(O.profile.id, P.id)) !== null);
  const many = await Promise.all(Array.from({ length: 6 }, (_, i) => sayRegister(L.id, `동시 상품 ${i}`, 1000 + i, 3, i * 500)));
  const freeRow = await prisma.product.findUniqueOrThrow({ where: { id: many[0].data.product.id } });
  check("0원으로 승인한 상품은 무료배송으로 저장", many[0].data.product.shippingFee === 0 && freeRow.freeShipping && Number(freeRow.shippingFee) === 0);
  check("동시 등록한 상품마다 서로 다른 배송비 유지", many.every((r, i) => r.data.product?.shippingFee === i * 500));
  const orders = (await prisma.liveStreamProduct.findMany({ where: { liveStreamId: L.id } })).map((r: any) => r.sortOrder);
  check("동시에 6개를 등록해도 번호가 겹치지 않고 소개 상품은 하나", many.every((r) => r.status === 200) && new Set(orders).size === 8
    && (await prisma.liveStreamProduct.count({ where: { liveStreamId: L.id, isActive: true } })) === 1, many.map((r) => r.status));

  console.log("── 2. 말로 고치기");
  const card = row.thumbnail;
  await prisma.liveStreamProduct.updateMany({ where: { liveStreamId: L.id, productId: P.id }, data: { livePrice: 25000 } });
  let r = await command({ liveId: L.id, action: "set_price", no: 4, productId: P.id, price: 20000 });
  let now = await prisma.product.findUniqueOrThrow({ where: { id: P.id }, include: { images: true, liveStreamProducts: true } });
  check("가격을 바꾸면 카드 그림과 특가도 맞춤", r.status === 200 && Number(now.basePrice) === 20000 && now.thumbnail !== card && now.images[0].url === now.thumbnail && now.liveStreamProducts[0].livePrice === null, r);
  check("가격을 고쳐도 승인한 배송비는 유지", Number(now.shippingFee) === 3000 && !now.freeShipping);
  await command({ liveId: L.id, action: "add_stock", no: 4, productId: P.id, amount: 5 });
  await command({ liveId: L.id, action: "rename", no: 4, productId: P.id, name: "플라워 원피스" });
  now = await prisma.product.findUniqueOrThrow({ where: { id: P.id } }) as any;
  check("재고 추가·이름 변경", now.totalStock === 15 && now.name === "플라워 원피스");
  await command({ liveId: L.id, action: "sold_out", no: 4, productId: P.id });
  check("품절", (await prisma.product.findUniqueOrThrow({ where: { id: P.id } })).totalStock === 0);
  check("미리 등록한 상품은 말로 바꿀 수 없음", (await command({ liveId: L.id, action: "set_price", no: 3, productId: regular.id, price: 1 })).status === 403);
  check("화면에서 본 상품과 번호가 다르면 거절", (await command({ liveId: L.id, action: "sold_out", no: 5, productId: P.id })).status === 409);
  const last = (await items(L.id)).data.products.find((p: any) => p.lastVoice);
  r = await command({ liveId: L.id, action: "cancel_last", productId: last.productId });
  check("방금 거 취소는 마지막 상품만 내림", r.status === 200 && r.data.products.length === 7 && !(await prisma.product.findUniqueOrThrow({ where: { id: last.productId } })).isActive);
  check("같은 취소를 다시 보내도 앞 상품은 그대로", (await command({ liveId: L.id, action: "cancel_last", productId: last.productId })).status === 409);
  SESSION = session(O.user);
  check("남의 방송은 고칠 수 없음", (await command({ liveId: L.id, action: "sold_out", no: 4, productId: P.id })).status === 404);
  SESSION = session(S.user);
  check("부르는 말 규칙 확인", (await command({ action: "set_wake", wakeWord: "!" })).status === 400);
  await command({ action: "set_wake", wakeWord: "하늘아" });
  check("바꾼 부르는 말만 켜짐", (await hear("하늘아 3번 품절")).data.woke === true && (await hear("박스야 3번 품절")).data.heard === false);
  await command({ action: "set_wake", wakeWord: "박스야" });
  await prisma.setting.upsert({ where: { key: "ai.openaiModel" }, create: { key: "ai.openaiModel", value: "gpt-5-mini" }, update: { value: "gpt-5-mini" } });
  await hear("박스야 어 그거 있잖아요");
  const ask = aiCalls.at(-1);
  check("고른 AI 모델에 맞는 요청 형식", ask?.model === "gpt-5-mini" && ask.max_completion_tokens && !("temperature" in ask) && !("max_tokens" in ask), ask);

  console.log("── 3. 상품명·가격 카드");
  const file = now.thumbnail!.split("/").pop()!;
  const get = (id: string, f: string) => cardRoute.GET(new Request(`http://localhost/name-card/${id}/${f}`), { params: Promise.resolve({ id, file: f }) });
  const png = await get(P.id, file);
  const bytes = new Uint8Array(await png.arrayBuffer());
  check("카드 PNG", png.status === 200 && bytes[0] === 0x89 && bytes.length > 3000);
  check("일반 상품은 카드를 그리지 않음", (await get(regular.id, "abc.png")).status === 302);
  const edit = (id: string, b: any) => productRoute.PUT(jreq("/api/products/" + id, "PUT", b), { params: { id } }).then(out);
  const thumb = now.thumbnail;
  r = await edit(P.id, { name: "플라워 원피스", basePrice: 31000, stock: 5, thumbnail: thumb, images: [thumb] });
  now = await prisma.product.findUniqueOrThrow({ where: { id: P.id }, include: { images: true } });
  check("수정 화면에서 가격을 바꿔도 카드가 새로 그려짐", r.status === 200 && now.thumbnail !== thumb && isNameCardPath(now.thumbnail) && now.images[0].url === now.thumbnail && now.isLiveOnly, r);
  await edit(P.id, { name: "플라워 원피스", basePrice: 32000, stock: 5, thumbnail: "/uploads/real.jpg", images: ["/uploads/real.jpg"] });
  check("직접 넣은 사진은 카드로 덮지 않음", (await prisma.product.findUniqueOrThrow({ where: { id: P.id } })).thumbnail === "/uploads/real.jpg");
  await edit(P.id, { name: "플라워 원피스", basePrice: 32000, stock: 5, thumbnail: null, images: [] });
  check("사진을 모두 지우면 카드로 돌아감", isNameCardPath((await prisma.product.findUniqueOrThrow({ where: { id: P.id } })).thumbnail));

  console.log("── 4. 종료 후 24시간 판매");
  const byHand = await out(await registerRoute.POST(jreq("/api/products/register", "POST", { name: "손 빠른 등록", basePrice: 5000, stock: 9, quickRequestId: randomUUID(), liveTarget: { liveId: L.id, feature: false } })));
  const H = byHand.data.product;
  check("손으로 한 빠른 등록도 방송 전용(말로 등록 표시는 없음)", byHand.status === 200 && H.isLiveOnly && !H.isVoiceRegistered, byHand);
  await endRunningLive(L.id, S.profile.id);
  check("종료 직후에는 구매 가능", !(await problem(S.profile.id, P.id)) && !(await problem(S.profile.id, H.id)));
  check("종료된 방송에는 등록 불가", (await sayRegister(L.id, "늦은 상품", 1000, 1, 0)).status === 409);
  const managed = (await out(await quickRoute.GET())).data.products;
  check("방송 상품 관리에 마감 시각 표시", managed.find((p: any) => p.id === P.id)?.state === "open" && managed.find((p: any) => p.id === H.id)?.voice === false);
  await prisma.liveStream.update({ where: { id: L.id }, data: { endedAt: new Date(Date.now() - 24 * HOUR - 1000) } });
  check("24시간이 지나면 구매 불가", !!(await problem(S.profile.id, P.id)) && !!(await problem(S.profile.id, H.id)));
  check("미리 등록한 상품은 계속 판매", (await problem(S.profile.id, regular.id)) === null);
  check("정식 상품으로 바꾸면 다시 판매", (await manage(P.id, "convert")).status === 200 && (await problem(S.profile.id, P.id)) === null);
  SESSION = session(O.user);
  check("다른 셀러는 전환·내리기 불가", (await manage(H.id, "convert")).status === 404 && (await manage(H.id, "stop")).status === 404);
  SESSION = session(S.user);

  console.log("── 5. YouTube만 방송");
  const fans = [];
  for (const [optIn, follow] of [[true, true], [true, true], [false, true], [true, false]]) {
    const u = await mkUser("BUYER", "구매자");
    await prisma.buyerProfile.create({ data: { userId: u.id, liveAlimtalkOptIn: optIn, ...(follow ? { follows: { create: { sellerId: S.profile.id } } } : {}) } });
    fans.push(u.id);
  }
  const bells = () => prisma.notification.findMany({ where: { userId: { in: fans }, type: "live_start" } });
  const livesBefore = await prisma.liveStream.count({ where: { sellerId: S.profile.id } });
  check("시작 전에는 등록할 수 없음", (await sayRegister("shop", "시작 전", 1000, 1, 0)).status === 409);
  const running = await mkLive(S.profile.id);
  check("진행 중인 방송이 있으면 시작하지 않음", (await command({ action: "start_shop" })).status === 409);
  await prisma.liveStream.delete({ where: { id: running.id } });
  const starts = await Promise.all([command({ action: "start_shop" }), command({ action: "start_shop" })]);
  const sent = await bells();
  check("동시에 눌러도 한 번만 시작", starts.every((s) => s.status === 200) && starts.filter((s) => s.data.already).length === 1, starts);
  check("알림을 켠 팔로워에게만 종 알림 1번, 링크는 셀러샵", sent.length === 2 && sent.every((n: any) => n.linkUrl === `/shop/${S.profile.slug}`), sent);
  check("방송 기록은 만들지 않음", (await prisma.liveStream.count({ where: { sellerId: S.profile.id } })) === livesBefore);
  const shopMany = await Promise.all(Array.from({ length: 5 }, (_, i) => sayRegister("shop", `샵 상품 ${i}`, 2000 + i, 4, i * 1000)));
  list = (await items("shop")).data;
  check("동시에 등록해도 셀러샵 목록에서 빠지지 않음", shopMany.every((x) => x.status === 200) && list.products.map((p: any) => p.no).join() === "1,2,3,4,5" && list.live.status === "LIVE", shopMany);
  const shopManaged = (await out(await quickRoute.GET())).data.products;
  check("YouTube만 방송과 상품 관리에 무료·유료 배송비가 각각 표시됨", shopMany.every((x, i) =>
    list.products.find((p: any) => p.productId === x.data.product.id)?.shippingFee === i * 1000 &&
    shopManaged.find((p: any) => p.id === x.data.product.id)?.shippingFee === i * 1000));
  const A = list.products[0];
  check("방송 중 구매 가능", (await problem(S.profile.id, A.productId)) === null);
  check("말로 고치기", (await command({ liveId: "shop", action: "set_stock", no: 1, productId: A.productId, stock: 7 })).status === 200);
  const lastShop = list.products.find((p: any) => p.lastVoice);
  r = await command({ liveId: "shop", action: "cancel_last", productId: lastShop.productId });
  check("방금 거 취소", r.status === 200 && r.data.products.length === 4 && !r.data.products.some((p: any) => p.productId === lastShop.productId), r);
  const ids = JSON.parse((await prisma.sellerProfile.findUniqueOrThrow({ where: { id: S.profile.id } })).manualLiveProductIds!);
  const merged = JSON.parse(await prisma.$transaction((tx: any) => mergeManualProducts(tx, ids, [regular.id])));
  check("샵 관리에서 일반 상품을 골라도 말로 등록한 상품은 남음", merged.length === 5 && merged.at(-1) === regular.id && merged[0] === ids[0]);
  await prisma.sellerProfile.update({ where: { id: S.profile.id }, data: { manualLiveProductIds: JSON.stringify(merged) } });
  r = await command({ action: "end_shop" });
  const after = await prisma.sellerProfile.findUniqueOrThrow({ where: { id: S.profile.id } });
  check("종료하면 표시가 꺼지고 일반 상품만 목록에 남음", r.status === 200 && !after.isManualLive && after.manualLiveProductIds === JSON.stringify([regular.id]), after.manualLiveProductIds);
  check("종료 뒤에도 24시간은 구매 가능", (await problem(S.profile.id, A.productId)) === null);
  const state = await readManualState(S.profile.id);
  check("24시간 뒤에는 구매 불가", state.past[A.productId] - Date.now() > 23.9 * HOUR
    && !(await require("@/lib/live/manualLive").manualOpenIds(S.profile.id, [A.productId], Date.now() + 24 * HOUR + 1000)).size);
  check("두 번 종료해도 안전", (await command({ action: "end_shop" })).status === 409);
  await command({ action: "start_shop" });
  const B = (await sayRegister("shop", "잊은 방송 상품", 3000, 2, 0)).data.product;
  check("11시간째에는 유지", (await autoEndManualLives(Date.now() + 11 * HOUR)).length === 0);
  check("12시간 뒤 자동 종료하고 24시간 판매로 옮김", (await autoEndManualLives(Date.now() + 12 * HOUR + 1000)).includes(S.profile.id) && (await liveOnlyOpenIds(S.profile.id, [B.id])).has(B.id));

  console.log("── 6. 파트너 채널 방송실과 정산");
  const pu = await mkUser("MIDDLE_ADMIN", "파트너");
  const partner = await prisma.middleAdminProfile.create({ data: { userId: pu.id, name: "파트너", companyName: "파트너컴퍼니", isApproved: true } });
  const lc = require("@/lib/liveChannel");
  const host = { hostType: "PARTNER", hostId: partner.id };
  await db.kliveboxLiveHost.create({ data: { ...host, maxConcurrent: 2 } });
  const rooms = [];
  for (const n of [1, 2]) {
    const u = await mkUser("SELLER", `채널 ${n}`);
    const p = await prisma.sellerProfile.create({ data: { userId: u.id, slug: `ch-${uid()}`, shopName: `파트너 채널 ${n}`, isApproved: true, middleAdminId: partner.id } });
    await db.kliveboxLiveChannelSlot.create({ data: { sellerId: p.id, ...host, slotNo: n } });
    await db.kliveboxPartnerSellerSplit.create({ data: { sellerId: p.id, middleAdminId: partner.id, partnerRate: 100 } });
    rooms.push(p);
  }
  lc.resetChannelSlotCache?.();
  SESSION = session(pu, { middleAdminId: partner.id });
  check("방을 고르지 않은 파트너는 쓸 수 없음", (await items("shop")).status === 403);
  ROOM = rooms[1].id;
  const CL = await mkLive(rooms[1].id);
  const C = await sayRegister(CL.id, "채널 상품", 20000, 10, 3000);
  check("방송실 2의 방송에 말로 등록", C.status === 200 && (await prisma.product.findUniqueOrThrow({ where: { id: C.data.product.id } })).sellerId === rooms[1].id, C);
  check("방송실 2에서는 YouTube만 방송을 시작하지 않음", (await command({ action: "start_shop" })).status === 409);
  const hand = await out(await registerRoute.POST(jreq("/api/products/register", "POST", { name: "채널 빠른 등록", basePrice: 5000, stock: 9, quickRequestId: randomUUID(), liveTarget: { liveId: CL.id, feature: false } })));
  check("방송실에서 손으로 빠른 등록", hand.status === 200 && hand.data.product.sellerId === rooms[1].id, hand);
  ROOM = rooms[0].id;
  check("방송실 1에서는 YouTube만 방송 시작", (await command({ action: "start_shop" })).status === 200);
  const pu2 = await mkUser("MIDDLE_ADMIN", "다른 파트너");
  const partner2 = await prisma.middleAdminProfile.create({ data: { userId: pu2.id, name: "다른 파트너", companyName: "x", isApproved: true } });
  SESSION = session(pu2, { middleAdminId: partner2.id });
  check("다른 파트너는 이 방송실을 쓸 수 없음", (await items("shop")).status === 401);
  ROOM = "";
  const mkOrder = (product: any, seller: any) => prisma.order.create({ data: {
    orderNumber: "SIM" + uid(), sellerId: seller.id, totalAmount: 20000, finalAmount: 23000, shippingFee: 3000, paymentStatus: "COMPLETED", status: "PAID",
    paidAt: new Date(), sellerFeeRateSnap: 5,
    items: { create: [{ productId: product.id, productName: "x", price: 20000, quantity: 1, totalPrice: 20000, priceModelSnap: "SUPPLY", sellerFeeRateSnap: 5, isSellerProductSnap: true, recipientRole: "SELLER", recipientId: seller.id }] },
  } });
  const lockWas = await prisma.setting.findUnique({ where: { key: PARTNER_SPLIT_LOCK_KEY } });
  const shipKey = "klivebox.partnerShipStartAt";
  const shipWas = await prisma.setting.findUnique({ where: { key: shipKey } });
  await prisma.setting.upsert({ where: { key: shipKey }, create: { key: shipKey, value: "2026-01-01T00:00:00Z" }, update: { value: "2026-01-01T00:00:00Z" } });
  require("@/lib/partnerShip").resetPartnerShipCache();
  try {
    await prisma.setting.deleteMany({ where: { key: PARTNER_SPLIT_LOCK_KEY } });
    const fees = await getPlatformFees();
    const o1 = await mkOrder(C.data.product, rooms[1]);
    let share = (await partnerOrderShares(partner.id, fees)).find((x: any) => x.order.id === o1.id);
    check("방송실에서 만든 상품은 파트너 정산에 판매가 − 수수료 5.5%", share?.share === 18900 && share?.shipping === 3000, share);
    check("숨은 방송실 셀러에게는 정산되지 않음(이중 지급 없음)", (await getSellerSettlementSummary(rooms[1].id)).orders.every((x: any) => Math.round(x.settlementAmount ?? x.settleAmount ?? 0) === 0));
    await prisma.setting.create({ data: { key: PARTNER_SPLIT_LOCK_KEY, value: new Date().toISOString() } });
    const o2 = await mkOrder(C.data.product, rooms[1]);
    await prisma.$transaction((tx: any) => recordOrderSplits(o2.id, tx));
    share = (await partnerOrderShares(partner.id, fees)).find((x: any) => x.order.id === o2.id);
    check("정산 기준을 고정한 뒤의 주문도 같은 금액", share?.share === 18900, share);
    // 파트너 소속 일반 셀러의 직접 상품은 예전처럼 셀러 것
    const M = await mkSeller("소속 셀러", { middleAdminId: partner.id });
    const own = await prisma.product.create({ data: { name: "직접 상품", slug: uid(), basePrice: 20000, totalStock: 5, sellerId: M.profile.id, isApproved: true } });
    const o3 = await mkOrder(own, M.profile);
    await prisma.$transaction((tx: any) => recordOrderSplits(o3.id, tx));
    check("소속 셀러가 직접 등록한 상품은 파트너 정산에 들어가지 않음", !(await partnerOrderShares(partner.id, fees)).some((x: any) => x.order.id === o3.id));
  } finally {
    for (const [key, was] of [[PARTNER_SPLIT_LOCK_KEY, lockWas], [shipKey, shipWas], ["ai.openaiModel", null]] as any[]) {
      if (was) await prisma.setting.upsert({ where: { key }, create: { key, value: was.value }, update: { value: was.value } });
      else await prisma.setting.deleteMany({ where: { key } });
    }
  }
  await optionOrders();
  console.log(`\n통과 ${pass} · 실패 ${fail}`);
}

async function optionOrders() {
  ROOM = "";
  const { blank, applyAnswer, changeVariant } = require("@/lib/live/voiceRegistration");
  const cart = require("@/app/api/cart/route");
  const ordersReal = require("@/app/api/orders/route");
  const orders = { ...ordersReal, POST: async (r:any) => { const b = await r.json(); const mk=(x:any)=>jreq("/api/orders","POST",x); const q=(await out(await ordersReal.POST(mk({...b,quoteOnly:true})))).data; return ordersReal.POST(mk({...b,expectedQuote:q.quote,attempt:randomUUID()})); } };
  const { voidPendingOrder } = require("@/lib/orderStock");
  const seller = await mkSeller("옵션 주문 격리 검증");
  SESSION = session(seller.user);
  const sellerId = seller.profile.id;
  const { id: liveId } = await mkLive(sellerId);
  let p = blank();
  for (const answer of ["꽃무늬 원피스", "색상 빨강 파랑 사이즈 S M L", "23000원", "각각 10개", "5만 원 이상 무료배송", "삼천 원 삼천 원"]) {
    const response = await hear(answer, { asking: require("@/lib/live/voiceRegistration").missing(p)[0] });
    p = applyAnswer(p, response.data.text, response.data.command);
  }
  check("단계별 응답에 재호출 없이 6개 조합과 총재고 60개 보존", p.variants.length === 6 && p.stock === 60 && p.price === 23000 && p.shippingFee === 3000 && p.freeShippingThreshold === 50000, p);
  p = changeVariant(changeVariant(changeVariant(p, 0, {price:49999}), 1, {price:50000}), 2, {stock:0});
  const draft = { ...p, liveId, requestId: randomUUID() };
  const approval = (await hear("등록해 줘", {awake:true, draft})).data.approval;
  const body = { ...draft, basePrice: draft.price, approval };
  check("승인 뒤 옵션 가격을 바꾸면 거부", (await quick({...body, variants:changeVariant(p,0,{price:1}).variants})).status === 409);
  const saved = await quick(body);
  check("음성 확인 후 옵션 상품 저장", saved.status === 200, saved);
  const second = (await command({ action:"confirm_draft", draft })).data.approval;
  check("같은 초안의 손입력 재승인도 중복 생성 방지", !!second && (await quick({...body,approval:second})).data.code === "VOICE_ALREADY_REGISTERED");
  const productId = saved.data.product.id;
  const read = () => prisma.product.findUniqueOrThrow({where:{id:productId},include:{variants:{orderBy:{sortOrder:"asc"}}}});
  const product = await read();
  check("판매 옵션 조합과 품절 · 총수량", product.totalStock === 50 && product.variants.length === 6 && product.variants[0].name === "빨강/S" && product.variants[2].stock === 0);
  await prisma.product.update({where:{id:productId},data:{remoteAreaFee:4000}});
  const shippingUpdate = (action: string, data: any) => command({liveId, productId, no:1, action, ...data});
  await shippingUpdate("set_threshold", {freeShippingThreshold:70000});
  await shippingUpdate("set_shipping", {shippingFee:3500});
  const revised = await read();
  check("등록 후 기준과 배송비를 독립적으로 변경", Number(revised.shippingFee)===3500 && Number(revised.freeShippingThreshold)===70000 && Number(revised.remoteAreaFee)===4000);
  await quickRoute.PATCH(jreq("/api/seller/live/quick-product","PATCH",{productId,action:"shipping",shippingFee:3200}));
  const patched = await read();
  check("배송비만 수정해도 기준액과 도서산간 추가비 유지", Number(patched.shippingFee)===3200 && Number(patched.freeShippingThreshold)===70000 && Number(patched.remoteAreaFee)===4000);
  await shippingUpdate("set_shipping", {shippingFee:3000, freeShippingThreshold:50000});
  const manualDraft = {...draft,requestId:randomUUID(),name:"직접 등록"};
  const manualToken = (await command({action:"confirm_draft",draft:manualDraft})).data.approval;
  check("음성 없이 화면 확인만으로 옵션 상품 등록", (await quick({...manualDraft,basePrice:manualDraft.price,approval:manualToken})).status===200);
  const hint = "헤이브로, 상품 등록, 재고, 배송비, 무료배송, 확인, 품절";
  for (const asking of ["name","options"]) check(asking+" 참고 문구 무시", (await hear(hint,{asking})).data.heard===false);
  for (const patch of [
    {name:hint}, {name:"박스야"}, {name:"시청자 여러분 안녕하세요"},
    {optionGroups:[{groupName:"옵션",options:hint.split(", ")}],variants:hint.split(", ").map((name,i)=>({name,price:23000,stock:i?0:draft.stock}))},
    {stock:draft.stock+1}, {variants: draft.variants.map((v,i)=>i?v:{...v,extra:100})},
  ]) {
    const bad = {...manualDraft,...patch};
    check("오인식·옵션 오류 승인 및 저장 차단", (await command({action:"confirm_draft",draft:bad})).status===400 && (await quick({...bad,basePrice:bad.price,approval:manualToken})).status===400);
  }
  await command({action:"set_stock_default",stock:10});
  await command({action:"set_shipping_defaults",shippingFee:3000,freeShippingThreshold:50000});
  const settings=(await items(liveId)).data;
  const simple=(await hear("박스야 꽃무늬 원피스 옵션 없이 2만 3천 원")).data;
  const {applyDefaults,registrationError}=require("@/lib/live/voiceRegistration");
  const single=applyDefaults(applyAnswer(blank(),simple.text,simple.command),settings.savedStock,settings.shippingSaved && settings.shippingDefaults);
  check("셀러별 기본 재고와 배송 조건으로 확인까지 진행",!registrationError(single) && single.stock===10 && single.price===23000 && single.shippingFee===3000 && single.freeShippingThreshold===50000 && !single.variants.length,single);
  const spoken=(await hear("박스야 원피스 빨간 파랑 노랑 세 가지, 2만 3천 원, 각각 10개, 배송비 3천 원에 5만 원 이상 무료")).data;
  const colors={...applyAnswer(blank(),spoken.text,spoken.command),liveId,requestId:randomUUID()};
  const token=(await hear("이대로 등록",{awake:true,draft:colors})).data.approval;
  const created=await quick({...colors,basePrice:colors.price,approval:token});
  const colorId=created.data.product?.id;
  check("한 문장 승인 후 방송 상품 목록 재조회",!!colorId && (await items(liveId)).data.products.some(row=>row.productId===colorId),{spoken,colors,created});
  const readColors=()=>prisma.product.findUniqueOrThrow({where:{id:colorId},include:{variants:true}});
  const three=await readColors();
  check("색상 3종 각각 10개 판매가 23,000원",three.totalStock===30 && three.variants.length===3 && three.variants.every(v=>v.stock===10 && Number(v.price)===23000));
  const buyer = await mkUser("BUYER","옵션 구매");
  await prisma.buyerProfile.create({data:{userId:buyer.id}});
  SESSION = session(buyer);
  const variantId=three.variants.find(v=>v.name==="노랑").id;
  const addedColor=await cart.POST(jreq("/api/cart","POST",{sellerId,productId:colorId,variantId,liveStreamId:liveId,quantity:1}));
  const selected=(await out(await cart.GET(new Request("http://localhost/api/cart")))).data.items.find(l=>l.variantId===variantId);
  check("노랑 선택 후 장바구니",addedColor.status===201 && selected?.variant.price===23000);
  const colorOrder=(await out(await orders.POST(jreq("/api/orders","POST",{sellerId,items:[{productId:colorId,variantId,quantity:1,cartItemId:selected.id,liveStreamId:liveId}],
    shippingName:"검사",shippingPhone:"01000000000",shippingAddress:"서울 시험로 1",expectedTotal:26000})))).data.order;
  const reduced=await readColors();
  check("결제금액 26,000원, 선택 재고 9개, 전체 29개",colorOrder?.finalAmount===26000 && reduced.totalStock===29 && reduced.variants.find(v=>v.id===variantId).stock===9);
  await voidPendingOrder(colorOrder.id);
  const back=await readColors();
  check("취소 후 색상 3종 재고 30개 복구",back.totalStock===30 && back.variants.every(v=>v.stock===10));
  const add = (variantId?:string) => cart.POST(jreq("/api/cart","POST",{sellerId, productId, variantId, liveStreamId:liveId, quantity:1}));
  check("옵션 미선택 · 품절 담기 차단", (await add()).status === 400 && (await add(product.variants[2].id)).status === 409);
  for (const [i, price, shippingFee] of [[0,49999,3000],[1,50000,0]]) {
    const variantId = product.variants[i].id;
    const added = await out(await add(variantId));
    const line = (await out(await cart.GET(new Request("http://localhost/api/cart")))).data.items.find((l:any)=>l.variantId===variantId);
    check("장바구니 옵션가 " + price, added.status === 201 && line?.variant.price === price, added);
    const request = {sellerId, items:[{productId,variantId,quantity:1,cartItemId:line.id,liveStreamId:liveId, price:1}],
      shippingName:"검사",shippingPhone:"01000000000",shippingAddress:"서울 시험로 1", expectedTotal: price+shippingFee};
    const result = await out(await orders.POST(jreq("/api/orders","POST",request)));
    const order = result.data.order;
    check(price + "원 주문 배송비 " + shippingFee + "원과 결제금액", result.status === 201 && order.shippingFee === shippingFee && order.finalAmount === price+shippingFee && order.items[0].price === price, result);
    if (!order) continue;
    const after = await read();
    check("선택 옵션과 총재고 차감", after.totalStock === 49 && after.variants[i].stock === 9);
    const first = await voidPendingOrder(order.id);
    const again = await voidPendingOrder(order.id);
    const restored = await read();
    check("미결제 취소 두 번에도 재고 1회 복구", first==="VOIDED" && again==="ALREADY" && restored.totalStock===50 && restored.variants[i].stock===10);
  }
  // 두 구매자의 요청 컨텍스트를 분리해서 마지막 한 개를 동시에 주문한다.
  SESSION=session(seller.user);
  const {matchesRegistration}=require("@/lib/live/voiceRegistration");
  const {cancelPaidOrderAndRestock}=require("@/lib/orderStock");
  const checkout=require("@/app/(public)/checkout/page").default;
  const inventory=require("@/app/api/products/stock/route");
  let dress=blank();
  for (const words of ["원피스","빨강 파랑 노랑","23000원","각각 3개","배송비 3000원","파랑 가격 24000원","노랑 추가금 2000원","빨강 재고 3개"]) {
    const response=(await hear(words,{awake:true,asking:require("@/lib/live/voiceRegistration").missing(dress)[0]})).data;
    dress=applyAnswer(dress,response.text,response.command);
  }
  check("색상별 실판매가와 각각 3개",dress.stock===9 && dress.variants.map(v=>v.price).join(",")==="23000,24000,25000",dress);
  const createVoice=async(p)=>{
    const requestId=randomUUID();
    const approved=(await hear("등록해 줘",{awake:true,draft:{...p,liveId,requestId}})).data.approval;
    return (await quick({...p,requestId,liveId,basePrice:p.price,approval:approved})).data.product.id;
  };
  const id=await createVoice(dress);
  const one=await createVoice({...single,stock:3});
  const list=await items(liveId+"&verify="+id);
  const found=list.data.products.find(p=>p.productId===id);
  check("저장 후 방송 목록 전체 대조",matchesRegistration(dress,found),found);
  for(const patch of [{stock:8},{name:"오류"},{price:1},{optionGroups:[]},{variants:found.variants.map(v=>({...v,price:1}))}]){
    check("저장 결과 불일치 차단",!matchesRegistration(dress,{...found,...patch}));
  }
  const snapshot=async()=> (await out(await inventory.GET(new Request("http://localhost/api/products/stock?id="+id)))).data[0];
  const initial=await snapshot();
  check("공개 상품 API 재고 9개·가격 3종",initial.stock===9 && initial.variants.every((v,i)=>v.stock===3 && v.price===23000+i*1000));
  const [red,blue,yellow]=initial.variants;
  const secondBuyer=await mkUser("BUYER","마지막 재고 구매");
  await prisma.buyerProfile.create({data:{userId:secondBuyer.id}});
  SESSION=session(buyer);
  const put=async(productId,variantId,quantity)=>out(await cart.POST(jreq("/api/cart","POST",{sellerId,productId,variantId,quantity,liveStreamId:liveId})));
  const lines=async()=> (await out(await cart.GET(new Request("http://localhost/api/cart")))).data.items;
  const patch=async(itemId,quantity,variantId?)=>out(await cart.PATCH(jreq("/api/cart","PATCH",{itemId,quantity,variantId})));
  const order=async(variantId,quantity,expectedTotal)=>out(await orders.POST(jreq("/api/orders","POST",{sellerId,
    items:[{productId:id,variantId,quantity,liveStreamId:liveId,price:1}],shippingName:"재고",shippingPhone:"01000000000",shippingAddress:"서울 시험로 1",expectedTotal})));
  const pay=async(variantId,quantity=1)=>checkout({searchParams:{productId:id,sellerId,variantId,quantity:String(quantity),live:liveId}});
  check("단일 상품 신규·누적 담기 제한",(await put(one,null,4)).status===409 && (await put(one,null,2)).status===201 && (await put(one,null,2)).status===409);
  const simpleRow=(await lines()).find(l=>l.productId===one);
  check("단일 상품 수량 증가 제한",(await patch(simpleRow.id,4)).status===409 && (await patch(simpleRow.id,3)).status===200);
  check("원피스 4개 차단, 3개 허용",(await put(id,red.id,4)).status===409 && (await put(id,red.id,3)).status===201);
  const row=(await lines()).find(l=>l.productId===id);
  check("옵션 수량 초과와 다른 상품 옵션 차단",(await patch(row.id,4)).status===409 && (await patch(row.id,1,variantId)).status===400);
  check("미선택·소속 불일치·4개 주문서 차단",(await pay(undefined)).props.role==="alert" && (await pay(variantId)).props.role==="alert" && (await pay(blue.id,4)).props.role==="alert");
  await prisma.productVariant.update({where:{id:yellow.id},data:{isActive:false}});
  check("비활성 옵션 주문서·주문 차단",(await pay(yellow.id)).props.role==="alert" && (await order(yellow.id,1,28000)).status===400);
  await prisma.productVariant.update({where:{id:yellow.id},data:{isActive:true}});
  const paid=await order(red.id,3,72000);
  check("빨강 품절, 나머지 색상 6개",paid.status===201 && (await snapshot()).stock===6 && (await snapshot()).variants[0].stock===0,paid);
  check("품절 옵션 수량 재검사·장바구니 주문서 차단",(await patch(row.id,1)).status===409 && (await checkout({searchParams:{cart:row.id}})).props.role==="alert");
  check("파랑 재선택·주문서에 24,000원 반영",(await patch(row.id,1,blue.id)).status===200 && (await checkout({searchParams:{cart:row.id}})).props.items?.[0]?.price===24000);
  await prisma.order.update({where:{id:paid.data.order.id},data:{paymentStatus:"COMPLETED"}});
  const cancel=()=>cancelPaidOrderAndRestock(paid.data.order.id,{paymentStatus:"REFUNDED"});
  check("결제 완료 모의 전액 취소 후 재고 한 번만 복원",(await cancel()).restocked && !(await cancel()).restocked && (await snapshot()).stock===9);
  const held=(await order(yellow.id,2,53000)).data.order;
  check("추가금 포함 노랑 단가와 마지막 1개",held.items[0].price===25000 && (await snapshot()).variants[2].stock===1);
  const race=await Promise.all([buyer,secondBuyer].map(u=>sessions.run(session(u),()=>order(yellow.id,1,28000))));
  const winner=race.find(r=>r.status===201)?.data.order;
  check("마지막 1개 동시 주문 1건만 성공",race.filter(r=>r.status===201).length===1 && race.some(r=>[400,409].includes(r.status)) && (await snapshot()).variants[2].stock===0,race.map(r=>[r.status,r.data.error]));
  await voidPendingOrder(winner.id);
  await voidPendingOrder(held.id);
  const restoredAll=await snapshot();
  check("결제 실패 복원 후 각 3개와 총 9개",restoredAll.stock===9 && restoredAll.variants.every(v=>v.stock===3) && (await prisma.product.findUnique({where:{id}})).totalStock===9);
  await prisma.liveStreamProduct.updateMany({where:{liveStreamId:liveId,productId:{in:[id,colorId]}},data:{livePrice:20000}});
  check("가격이 서로 다른 옵션에는 특가로 덮어쓰지 않음",(await pay(blue.id)).props.item.price===24000);
  const deal=(await checkout({searchParams:{productId:colorId,sellerId,variantId,live:liveId}})).props.item;
  check("같은 가격 옵션은 방송 특가로 주문서 표시",deal.price===20000 && deal.listPrice===23000,deal);
  const dealResult=await out(await orders.POST(jreq("/api/orders","POST",{sellerId,items:[{productId:colorId,variantId,quantity:1,liveStreamId:liveId,livePrice:20000}],
    shippingName:"특가",shippingPhone:"01000000000",shippingAddress:"서울 시험로 1",expectedTotal:23000})));
  check("방송 특가 2만원과 배송비 3천원 주문 확정",dealResult.data.order?.finalAmount===23000 && dealResult.data.order?.items[0].price===20000,dealResult);
  if(dealResult.data.order) await voidPendingOrder(dealResult.data.order.id);
}

main().catch((e) => { console.error(e); fail++; }).finally(async () => { await prisma.$disconnect(); process.exit(fail ? 1 : 0); });
