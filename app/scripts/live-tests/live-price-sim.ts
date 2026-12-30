// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외).
// 방송 특가 시뮬레이션: 규칙 계산 → 서버 함수 → 실제 Next 서버(HTTP)로
//   셀러 특가 저장·상품 교체 → 시청 화면 데이터 → 상품 상세 → 결제 화면 → 주문 → 결제 준비 금액 → 정산 기준
// 별도 로컬 DB에서만 실행한다(운영 DB 주소면 바로 멈춤). 실행:
//   1) 로컬 DB 를 가리키는 Next 서버를 띄운다:  KLIVEBOX_DATABASE_URL=mysql://…@127.0.0.1/… npm run dev  (127.0.0.1:3099)
//   2) KLIVEBOX_DATABASE_URL=mysql://…@127.0.0.1/… SIM_BASE=http://localhost:3099 AUTH_SECRET=<서버와 같은 값> \
//      npx tsx --tsconfig tsconfig.json scripts/live-tests/live-price-sim.ts
//   SIM_NO_TABLE=1 을 주면 live_price_orders 표가 없는 DB 에서 "표가 없어도 주문·결제는 된다"만 확인한다.
import "../klivebox-sim-guard.cjs";
import { encode } from "next-auth/jwt";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@/generated/prisma";

// 앱의 서버 파일을 Next 밖(tsx)에서 불러오기 위한 준비 — 시험 실행에만 쓰인다.
//  · "server-only" 표시 모듈은 빈 모듈로 대신한다
//  · React 의 cache() 가 없는 환경이면 그대로 통과시키는 함수로 대신한다
{
  const Module = require("node:module");
  const origLoad = Module._load;
  Module._load = function (request: string, ...rest: unknown[]) {
    if (request === "server-only") return {};
    return origLoad.call(this, request, ...rest);
  };
  const React = require("react");
  if (typeof React.cache !== "function") React.cache = (fn: unknown) => fn;
}
let checkLivePrice, livePriceMin, livePriceWindowOpen, shownLivePrice, upcomingLivePrice, LIVE_CART_ENABLED, LIVE_PRICE_GRACE_MINUTES;
let liveUnitPrice, livePriceInputProblem, viewerLivePrices, hasLivePriceInput, livePriceToSave;
let getSellerSettlementSummary, getPlatformFees;
async function loadApp() {
  ({ checkLivePrice, livePriceMin, livePriceWindowOpen, shownLivePrice, upcomingLivePrice, LIVE_CART_ENABLED, LIVE_PRICE_GRACE_MINUTES } = await import("@/lib/live/price"));
  ({ liveUnitPrice, livePriceInputProblem, viewerLivePrices, hasLivePriceInput, livePriceToSave } = await import("@/lib/live/priceServer"));
  ({ getSellerSettlementSummary, getPlatformFees } = await import("@/lib/settlement"));
}

const dbUrl = new URL(process.env.KLIVEBOX_DATABASE_URL || "mysql://x/x");
if (!["127.0.0.1", "localhost"].includes(dbUrl.hostname)) throw new Error("시뮬레이션은 로컬 DB에서만 실행합니다.");
const BASE = process.env.SIM_BASE || "http://localhost:3099";
const SECRET = process.env.AUTH_SECRET || "";
const NO_TABLE = process.env.SIM_NO_TABLE === "1";
const db = new PrismaClient();
const TAG = "LPSIM" + randomUUID().slice(0, 8);

let pass = 0, fail = 0;
const ok = (cond: boolean, label: string, detail?: unknown) => {
  if (cond) { pass++; console.log("  ✔", label); }
  else { fail++; console.log("  ✘", label, detail === undefined ? "" : typeof detail === "string" ? detail.slice(0, 400) : JSON.stringify(detail)?.slice(0, 400)); }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function cookieFor(sub: string, role: string, name: string, email: string, sellerSlug: string | null = null) {
  const token = await encode({ token: { sub, role, name, email, mfaVerified: true, sellerSlug }, secret: SECRET, salt: "klivebox.session" });
  return `klivebox.session=${token}`;
}
async function call(who: string | null, method: string, path: string, body?: unknown) {
  const r = await fetch(BASE + path, {
    method,
    headers: { ...(who ? { cookie: who } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}
// 서버가 그린 화면(HTML)에서 글자만 뽑는다 — 주석(<!-- -->)·태그 제거
const pageText = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");

const ship = { shippingName: "시험", shippingPhone: "01000000000", shippingAddress: "서울 시험로 1" };

async function seed() {
  const mk = async (role: string, label: string) =>
    db.user.create({ data: { role, name: `${TAG}-${label}`, email: `${TAG}-${label}@sim.invalid` } });
  const [uA, uB, uBuyer, uBrand] = await Promise.all([mk("SELLER", "sellerA"), mk("SELLER", "sellerB"), mk("BUYER", "buyer"), mk("BRAND_ADMIN", "brand")]);
  const sellerA = await db.sellerProfile.create({ data: { userId: uA.id, slug: `${TAG}-a`.toLowerCase(), shopName: `${TAG} A샵`, isApproved: true } });
  const sellerB = await db.sellerProfile.create({ data: { userId: uB.id, slug: `${TAG}-b`.toLowerCase(), shopName: `${TAG} B샵`, isApproved: true } });
  await db.buyerProfile.create({ data: { userId: uBuyer.id } });
  const brand = await db.brandProfile.create({ data: { userId: uBrand.id, brandName: `${TAG} 브랜드` } });
  const prod = (label: string, extra: any) =>
    db.product.create({
      data: {
        name: `${TAG} ${label}`, slug: `${TAG}-${label}`.toLowerCase(), basePrice: 30000, isActive: true, isApproved: true,
        totalStock: 1000, freeShipping: true, shippingFee: 0, ...extra,
      },
    });
  const own = await prod("own", { sellerId: sellerA.id });
  const optSame = await prod("optsame", { sellerId: sellerA.id, variants: { create: [{ name: "S", price: 30000, stock: 100 }, { name: "L", price: 30000, stock: 100 }] } });
  const optDiff = await prod("optdiff", { sellerId: sellerA.id, variants: { create: [{ name: "M", price: 30000, stock: 100 }, { name: "L", price: 35000, stock: 100 }] } });
  const supply = await prod("supply", { brandId: brand.id, priceModel: "SUPPLY", supplyPrice: 20000 });
  const comm = await prod("comm", { brandId: brand.id, priceModel: "COMMISSION", commissionRate: 10, supplyPrice: 20000 });
  const ownB = await prod("ownb", { sellerId: sellerB.id });
  for (const p of [supply, comm]) await db.sellerShopProduct.create({ data: { sellerId: sellerA.id, productId: p.id, isApproved: true, isActive: true } });
  const variants = await db.productVariant.findMany({ where: { productId: { in: [optSame.id, optDiff.id] } } });
  return { uA, uB, uBuyer, sellerA, sellerB, own, optSame, optDiff, supply, comm, ownB, variants };
}

function pureTests() {
  console.log("\n[1] 규칙 계산(화면·서버 공용)");
  const own = { model: "SELLER_OWN" } as const;
  const c = (livePrice: unknown, basis: any = own, variantPrices: number[] = [], basePrice = 30000) => checkLivePrice({ livePrice, basePrice, variantPrices, basis });
  ok(c(25000).ok && (c(25000) as any).price === 25000, "셀러 본인 상품 30,000 → 특가 25,000 허용");
  ok(c("25000").ok, "입력값이 글자여도 숫자로 읽음");
  ok(!c(30000).ok && !c(31000).ok, "판매가 이상(30,000·31,000)은 거부");
  ok(!c(0).ok && !c(-5).ok && !c("abc").ok && !c(null).ok, "0·음수·글자·빈 값은 거부");
  ok(!c(25000.5).ok, "원 단위가 아닌 값(25,000.5) 거부");
  ok(c(25000, own, [30000, 30000]).ok, "옵션가가 모두 판매가와 같으면 허용");
  ok(!c(25000, own, [30000, 35000]).ok, "옵션가가 다른 상품(L +5,000)은 거부");
  ok(!c(25000, { model: "COMMISSION" }).ok, "수수료 방식 상품은 거부");
  const sup = { model: "SUPPLY", supplyPrice: 20000, feeRate: 5 } as const; // 수수료 5% → 실제 5.5% → 0.945
  const floor = livePriceMin(sup, 30000);
  ok(floor.min === 21165 && floor.reason === null, "공급가 20,000·수수료 5.5% → 하한 21,165원", floor);
  ok(21165 * 0.945 >= 20000 && 21164 * 0.945 < 20000, "하한 검산: 21,165 × 0.945 ≥ 20,000 > 21,164 × 0.945");
  ok(c(21165, sup).ok && !c(21164, sup).ok, "공급가 상품: 21,165 허용 / 21,164 거부");
  ok(!!livePriceMin({ model: "SUPPLY", supplyPrice: 29000, feeRate: 5 }, 30000).reason, "공급가 29,000이면 남는 금액이 없어 특가 불가");
  const now = new Date("2026-12-02T12:00:00Z");
  const ago = (min: number) => new Date(now.getTime() - min * 60_000);
  ok(livePriceWindowOpen({ status: "LIVE" }, "display", now) && livePriceWindowOpen({ status: "LIVE" }, "order", now), "방송 중: 화면·결제 모두 특가");
  ok(!livePriceWindowOpen({ status: "SCHEDULED" }, "display", now) && !livePriceWindowOpen({ status: "SCHEDULED" }, "order", now), "예정 방송: 화면·결제 모두 정가");
  ok(!livePriceWindowOpen({ status: "ENDED", endedAt: ago(1) }, "display", now), "종료 1분 뒤: 화면은 정가");
  ok(livePriceWindowOpen({ status: "ENDED", endedAt: ago(29) }, "order", now), "종료 29분 뒤: 결제 단계는 특가 인정");
  ok(livePriceWindowOpen({ status: "ENDED", endedAt: ago(LIVE_PRICE_GRACE_MINUTES-1) }, "order", now), "종료 23시간 59분: 결제 단계 특가 인정");
  ok(!livePriceWindowOpen({ status: "ENDED", endedAt: ago(LIVE_PRICE_GRACE_MINUTES) }, "order", now), "종료 24시간 뒤: 결제 단계도 정가");
  ok(!livePriceWindowOpen({ status: "ENDED", endedAt: null }, "order", now), "종료 시각이 없는 지난 방송: 정가");
  ok(!livePriceWindowOpen({ status: "ENDED", endedAt: new Date(now.getTime() + 60_000) }, "order", now), "종료 시각이 미래로 잘못 들어간 경우: 정가");
  ok(shownLivePrice("LIVE", 25000, 30000) === 25000 && shownLivePrice("LIVE", 30000, 30000) === null && shownLivePrice("ENDED", 25000, 30000) === null && shownLivePrice("LIVE", null, 30000) === null, "화면 표시: 방송 중 + 판매가보다 낮을 때만");
  ok(upcomingLivePrice("SCHEDULED", 25000, 30000) === 25000 && upcomingLivePrice("LIVE", 25000, 30000) === null, "예정 안내: 예정 방송에서만");
  ok(!hasLivePriceInput("") && !hasLivePriceInput("0") && !hasLivePriceInput(null) && hasLivePriceInput("25000") && hasLivePriceInput("-5"), "입력 해석: 빈 칸·0 은 특가 없음");
  ok(livePriceToSave("25000") === 25000 && livePriceToSave("") === null && livePriceToSave("0") === null, "저장 값: 25000 / 없음");
  ok(LIVE_CART_ENABLED === true, "방송 화면 장바구니 담기 버튼: 켜짐(2026-12-09 담은 방송·특가를 기억)");
}

async function main() {
  if (!SECRET) throw new Error("AUTH_SECRET 가 필요합니다(서버와 같은 값).");
  await loadApp();
  pureTests();
  const s = await seed();
  const A = await cookieFor(s.uA.id, "SELLER", "셀러A", s.uA.email, s.sellerA.slug);
  const B = await cookieFor(s.uB.id, "SELLER", "셀러B", s.uB.email, s.sellerB.slug);
  const BUYER = await cookieFor(s.uBuyer.id, "BUYER", "구매자", s.uBuyer.email);
  const vSameS = s.variants.find((v) => v.productId === s.optSame.id && v.name === "S")!;
  const vDiffL = s.variants.find((v) => v.productId === s.optDiff.id && v.name === "L")!;
  const allIds = [s.own.id, s.optSame.id, s.optDiff.id, s.supply.id, s.comm.id];
  const createLive = (who: string, productIds: string[], livePrices: Record<string, string>) =>
    call(who, "POST", "/api/live", { action: "create", title: `${TAG} 방송`, platform: "YOUTUBE", productIds, livePrices });
  let sequence = 0;
  const order = async (who: string | null, sellerId: string, items: any[], extra: any = {}) => {
    // 각 시나리오는 별도 배송지에서 시작하며 결제창과 같은 견적을 제출한다.
    const body = { sellerId, items, ...ship, shippingAddress:ship.shippingAddress+" "+(++sequence)+"호", ...extra };
    const result = await call(who,"POST","/api/orders",{...body,quoteOnly:true});
    if (result.status!==200) return result;
    const expectedQuote=result.json.quote;
    return call(who,"POST","/api/orders",{...body,expectedQuote,expectedTotal:expectedQuote.total,attempt:randomUUID()});
  };
  const dbOrder = (id: string) => db.order.findUnique({ where: { id }, include: { items: true } });

  console.log("\n[2] 특가 입력 확인 — 라이브 만들기");
  const bad = async (prices: Record<string, string>, word: string, label: string) => {
    const r = await createLive(A, allIds, prices);
    ok(r.status === 400 && String(r.json?.error || "").includes(word), label, r.json ?? r.status);
  };
  await bad({ [s.own.id]: "30000" }, "낮아야", "판매가와 같은 특가 → 저장 거부");
  await bad({ [s.own.id]: "35000" }, "낮아야", "판매가보다 높은 특가 → 저장 거부");
  await bad({ [s.own.id]: "-5" }, "0보다", "음수 → 저장 거부");
  await bad({ [s.own.id]: "25000.5" }, "원 단위", "소수 → 저장 거부");
  await bad({ [s.optDiff.id]: "25000" }, "옵션마다", "옵션가가 다른 상품 → 저장 거부");
  await bad({ [s.comm.id]: "25000" }, "수수료 방식", "수수료 방식 상품 → 저장 거부");
  await bad({ [s.supply.id]: "21164" }, "내릴 수 없어요", "공급가 상품 하한 미만(21,164) → 저장 거부");
  ok((await db.liveStream.count({ where: { sellerId: s.sellerA.id } })) === 0, "거부된 요청은 방송을 만들지 않음");
  const created = await createLive(A, allIds, { [s.own.id]: "25000", [s.optSame.id]: "27000", [s.supply.id]: "21165", [s.optDiff.id]: "", [s.comm.id]: "0" });
  const liveId: string = created.json?.live?.id || created.json?.id;
  ok(created.status < 300 && !!liveId, "올바른 특가로 라이브 만들기 성공", created.json ?? created.status);
  const live = await db.liveStream.findUnique({ where: { id: liveId } });
  const code = live!.shareCode;
  const rows0 = await db.liveStreamProduct.findMany({ where: { liveStreamId: liveId }, orderBy: { sortOrder: "asc" } });
  const rowOf = (rows: any[], pid: string) => rows.find((r) => r.productId === pid);
  ok(Number(rowOf(rows0, s.own.id).livePrice) === 25000 && Number(rowOf(rows0, s.supply.id).livePrice) === 21165 && rowOf(rows0, s.optDiff.id).livePrice === null && rowOf(rows0, s.comm.id).livePrice === null, "저장된 특가: 25,000 / 27,000 / 21,165 / 없음 / 없음");

  console.log("\n[3] 방송 상품 교체 — 있는 줄은 고쳐 쓰기");
  const upd = (body: any) => call(A, "POST", "/api/live", { action: "update_products", liveId, ...body });
  const reversed = [...allIds].reverse();
  let r = await upd({ productIds: reversed });
  let rows = await db.liveStreamProduct.findMany({ where: { liveStreamId: liveId } });
  ok(r.status === 200 && allIds.every((id) => rowOf(rows, id).id === rowOf(rows0, id).id), "순서만 바꿔 저장 → 방송 상품 ID 그대로");
  ok(Number(rowOf(rows, s.own.id).livePrice) === 25000 && Number(rowOf(rows, s.optSame.id).livePrice) === 27000, "특가 값을 안 보내도 기존 특가 유지");
  ok(rowOf(rows, s.own.id).sortOrder === reversed.indexOf(s.own.id), "순서(sortOrder)는 새 순서로 저장");
  r = await upd({ productIds: allIds, livePrices: { [s.own.id]: "" } });
  rows = await db.liveStreamProduct.findMany({ where: { liveStreamId: liveId } });
  ok(r.status === 200 && rowOf(rows, s.own.id).livePrice === null && Number(rowOf(rows, s.optSame.id).livePrice) === 27000, "빈 칸으로 보내면 그 상품 특가만 지움");
  r = await upd({ productIds: allIds, livePrices: { [s.own.id]: "25000" } });
  rows = await db.liveStreamProduct.findMany({ where: { liveStreamId: liveId } });
  ok(r.status === 200 && Number(rowOf(rows, s.own.id).livePrice) === 25000 && rowOf(rows, s.own.id).id === rowOf(rows0, s.own.id).id, "특가 다시 넣기 → 같은 줄에 저장");
  r = await upd({ productIds: allIds, livePrices: { [s.own.id]: "99999" } });
  rows = await db.liveStreamProduct.findMany({ where: { liveStreamId: liveId } });
  ok(r.status === 400 && Number(rowOf(rows, s.own.id).livePrice) === 25000 && rows.length === allIds.length, "잘못된 특가로 교체 → 거부, 기존 값·상품 그대로", r.json);
  r = await upd({ productIds: allIds.filter((id) => id !== s.comm.id) });
  rows = await db.liveStreamProduct.findMany({ where: { liveStreamId: liveId } });
  ok(r.status === 200 && rows.length === allIds.length - 1 && !rowOf(rows, s.comm.id), "뺀 상품만 지워짐");
  r = await upd({ productIds: [...allIds, s.own.id] });
  rows = await db.liveStreamProduct.findMany({ where: { liveStreamId: liveId } });
  ok(r.status === 200 && rows.length === allIds.length && rowOf(rows, s.own.id).id === rowOf(rows0, s.own.id).id, "다시 넣은 상품은 새 줄, 같은 상품이 두 번 와도 한 줄");
  r = await call(B, "POST", "/api/live", { action: "update_products", liveId, productIds: [] });
  ok(r.status >= 400 && (await db.liveStreamProduct.count({ where: { liveStreamId: liveId } })) === allIds.length, "다른 셀러는 이 방송 상품을 바꿀 수 없음");

  const detail = async () => { await sleep(2200); return (await call(null, "GET", `/api/live?mode=detail&code=${code}`)).json?.live; };
  const dp = (d: any, pid: string) => d?.products?.find((p: any) => p.product.id === pid);
  const channel = async () => (await call(null, "GET", `/api/live/${code}/channel`)).json?.channel;
  const productPage = async (pid: string, q: string) => pageText((await call(BUYER, "GET", `/products/${pid}?${q}`)).text);
  const checkoutPage = async (q: string) => pageText((await call(BUYER, "GET", `/checkout?${q}`)).text);
  const liveQ = `from=live&sellerId=${s.sellerA.id}&embedded=true&live=${liveId}`;

  console.log("\n[4] 예정 방송 — 정가로 팔고 '방송 중 특가 예정'만 안내");
  let d = await detail();
  ok(d?.status === "SCHEDULED" && dp(d, s.own.id).livePrice === null && dp(d, s.own.id).upcomingLivePrice === 25000, "시청 화면 데이터: 특가 비움 + 예정 특가 25,000");
  let ch = await channel();
  ok(dp(ch, s.own.id).livePrice === null && dp(ch, s.own.id).upcomingLivePrice === 25000, "방송 안내 데이터: 특가 비움 + 예정 특가 25,000");
  let txt = await productPage(s.own.id, liveQ);
  ok(!txt.includes("방송 특가") && txt.includes("30,000원"), "상품 상세: 정가 30,000원, 방송 특가 표시 없음");
  txt = await checkoutPage(`productId=${s.own.id}&sellerId=${s.sellerA.id}&quantity=2&live=${liveId}`);
  ok(!txt.includes("방송 특가") && txt.includes("60,000원"), "예정 방송 결제 화면: 정가 30,000원 × 2");
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 1, liveStreamId: liveId, livePrice: 25000 }]);
  ok(r.status === 409 && !r.json?.order, "예정 방송 특가 주문 거절", r.json);
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 1, liveStreamId: liveId }]);
  ok(r.status === 201 && r.json?.order?.totalAmount === 30000 && !r.json?.order?.liveStreamId, "예정 방송 상품은 평소 가격 30,000원으로 주문", r.json);

  console.log("\n[5] 방송 시작 — 방송 중 특가");
  r = await call(A, "POST", "/api/live", { action: "start", liveId });
  ok(r.status === 200, "방송 시작", r.json);
  d = await detail();
  ok(d?.status === "LIVE" && dp(d, s.own.id).livePrice === 25000 && dp(d, s.optSame.id).livePrice === 27000 && dp(d, s.supply.id).livePrice === 21165 && dp(d, s.optDiff.id).livePrice === null, "시청 화면 데이터: 25,000 / 27,000 / 21,165 / 없음");
  ok(dp(d, s.own.id).upcomingLivePrice === null && !("supplyPrice" in dp(d, s.supply.id).product), "예정 안내 없음, 공급가는 시청자에게 내려가지 않음");
  ch = await channel();
  ok(dp(ch, s.own.id).livePrice === 25000 && dp(ch, s.optDiff.id).livePrice === null, "방송 안내 데이터도 같은 값");
  const search = (await call(null, "GET", `/api/live?mode=search&q=${code}`)).json?.lives?.find((l: any) => l.id === liveId);
  ok(!search || search.products.every((p: any) => p.livePrice === null || p.livePrice < p.product.basePrice), "방송 검색 목록: 방송 중 특가만");
  txt = await productPage(s.own.id, liveQ);
  ok(txt.includes("방송 특가") && txt.includes("25,000원") && txt.includes("17%"), "상품 상세(방송에서 진입): 방송 특가 25,000원·17%");
  ok(txt.includes("장바구니"), "방송에서 진입한 상품 상세: 장바구니 버튼 있음(담은 방송 기억)");
  txt = await productPage(s.own.id, `sellerId=${s.sellerA.id}`);
  ok(!txt.includes("방송 특가") && txt.includes("30,000원") && txt.includes("장바구니"), "일반 샵에서 본 같은 상품: 정가 30,000원, 장바구니 그대로");
  txt = await productPage(s.optDiff.id, liveQ);
  ok(!txt.includes("방송 특가"), "특가 없는 상품(옵션가 다름): 방송에서 봐도 정가");
  txt = await productPage(s.own.id, `from=live&sellerId=${s.sellerB.id}&embedded=true&live=${liveId}`);
  ok(!txt.includes("방송 특가"), "다른 셀러 ID 로 방송 ID 를 붙여도 특가 없음");
  txt = await checkoutPage(`productId=${s.own.id}&sellerId=${s.sellerA.id}&quantity=2&live=${liveId}`);
  ok(txt.includes("방송 특가") && txt.includes("25,000원") && txt.includes("50,000원"), "결제 화면: 방송 특가 25,000 × 2 = 50,000원");
  txt = await checkoutPage(`productId=${s.own.id}&sellerId=${s.sellerA.id}&quantity=2`);
  ok(!txt.includes("방송 특가") && txt.includes("60,000원"), "방송 ID 없는 결제 화면: 정가 60,000원");

  console.log("\n[6] 주문 — 보이는 가격 = 주문 금액 = 결제 청구액");
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 2, liveStreamId: liveId, livePrice: 25000, price: 1 }]);
  const o1 = r.json?.order;
  ok(r.status === 201 && o1?.totalAmount === 50000 && o1?.finalAmount === 50000 && o1?.items?.[0]?.price === 25000, "방송 특가 2개 주문 → 단가 25,000 · 합계 50,000", r.json);
  let row = await dbOrder(o1.id);
  ok(Number(row!.items[0].price) === 25000 && Number(row!.items[0].totalPrice) === 50000 && Number(row!.finalAmount) === 50000, "DB 주문 항목: 단가 25,000 · 소계 50,000 저장");
  if (NO_TABLE) {
    const has = await db.$queryRawUnsafe("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'live_price_orders'");
    ok(Number((has as any)[0].n) === 0, "(표 없는 DB) live_price_orders 표가 없는 상태에서 주문 성공 확인");
    r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 1 }]);
    ok(r.status === 201 && r.json?.order?.totalAmount === 30000, "(표 없는 DB) 일반 주문도 그대로 30,000원");
    return;
  }
  const rec = await db.livePriceOrder.findMany({ where: { orderId: o1.id } });
  ok(rec.length === 1 && Number(rec[0].listPrice) === 30000 && Number(rec[0].salePrice) === 25000 && rec[0].quantity === 2 && rec[0].liveStreamId === liveId && rec[0].orderItemId === row!.items[0].id, "방송 특가 기록: 정가 30,000 · 특가 25,000 · 2개 · 방송·주문 항목 연결");
  const prep = await call(BUYER, "POST", "/api/payments/seedpay/prepare", { orderId: o1.id, payMethod: "CARD" });
  ok(prep.status === 200 && String(prep.json?.form?.goodsAmt) === "50000", "결제 준비(시드페이) 청구액 = 50,000원", prep.json ?? prep.status);
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 1 }]);
  ok(r.status === 201 && r.json?.order?.totalAmount === 30000 && (await db.livePriceOrder.count({ where: { orderId: r.json.order.id } })) === 0, "방송 ID 없는 일반 주문: 정가 30,000원, 특가 기록 없음");
  r = await order(BUYER, s.sellerA.id, [{ productId: s.optSame.id, variantId: vSameS.id, quantity: 1, liveStreamId: liveId, livePrice: 27000 }]);
  ok(r.status === 201 && r.json?.order?.totalAmount === 27000 && r.json?.order?.items?.[0]?.variantId === vSameS.id, "옵션 상품(옵션가 같음) + 옵션 선택: 특가 27,000원", r.json);
  r = await order(BUYER, s.sellerA.id, [{ productId: s.optDiff.id, variantId: vDiffL.id, quantity: 1, liveStreamId: liveId }]);
  ok(r.status === 201 && r.json?.order?.totalAmount === 35000, "옵션가 다른 상품 L: 옵션가 35,000원 그대로", r.json);
  r = await order(null, s.sellerA.id, [{ productId: s.own.id, quantity: 1, liveStreamId: liveId, livePrice: 25000 }]);
  ok(r.status === 201 && r.json?.order?.totalAmount === 25000, "비회원 주문도 방송 특가 25,000원", r.json);
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 1, liveStreamId: liveId, livePrice: 20000 }]);
  ok(r.status === 409 && r.json?.code === "LIVE_PRICE_CHANGED" && r.json?.price === 25000, "화면에서 본 값(20,000)과 다르면 주문을 만들지 않고 다시 확인(409)", r.json);
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 1, liveStreamId: "no-such-live", livePrice: 25000 }]);
  ok(r.status === 409 && !r.json?.order, "없는 방송 주문 거절", r.json);

  console.log("\n[7] 다른 셀러의 방송으로 특가를 받으려는 시도");
  const liveB = await createLive(B, [s.ownB.id], { [s.ownB.id]: "20000" });
  const liveBId = liveB.json?.live?.id || liveB.json?.id;
  await call(B, "POST", "/api/live", { action: "start", liveId: liveBId });
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 1, liveStreamId: liveBId }]);
  ok(r.status === 409 && !r.json?.order, "A 상품에 B 방송 ID → 거절", r.json);
  r = await order(BUYER, s.sellerB.id, [{ productId: s.ownB.id, quantity: 1, liveStreamId: liveId }]);
  ok(r.status === 409 && !r.json?.order, "B 상품에 A 방송 ID → 거절", r.json);
  r = await order(BUYER, s.sellerB.id, [{ productId: s.ownB.id, quantity: 1, liveStreamId: liveBId, livePrice: 20000 }]);
  ok(r.status === 201 && r.json?.order?.totalAmount === 20000, "B 상품 + B 방송 → B 의 특가 20,000원", r.json);
  ok((await liveUnitPrice({ sellerId: s.sellerB.id, productId: s.own.id, unitPrice: 30000, liveStreamId: liveId })) === null, "서버 함수: 셀러가 다르면 null");

  console.log("\n[8] 쿠폰·장바구니 할인 — 조건 금액은 특가 기준");
  const couponCode = (TAG + "C").toUpperCase();
  await db.liveCoupon.create({ data: { liveStreamId: liveId, code: couponCode, discountType: "AMOUNT", discountValue: 3000, minOrderAmount: 55000 } });
  let v = await call(BUYER, "GET", `/api/coupons/validate?code=${couponCode}&totalAmount=50000&sellerId=${s.sellerA.id}`);
  ok(v.json?.valid === false, "쿠폰 확인: 특가 합계 50,000 < 최소 55,000 → 사용 불가", v.json);
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 2, liveStreamId: liveId, livePrice: 25000 }], { couponCode });
  ok(r.status === 409 && r.json?.code === "COUPON_CHANGED" && !r.json?.order, "특가 합계가 쿠폰 최소 금액에 미달하면 주문 생성 전 거절", r.json);
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 3, liveStreamId: liveId, livePrice: 25000 }], { couponCode });
  ok(r.status === 201 && r.json?.order?.totalAmount === 75000 && r.json?.order?.discountAmount === 3000 && r.json?.order?.finalAmount === 72000, "주문: 특가 3개 75,000 → 쿠폰 3,000 적용, 최종 72,000", r.json);
  await db.sellerProfile.update({ where: { id: s.sellerA.id }, data: { cartDiscountEnabled: true, cartDiscountThreshold: 60000, cartDiscountRate: 10 } });
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 2, liveStreamId: liveId, livePrice: 25000 }]);
  ok(r.status === 201 && r.json?.order?.finalAmount === 50000, "장바구니 할인(6만원 이상 10%): 특가 합계 50,000 → 미적용", r.json);
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 3, liveStreamId: liveId, livePrice: 25000 }]);
  ok(r.status === 201 && r.json?.order?.finalAmount === 67500, "장바구니 할인: 특가 합계 75,000 → 10% 7,500 할인, 최종 67,500", r.json);
  await db.sellerProfile.update({ where: { id: s.sellerA.id }, data: { cartDiscountEnabled: false } });

  console.log("\n[9] 방송 중 값이 바뀌는 경우");
  await upd({ productIds: allIds, livePrices: { [s.own.id]: "26000" } });
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 1, liveStreamId: liveId, livePrice: 25000 }]);
  ok(r.status === 409 && r.json?.code === "LIVE_PRICE_CHANGED" && r.json?.price === 26000, "셀러가 특가를 26,000으로 바꾼 뒤 예전 화면(25,000)에서 주문 → 다시 확인(409)", r.json);
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 1, liveStreamId: liveId, livePrice: 26000 }]);
  ok(r.status === 201 && r.json?.order?.totalAmount === 26000, "바뀐 값을 확인한 주문 → 26,000원");
  await upd({ productIds: allIds, livePrices: { [s.own.id]: "25000" } });
  await db.liveStreamProduct.updateMany({ where: { liveStreamId: liveId, productId: s.own.id }, data: { livePrice: 31000 } });
  d = await detail();
  ok(dp(d, s.own.id).livePrice === null, "(옛 데이터 가정) 판매가보다 높은 특가가 DB 에 있어도 시청 화면은 정가");
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 1, liveStreamId: liveId }]);
  ok(r.status === 201 && r.json?.order?.totalAmount === 30000, "(옛 데이터 가정) 주문도 정가 30,000원");
  await db.liveStreamProduct.updateMany({ where: { liveStreamId: liveId, productId: s.own.id }, data: { livePrice: 25000 } });
  await db.product.update({ where: { id: s.own.id }, data: { basePrice: 24000 } });
  d = await detail();
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 1, liveStreamId: liveId }]);
  ok(dp(d, s.own.id).livePrice === null && r.json?.order?.totalAmount === 24000, "판매가를 특가 아래(24,000)로 내리면 화면·주문 모두 판매가 24,000원");
  await db.product.update({ where: { id: s.own.id }, data: { basePrice: 30000 } });
  await db.product.update({ where: { id: s.supply.id }, data: { supplyPrice: 26000 } });
  const sv = await viewerLivePrices({ sellerId: s.sellerA.id, status: "LIVE" }, [{ productId: s.supply.id, livePrice: 21165 }]);
  r = await order(BUYER, s.sellerA.id, [{ productId: s.supply.id, quantity: 1, liveStreamId: liveId }]);
  ok(sv.get(s.supply.id)!.livePrice === null && r.json?.order?.totalAmount === 30000, "공급가가 올라 특가가 손해가 되면 화면·주문 모두 정가");
  await db.product.update({ where: { id: s.supply.id }, data: { supplyPrice: 20000 } });
  ok((await livePriceInputProblem(s.sellerA.id, [s.supply.id], { [s.supply.id]: "21165" })) === null && !!(await livePriceInputProblem(s.sellerA.id, [s.supply.id], { [s.supply.id]: "21164" })), "서버 확인 함수: 21,165 통과 / 21,164 안내 문구");

  console.log("\n[10] 정산 기준 — 실제 결제 단가");
  r = await order(BUYER, s.sellerA.id, [{ productId: s.supply.id, quantity: 1, liveStreamId: liveId, livePrice: 21165 }]);
  const oSup = r.json?.order;
  ok(r.status === 201 && oSup?.totalAmount === 21165, "공급가 상품 방송 특가 주문 21,165원");
  const paid = { paymentStatus: "COMPLETED", status: "PAID", paidAt: new Date() };
  await db.order.update({ where: { id: o1.id }, data: paid as any });
  await db.order.update({ where: { id: oSup.id }, data: paid as any });
  const sum = await getSellerSettlementSummary(s.sellerA.id, await getPlatformFees());
  const so1 = sum.orders.find((x: any) => x.orderId === o1.id);
  const soSup = sum.orders.find((x: any) => x.orderId === oSup.id);
  ok(!!so1 && so1.grossAmount === 50000 && so1.effectiveAmount === 50000 && Math.round(so1.settlementAmount) === 47250, "셀러 본인 상품: 수수료 기준 50,000(특가) → 정산 47,250 (= 50,000 × 0.945)", so1);
  ok(!!soSup && soSup.grossAmount === 21165 && soSup.supplyAmount === 20000 && soSup.settlementAmount >= 0, "공급가 상품: 공급자 몫 20,000 그대로, 셀러 정산이 마이너스가 아님", soSup);
  const snap = await dbOrder(oSup.id);
  ok(Number(snap!.items[0].supplyPriceSnap) === 20000 && snap!.items[0].recipientRole != null, "공급가·수취인 기록(정산 스냅샷)은 그대로 저장");

  console.log("\n[11] 방송 종료 — 24시간 동안은 방송 화면·구매 창·결제 모두 특가, 그 뒤 정가");
  r = await call(A, "POST", "/api/live", { action: "end", liveId });
  ok(r.status === 200, "방송 종료", r.json);
  d = await detail();
  // 2026-12-17: 결제는 끝난 뒤 24시간까지 특가라서, 방송 화면·구매 창도 같은 금액을 보여 준다(표시와 결제 금액 일치)
  ok(d?.status === "ENDED" && dp(d, s.own.id).livePrice === 25000 && !!d?.priceGraceUntil, "종료 직후(24시간 안) 방송 화면: 결제와 같은 특가 25,000원", dp(d, s.own.id));
  ch = await channel();
  ok(dp(ch, s.own.id).livePrice === 25000, "종료 직후 대문 특가 유지");
  txt = await productPage(s.own.id, liveQ);
  ok(txt.includes("방송 특가") && txt.includes("25,000원"), "종료 직후(24시간 안) 방송에서 연 상품 상세: 특가 25,000원");
  txt = await checkoutPage(`productId=${s.own.id}&sellerId=${s.sellerA.id}&quantity=1&live=${liveId}`);
  ok(txt.includes("방송 특가") && txt.includes("25,000원"), "종료 직후(24시간 안) 결제 화면에 있던 구매자: 특가 25,000원 유지");
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 1, liveStreamId: liveId, livePrice: 25000 }]);
  ok(r.status === 201 && r.json?.order?.totalAmount === 25000, "종료 직후(24시간 안) 주문: 특가 25,000원", r.json);
  await db.liveStream.update({ where: { id: liveId }, data: { endedAt: new Date(Date.now() - 24 * 60 * 60_000) } });
  txt = await checkoutPage(`productId=${s.own.id}&sellerId=${s.sellerA.id}&quantity=1&live=${liveId}`);
  ok(!txt.includes("방송 상품을 확인하지 못했어요") && txt.includes("30,000원"), "종료 24시간 뒤 결제 화면: 정가 30,000원");
  d = await detail();
  ok(dp(d, s.own.id).livePrice === null && !d?.priceGraceUntil, "종료 24시간 뒤 방송 화면: 특가 없음");
  txt = await productPage(s.own.id, liveQ);
  ok(txt.includes("방송 특가 기간이 끝나") && !txt.includes("25,000원") && txt.includes("30,000원"), "종료 24시간 뒤 상품 상세: 정가 30,000원과 특가 종료 안내");
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 1, liveStreamId: liveId, livePrice: 25000 }]);
  ok(r.status === 409, "종료 24시간 뒤 예전 화면에서 주문 차단", r.json);
  r = await order(BUYER, s.sellerA.id, [{ productId: s.own.id, quantity: 1 }]);
  ok(r.status === 201 && r.json?.order?.totalAmount === 30000, "다시 확인한 뒤 정가 주문 30,000원");

  console.log("\n[12] 지워도 남는 기록");
  await call(A, "POST", "/api/live", { action: "delete", liveId });
  ok((await db.liveStream.count({ where: { id: liveId } })) === 0, "방송 삭제");
  row = await dbOrder(o1.id);
  ok(Number(row!.items[0].price) === 25000 && (await db.livePriceOrder.count({ where: { orderId: o1.id } })) === 1, "방송을 지워도 주문 단가 25,000·특가 기록은 그대로");
}

main()
  .catch((e) => { fail++; console.error("시뮬레이션 오류:", e); })
  .finally(async () => {
    console.log(`\n결과: 통과 ${pass} · 실패 ${fail}`);
    await db.$disconnect();
    process.exit(fail ? 1 : 0);
  });
