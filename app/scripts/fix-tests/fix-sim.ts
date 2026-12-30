// @ts-nocheck — 2026-12-03 라이브·상품·송장·폐쇄몰 수정(A~F) 확인용 시뮬레이션. 로컬 시험 DB 전용.
// 실행(app): KLIVEBOX_DATABASE_URL=…127.0.0.1/<시험DB> SIM_BASE=http://localhost:3100 AUTH_SECRET=… npx tsx --tsconfig tsconfig.json scripts/fix-tests/fix-sim.ts
import "../klivebox-sim-guard.cjs";
import { encode } from "next-auth/jwt";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@/generated/prisma";

const dbUrl = new URL(process.env.KLIVEBOX_DATABASE_URL || "mysql://x/x");
if (!["127.0.0.1", "localhost"].includes(dbUrl.hostname)) throw new Error("로컬 DB 전용");
const BASE = process.env.SIM_BASE!;
const SECRET = process.env.AUTH_SECRET!;
const SVC = process.env.SVC || "klb"; // K 라이브 박스는 브랜드 계정이 꺼져 있다(BRAND_ACCOUNTS_ENABLED=false)
const db = new PrismaClient();
const TAG = "FX" + randomUUID().slice(0, 6);
let pass = 0, fail = 0;
const ok = (c: any, label: string, info?: any) => { if (c) { pass++; console.log("  ✔", label); } else { fail++; console.log("  ✘", label, info === undefined ? "" : JSON.stringify(info).slice(0, 400)); } };
const sec = (t: string) => console.log(`\n[${t}]`);
async function cookieFor(u: any, extra: any = {}) {
  const token = await encode({ token: { sub: u.id, role: u.role, name: u.name, email: u.email, mfaVerified: true, ...extra }, secret: SECRET, salt: "klivebox.session" });
  return `klivebox.session=${token}`;
}
async function call(who: string | null, method: string, path: string, body?: unknown) {
  const r = await fetch(BASE + path, { method, headers: { ...(who ? { cookie: who } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, redirect: "manual" });
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}
const ship = { shippingName: "시험", shippingPhone: "01000000000", shippingAddress: "서울 시험로 1" };

async function main() {
  const mk = (role: string, label: string) => db.user.create({ data: { role, name: `${TAG}-${label}`, email: `${TAG}-${label}@sim.invalid` } });
  const [uAdmin, uA, uB, uBuyer, uBrand, uBrand2, uMid] = await Promise.all([mk("SUPER_ADMIN", "admin"), mk("SELLER", "a"), mk("SELLER", "b"), mk("BUYER", "buyer"), mk("BRAND_ADMIN", "brand"), mk("BRAND_ADMIN", "brand2"), mk("MIDDLE_ADMIN", "mid")]);
  const sellerA = await db.sellerProfile.create({ data: { userId: uA.id, slug: `${TAG}-a`.toLowerCase(), shopName: `${TAG} A샵`, isApproved: true } });
  const sellerB = await db.sellerProfile.create({ data: { userId: uB.id, slug: `${TAG}-b`.toLowerCase(), shopName: `${TAG} B샵`, isApproved: true } });
  await db.buyerProfile.create({ data: { userId: uBuyer.id } });
  const brand = await db.brandProfile.create({ data: { userId: uBrand.id, brandName: `${TAG} 브랜드`, isApproved: true } });
  const brand2 = await db.brandProfile.create({ data: { userId: uBrand2.id, brandName: `${TAG} 브랜드2`, isApproved: true } });
  const mid = await db.middleAdminProfile.create({ data: { userId: uMid.id, name: `${TAG} 파트너`, ...(SVC === "iz" ? { isApproved: true } as any : {}) } }).catch(async () => db.middleAdminProfile.create({ data: { userId: uMid.id, name: `${TAG} 파트너` } }));
  const ADMIN = await cookieFor(uAdmin), A = await cookieFor(uA, { sellerSlug: sellerA.slug }), B = await cookieFor(uB, { sellerSlug: sellerB.slug });
  const BUYER = await cookieFor(uBuyer), BRAND = await cookieFor(uBrand, { brandId: brand.id }), BRAND2 = await cookieFor(uBrand2, { brandId: brand2.id }), MID = await cookieFor(uMid, { middleAdminId: mid.id });
  let r: any;

  sec("A 권한");
  r = await call(ADMIN, "POST", "/api/products/register", { name: `${TAG} 관리자상품`, basePrice: 30000, supplyPrice: 20000, stock: 10, freeShipping: true });
  const ap = r.json?.product; ok(r.status === 200 && ap, "관리자 상품 등록", r.json);
  // 2026-12-17: 본사 상품의 인터넷 최저가가 비어 있어도 방송 특가를 넣을 수 있다(아래 "방송 만들기"가 최저가 없이 통과해야 함).
  if (SVC === "sb") {
    r = await call(BRAND2, "DELETE", `/api/products/${ap.id}`); ok(r.status === 403, "브랜드가 남의 상품 삭제 → 403", r.status);
    r = await call(BRAND, "DELETE", `/api/products/${ap.id}`); ok(r.status === 403, "브랜드가 삭제 시도 → 403(최고관리자만)", r.status);
  }
  r = await call(MID, "GET", `/api/products/${ap.id}`); ok(r.status === 403, "파트너가 남의 상품 원가 조회 → 403", r.status);
  r = await call(ADMIN, "GET", `/api/products/${ap.id}`); ok(r.status === 200, "관리자 조회 200");
  r = await call(ADMIN, "POST", "/api/products/register", { name: `${TAG} 지울상품`, basePrice: 1000, stock: 1 });
  const del = r.json.product; r = await call(ADMIN, "DELETE", `/api/products/${del.id}`);
  ok(r.status === 200 && !(await db.product.findUnique({ where: { id: del.id } })), "주문 없는 상품 최고관리자 삭제", r.json);

  sec("B 입력 검사·옵션 저장");
  r = await call(A, "POST", "/api/products/register", { name: `${TAG} 0원`, basePrice: 0 }); ok(r.status === 400, "0원 등록 400", r.json);
  r = await call(A, "POST", "/api/products/register", { name: "가".repeat(300), basePrice: 1000 }); ok(r.status === 400, "상품명 300자 400", r.json);
  r = await call(A, "POST", "/api/products/register", { name: `${TAG} 음수옵션`, basePrice: 1000, variants: [{ name: "X", price: -500, stock: -7 }] }); ok(r.status === 400, "옵션가 음수 400", r.json);
  r = await call(A, "POST", "/api/products/register", { name: `${TAG} 중복옵션`, basePrice: 1000, variants: [{ name: "X", price: 1000, stock: 1 }, { name: "X", price: 1000, stock: 1 }] }); ok(r.status === 400, "옵션 이름 중복 400", r.json);
  r = await call(A, "POST", "/api/products/register", { name: `${TAG} 남의브랜드`, basePrice: 1000, brandId: brand.id });
  ok(r.status === 200 && (await db.product.findUnique({ where: { id: r.json.product.id } })).brandId === null, "셀러가 남의 brandId 넣어도 무시");
  const og = JSON.stringify([{ groupName: "색상", options: ["빨강", "파랑"] }]);
  r = await call(A, "POST", "/api/products/register", { name: `${TAG} 옵션`, basePrice: 20000, optionGroups: og, variants: [{ name: "S", price: 20000, stock: 3 }, { name: "L", price: 20000, stock: 2 }] });
  const opt = r.json.product; let p = await db.product.findUnique({ where: { id: opt.id }, include: { variants: { orderBy: { sortOrder: "asc" } } } });
  ok(p.optionGroups && JSON.parse(p.optionGroups)[0]?.groupName === "색상", "옵션 그룹(문자열) 저장", p.optionGroups);
  ok(p.totalStock === 5, "총재고 = 옵션 합 5", p.totalStock);
  const [vS, vL] = p.variants;
  // 주문 연결된 옵션 보존 확인용 주문
  r = await call(BUYER, "POST", "/api/orders", { sellerId: sellerA.id, items: [{ productId: opt.id, variantId: vS.id, quantity: 1 }], ...ship });
  ok(r.status < 300, "옵션 주문(S 1개)", r.json);
  r = await call(BUYER, "POST", "/api/orders", { sellerId: sellerA.id, items: [{ productId: opt.id, quantity: 1 }], ...ship });
  ok(r.status === 400 && /옵션을 선택/.test(r.json?.error || ""), "옵션 상품을 옵션 없이 주문 → 400", r.json);
  // 수정 화면에서 S 재고 3(주문 전 값) 그대로 보내고 L 이름 변경 → S는 주문 반영 유지(2), 옵션 id 유지
  r = await call(A, "PUT", `/api/products/${opt.id}`, { name: `${TAG} 옵션`, basePrice: 20000, variants: [{ id: vS.id, name: "S", price: 20000, stock: "3", stockBase: 3 }, { id: vL.id, name: "XL", price: 21000, stock: "4", stockBase: 2 }] });
  ok(r.status === 200, "옵션 상품 수정", r.json);
  p = await db.product.findUnique({ where: { id: opt.id }, include: { variants: true } });
  const nS = p.variants.find((v) => v.id === vS.id), nL = p.variants.find((v) => v.id === vL.id);
  ok(nS && nS.stock === 2, "수정 중 들어온 주문 재고 차감 보존(S 2)", nS?.stock);
  ok(nL && nL.name === "XL" && nL.stock === 4, "옵션 id 유지하며 이름·재고 변경", nL);
  ok(p.optionGroups && JSON.parse(p.optionGroups)[0]?.groupName === "색상", "옵션 그룹 안 보내면 그대로 유지", p.optionGroups);
  r = await call(A, "PUT", `/api/products/${opt.id}`, { name: `${TAG} 옵션`, basePrice: 20000, variants: [{ id: vL.id, name: "XL", price: 21000, stock: "4", stockBase: 4 }] });
  p = await db.product.findUnique({ where: { id: opt.id }, include: { variants: true } });
  const sGone = p.variants.find((v) => v.id === vS.id);
  ok(sGone && sGone.isActive === false, "주문 있는 옵션을 빼면 지우지 않고 숨김", sGone);
  ok(p.totalStock === 4, "총재고 = 남은 옵션 4", p.totalStock);

  sec("C 상품 담기(바로 판매) · 승인 받기 · 판매 중지");
  r = await call(ADMIN, "POST", "/api/products/register", { name: `${TAG} 승인필요`, basePrice: 10000, supplyPrice: 7000, stock: 10, requireSellerApproval: true });
  const req = r.json.product;
  ok((await db.product.findUnique({ where: { id: req.id } })).requireSellerApproval === true, "셀러 판매 승인 받기 저장");
  r = await call(A, "POST", "/api/products/request", { productId: ap.id });
  let sp = await db.sellerShopProduct.findFirst({ where: { sellerId: sellerA.id, productId: ap.id } });
  ok(r.status === 200 && r.json?.autoApproved === true && sp?.isApproved && sp?.isActive, "기본 상품 담기 → 바로 판매", r.json);
  r = await call(A, "POST", "/api/products/request", { productId: req.id });
  let spReq = await db.sellerShopProduct.findFirst({ where: { sellerId: sellerA.id, productId: req.id } });
  ok(r.status === 200 && !r.json?.autoApproved && spReq && !spReq.isApproved, "승인 받기 켠 상품 → 승인 대기", r.json);
  const notes = await db.notification.count({ where: { userId: uAdmin.id, createdAt: { gte: new Date(Date.now() - 60000) } } }).catch(() => -1);
  ok(notes !== 0, "상품 주인(최고관리자)에게 담기 알림", notes);
  r = await call(A, "POST", "/api/live", { action: "create", title: `${TAG} 방송`, productIds: [ap.id, req.id] });
  ok(r.status === 400 && /승인 대기/.test(r.json?.error || ""), "승인 대기 상품으로 방송 만들기 → 이유와 함께 400", r.json);
  r = await call(A, "POST", "/api/live", { action: "create", title: `${TAG} 방송`, productIds: [ap.id, opt.id], livePrices: { [ap.id]: 25000 } });
  const live = r.json?.live; ok(r.status === 200 && live, "방송 만들기", r.json);
  let lsp = await db.liveStreamProduct.findMany({ where: { liveStreamId: live.id }, orderBy: { sortOrder: "asc" } });
  ok(lsp.every((x) => x.isVisible) && lsp.filter((x) => x.isActive).length === 1, "새 방송 상품: 모두 노출 켜짐, 소개 중 1개", lsp.map((x) => [x.isVisible, x.isActive]));
  r = await call(null, "GET", `/api/live?mode=detail&liveId=${live.id}`); ok(r.status === 401, "비로그인 liveId 상세 → 401", r.status);
  r = await call(B, "GET", `/api/live?mode=detail&liveId=${live.id}`); ok(r.status === 403, "다른 셀러 liveId 상세 → 403", r.status);
  r = await call(A, "POST", "/api/live", { action: "create", title: "가".repeat(150) }); ok(r.status === 400, "제목 150자 → 400 안내", r.status);
  r = await call(A, "POST", "/api/live", { action: "create", title: `${TAG} 예비` });
  const spare = r.json?.live;

  sec("C 노출 스위치");
  r = await call(A, "POST", "/api/live", { action: "start", liveId: live.id }); ok(r.status === 200, "방송 시작", r.json);
  if (spare) { r = await call(A, "POST", "/api/live", { action: "start", liveId: spare.id }); ok(r.status === 409, "같은 셀러 두 번째 방송 동시 시작 → 409", r.status); }
  r = await call(A, "POST", "/api/live", { action: "toggle_visible", liveId: live.id, productId: ap.id, visible: false }); ok(r.status === 200, "노출 끄기", r.json);
  r = await call(null, "GET", `/api/live?mode=detail&code=${live.shareCode}`);
  ok(r.status === 200 && !r.json?.live?.products?.some((x) => x.productId === ap.id), "노출 끈 상품은 시청 화면에 없음");
  let row = await db.liveStreamProduct.findFirst({ where: { liveStreamId: live.id, productId: ap.id } });
  ok(row.isVisible === false && Number(row.livePrice) === 25000, "끈 뒤에도 방송 특가 유지", row && [row.isVisible, Number(row.livePrice)]);
  { const b = { sellerId: sellerA.id, items: [{ productId: ap.id, quantity: 1, liveStreamId: live.id, livePrice: 25000 }], ...ship }; const q = await call(BUYER, "POST", "/api/orders", { ...b, quoteOnly: true }); r = await call(BUYER, "POST", "/api/orders", { ...b, expectedQuote: q.json?.quote, attempt: randomUUID() }); }
  ok(r.status !== 200 || Number(r.json?.order?.totalAmount) !== 25000, "노출 끈 상품에 특가 주문 불가(정가 안내 또는 거절)", { s: r.status, t: r.json?.order?.totalAmount, e: r.json?.error });
  r = await call(A, "POST", "/api/live", { action: "switch_product", liveId: live.id, productId: ap.id }); ok(r.status === 400, "노출 끈 상품은 '지금 소개' 불가", r.status);
  r = await call(A, "POST", "/api/live", { action: "update_products", liveId: live.id, productIds: [ap.id, opt.id] });
  row = await db.liveStreamProduct.findFirst({ where: { liveStreamId: live.id, productId: ap.id } });
  ok(r.status === 200 && row.isVisible === false, "상품 다시 저장해도 노출 꺼짐 유지", { s: r.status, v: row?.isVisible, e: r.json?.error });
  r = await call(A, "POST", "/api/live", { action: "toggle_visible", liveId: live.id, productId: ap.id, visible: true });
  r = await call(null, "GET", `/api/live?mode=detail&code=${live.shareCode}`);
  const shown = r.json?.live?.products?.find((x) => x.productId === ap.id);
  ok(shown && Number(shown.livePrice) === 25000 && shown.saleState === "ON", "다시 켜면 특가 그대로 보임·판매 중", shown);
  r = await call(B, "POST", "/api/live", { action: "toggle_visible", liveId: live.id, productId: ap.id, visible: false }); ok(r.status === 403 || r.status === 404, "다른 셀러 스위치 조작 차단", r.status);
  { const b = { sellerId: sellerA.id, items: [{ productId: ap.id, quantity: 1, liveStreamId: live.id, livePrice: 25000 }], ...ship }; const q = await call(BUYER, "POST", "/api/orders", { ...b, quoteOnly: true }); r = await call(BUYER, "POST", "/api/orders", { ...b, expectedQuote: q.json?.quote, attempt: randomUUID() }); }
  ok(r.status < 300 && Number(r.json?.order?.totalAmount) === 25000, "노출 켠 상품 특가 주문", { s: r.status, t: r.json?.order?.totalAmount, e: r.json?.error });
  // 2026-12-17 재점검: 방송을 만든 뒤 본사가 인터넷 최저가를 넣어 몰 회원가가 특가보다 낮아지면 셀러 목록에 "특가 미적용"을 알린다
  const issueOf = async () => (await call(A, "GET", "/api/live")).json?.lives?.find((l) => l.id === live.id)?.products?.find((p) => p.productId === ap.id)?.livePriceIssue;
  ok((await issueOf()) == null, "최저가 없을 때: 특가 정상(알림 없음)");
  await db.mallProductMarketPrice.upsert({ where: { productId: ap.id }, create: { productId: ap.id, coupangPrice: 20000, coupangSource: "MANUAL", naverPrice: 20000, naverSource: "MANUAL" }, update: { coupangPrice: 20000, naverPrice: 20000 } });
  const issue = await issueOf();
  ok(typeof issue === "string" && issue.length > 0, "최저가가 나중에 들어와 회원가 < 특가 → 셀러 목록에 '특가 미적용' 이유", issue);
  { const b = { sellerId: sellerA.id, items: [{ productId: ap.id, quantity: 1, liveStreamId: live.id, livePrice: 25000 }], ...ship }; const q = await call(BUYER, "POST", "/api/orders", { ...b, quoteOnly: true }); r = await call(BUYER, "POST", "/api/orders", { ...b, expectedQuote: q.json?.quote, attempt: randomUUID() }); }
  ok(!(r.status < 300 && Number(r.json?.order?.totalAmount) === 25000), "그때 특가 주문은 안 됨(정가 안내 또는 거절)", { s: r.status, t: r.json?.order?.totalAmount });
  await db.mallProductMarketPrice.deleteMany({ where: { productId: ap.id } });

  sec("C 채팅·쿠폰");
  r = await call(BUYER, "POST", "/api/live", { action: "chat", liveId: live.id, message: "   " }); ok(r.status === 400, "빈 채팅 400");
  r = await call(BUYER, "POST", "/api/live", { action: "chat", liveId: live.id, message: "가".repeat(301) }); ok(r.status === 400, "301자 채팅 400");
  r = await call(BUYER, "POST", "/api/live", { action: "chat", liveId: live.id, message: "안녕" }); ok(r.status === 200, "정상 채팅");
  r = await call(A, "POST", `/api/seller/live/${live.id}/coupon`, { code: `${TAG}C1`, discountType: "AMOUNT", discountValue: "1000", validDays: "7", maxCount: "5" });
  const cp = r.json?.coupon; ok(r.status === 200 && cp, "쿠폰 추가", r.json);
  r = await call(A, "POST", "/api/live", { action: "create", title: `${TAG} 중복쿠폰`, coupon: { code: `${TAG}C1`, discountType: "AMOUNT", discountValue: "1000", validDays: "7" } });
  ok(r.status === 409 && !(await db.liveStream.findFirst({ where: { title: `${TAG} 중복쿠폰` } })), "쿠폰 코드 중복 → 409, 방송도 안 만들어짐", r.status);
  r = await call(A, "PATCH", `/api/seller/live/${live.id}/coupon`, { couponId: cp.id, action: "edit", code: `${TAG}C1`, discountType: "AMOUNT", discountValue: "2000", validDays: "7", maxCount: "10" }); ok(r.status === 200, "받은 사람 없는 쿠폰 고치기", r.json);
  r = await call(BUYER, "POST", "/api/live", { action: "claim_coupon", couponId: cp.id }); ok(r.status === 200, "쿠폰 받기", r.json);
  r = await call(A, "DELETE", `/api/seller/live/${live.id}/coupon?couponId=${cp.id}`); ok(r.status === 409 || r.status === 400, "받은 사람 있는 쿠폰 삭제 차단", r.status);
  r = await call(A, "PATCH", `/api/seller/live/${live.id}/coupon`, { couponId: cp.id, action: "close" }); ok(r.status === 200, "쿠폰 받기 종료", r.json);
  const u2 = await mk("BUYER", "buyer2"); await db.buyerProfile.create({ data: { userId: u2.id } });
  r = await call(await cookieFor(u2), "POST", "/api/live", { action: "claim_coupon", couponId: cp.id }); ok(r.status >= 400, "종료한 쿠폰 더 받기 불가", r.status);

  sec("C 판매 중지·종료");
  r = await call(ADMIN, "POST", "/api/seller-products/review", { shopProductId: sp.id, action: "reject", rejectionReason: "상품 주인이 판매를 중지했어요" }); ok(r.status === 200, "상품 주인 판매 중지", r.json);
  { const b = { sellerId: sellerA.id, items: [{ productId: ap.id, quantity: 1, liveStreamId: live.id, livePrice: 25000 }], ...ship }; const q = await call(BUYER, "POST", "/api/orders", { ...b, quoteOnly: true }); r = await call(BUYER, "POST", "/api/orders", { ...b, expectedQuote: q.json?.quote, attempt: randomUUID() }); }
  ok(r.status >= 400, "판매 중지 뒤 방송 주문 차단", { s: r.status, e: r.json?.error });
  r = await call(A, "POST", "/api/live", { action: "end", liveId: live.id }); ok(r.status === 200, "방송 종료");
  const ended = await db.liveStream.findUnique({ where: { id: live.id } });
  ok(!ended.isVodSaved || ended.vodUrl, "다시보기 없으면 VOD 표시 안 함", [ended.isVodSaved, ended.vodUrl]);
  r = await call(A, "POST", "/api/live", { action: "start", liveId: live.id }); ok(r.status === 400, "끝난 방송 재시작 차단", r.status);
  r = await call(A, "POST", "/api/live", { action: "end", liveId: live.id }); ok(r.status === 409, "두 번 종료 차단(409)", r.status);
  r = await call(A, "POST", "/api/live", { action: "delete", liveId: live.id }); ok(r.status === 400 || r.status === 409, "받은 쿠폰이 아직 유효하면 방송 삭제 차단", { s: r.status, e: r.json?.error });

  sec("D 송장 택배사 코드");
  const { findCourier } = await import("@/lib/courier");
  ok(findCourier("CJ대한통운")?.code === "CJ" || findCourier("CJ대한통운")?.code, "택배사 이름으로도 코드 찾기", findCourier("CJ대한통운"));

  sec("F 폐쇄몰에도 올리기");
  r = await call(MID, "GET", "/api/products/mall-link"); ok(r.json?.allowed === false, "파트너는 폐쇄몰 칸 없음", r.json);
  r = await call(A, "GET", "/api/products/mall-link"); ok(r.json?.allowed === false, "셀러는 폐쇄몰 칸 없음", r.json);
  r = await call(BRAND, "GET", "/api/products/mall-link"); ok(r.json?.allowed === (SVC === "sb"), `브랜드 폐쇄몰 칸 = ${SVC === "sb" ? "있음" : "없음"}`, r.json);
  r = await call(ADMIN, "GET", "/api/products/mall-link"); ok(r.json?.allowed === true, "최고관리자 폐쇄몰 칸 있음");
  r = await call(ADMIN, "POST", "/api/products/register", { name: `${TAG} 몰상품`, basePrice: 30000, supplyPrice: 18000, stock: 0, freeShipping: true,
    variants: [{ name: "S", price: 30000, stock: 3 }, { name: "M", price: 32000, stock: 1 }],
    mall: { enabled: true, listPrice: 40000, supplyPrice: 50000, shippingFee: 3000 } });
  ok(r.status === 400 && !(await db.product.findFirst({ where: { name: `${TAG} 몰상품` } })), "공급가>정상가면 상품도 저장 안 함", r.json);
  r = await call(ADMIN, "POST", "/api/products/register", { name: `${TAG} 몰상품`, basePrice: 30000, supplyPrice: 18000, freeShipping: true,
    variants: [{ name: "S", price: 30000, stock: 3 }, { name: "M", price: 32000, stock: 1 }],
    mall: { enabled: true, listPrice: 40000, supplyPrice: 20000, shippingFee: 3000, livePrice: 25000 } });
  const mp0 = r.json?.product; ok(r.status === 200 && !r.json?.mallError, "관리자 등록 + 폐쇄몰 올리기", r.json);
  let mall = await db.mallProduct.findUnique({ where: { linkedProductId: mp0.id } });
  ok(mall && Number(mall.listPrice) === 40000 && Number(mall.supplyPrice) === 20000 && Number(mall.shippingFee) === 3000 && mall.isActive, "폐쇄몰 가격 따로 저장·바로 진열", mall && [Number(mall.listPrice), Number(mall.supplyPrice), Number(mall.shippingFee), mall.isActive]);
  ok(mall.stock === null && JSON.parse(mall.options || "[]").length > 0, "재고는 상품과 같이 씀(stock null)·옵션 따라감", mall.options);
  r = await call(ADMIN, "PUT", `/api/products/${mp0.id}`, { name: `${TAG} 몰상품2`, basePrice: 31000, supplyPrice: 18000, variants: [{ name: "S", price: 31000, stock: "3" }, { name: "M", price: 33000, stock: "1" }] });
  mall = await db.mallProduct.findUnique({ where: { linkedProductId: mp0.id } });
  ok(r.status === 200 && mall.name === `${TAG} 몰상품2` && Number(mall.listPrice) === 40000, "상품 이름 바꾸면 따라가고, 폐쇄몰 가격은 그대로", [mall.name, Number(mall.listPrice)]);
  // 주문에는 회원가 계산에 쓰는 인터넷 최저가가 필요하다. 상품 옵션 재고를 검사할 가격을 준비한다.
  await db.mallProductMarketPrice.create({ data: { productId: mall.id, coupangPrice: 40000, coupangSource: "MANUAL" } });
  // 재고 같이 쓰기
  const mUser = await mk("BUYER", "mall"); await db.mallMember.create({ data: { userId: mUser.id, entryType: "SELLER", captainSellerId: sellerA.id, inviteCode: TAG + "M" } });
  const optLabel = (JSON.parse(mall.options)[0]?.values || [])[0]?.label || "S";
  let placeOrder: any = null, cancelOrder: any = null;
  try { ({ placeOrder, cancelOrder } = await import("@/lib/mall/core")); } catch {}
  if (!placeOrder) {
    // K 라이브 박스는 몰 주문 모듈을 스크립트에서 바로 못 부르므로 같은 재고 함수로 확인
    const ls = await import("@/lib/mall/linkedStock");
    placeOrder = async (_db: any, inp: any) => {
      const prob = await db.$transaction((tx) => ls.reserveLinkedStockInTx(tx, { name: mall.name, linkedProductId: mp0.id }, inp.items.map((i: any) => ({ optionLabel: i.optionLabel, quantity: i.quantity }))));
      if (prob) throw new Error(prob);
      return { id: "direct", items: inp.items };
    };
    cancelOrder = async () => db.$transaction((tx) => ls.releaseLinkedStockInTx(tx, mp0.id, [{ optionLabel: optLabel, quantity: 2 }]));
  }
  let mo: any = null;
  try { mo = await placeOrder(db, { userId: mUser.id, items: [{ productId: mall.id, quantity: 2, optionLabel: optLabel }], address: { receiverName: "a", receiverPhone: "01000000000", zipCode: "1", address1: "a" } }); } catch (e) { mo = { err: e.message }; }
  let vv = await db.productVariant.findFirst({ where: { productId: mp0.id, name: "S" } });
  ok(mo?.id && vv.stock === 1, "폐쇄몰 주문 → 상품 옵션 재고 차감(3→1)", { mo: mo?.err ?? mo?.id, stock: vv.stock, optLabel });
  let mo2: any = null;
  try { mo2 = await placeOrder(db, { userId: mUser.id, items: [{ productId: mall.id, quantity: 2, optionLabel: optLabel }], address: { receiverName: "a", receiverPhone: "01000000000", zipCode: "1", address1: "a" } }); } catch (e) { mo2 = { err: e.message }; }
  ok(mo2?.err, "남은 재고보다 많이 주문 → 거절", mo2);
  if (mo?.id) { await cancelOrder(db, mo.id, { reason: "시험" }); vv = await db.productVariant.findFirst({ where: { productId: mp0.id, name: "S" } }); ok(vv.stock === 3, "폐쇄몰 주문 취소 → 재고 되돌림(3)", vv.stock); }
  r = await call(ADMIN, "PUT", `/api/products/${mp0.id}`, { name: `${TAG} 몰상품2`, basePrice: 31000, supplyPrice: 18000, mall: { enabled: false } });
  // 2026-12-17 구영 님 결정: 본사 상품도 "폐쇄몰에도 올리기"를 끄면 K 브랜드몰에서 내려가고, 다시 저장해도 꺼진 채로 남는다.
  mall = await db.mallProduct.findUnique({ where: { linkedProductId: mp0.id } }); ok(mall.isActive === false, "본사 상품 폐쇄몰 끄기 → 진열 내림", mall.isActive);
  r = await call(ADMIN, "PUT", `/api/products/${mp0.id}`, { name: `${TAG} 몰상품2`, basePrice: 31000, supplyPrice: 18000 });
  mall = await db.mallProduct.findUnique({ where: { linkedProductId: mp0.id } }); ok(r.status === 200 && mall.isActive === false, "끈 뒤 다른 내용만 저장해도 계속 내림", { s: r.status, a: mall.isActive });
  r = await call(ADMIN, "PUT", `/api/products/${mp0.id}`, { name: `${TAG} 몰상품2`, basePrice: 31000, supplyPrice: 18000, mall: { enabled: true, listPrice: Number(mall.listPrice), supplyPrice: Number(mall.supplyPrice), shippingFee: Number(mall.shippingFee) } });
  mall = await db.mallProduct.findUnique({ where: { linkedProductId: mp0.id } }); ok(r.status === 200 && mall.isActive === true, "다시 켜면 진열", { s: r.status, e: r.json?.error, a: mall.isActive });
  // 2026-12-17 재점검: 상품 관리에서 판매 중지·숨기면 K 브랜드몰에서도 내리고, 다시 판매하면 올린다
  r = await call(ADMIN, "POST", "/api/products/manage", { productId: mp0.id, action: "stopSale" });
  mall = await db.mallProduct.findUnique({ where: { linkedProductId: mp0.id } }); ok(r.status === 200 && mall.isActive === false, "본사 상품 판매 중지 → K 브랜드몰에서도 내림", { s: r.status, a: mall.isActive });
  r = await call(ADMIN, "POST", "/api/products/manage", { productId: mp0.id, action: "startSale" });
  mall = await db.mallProduct.findUnique({ where: { linkedProductId: mp0.id } }); ok(r.status === 200 && mall.isActive === true, "다시 판매 시작 → K 브랜드몰 다시 진열", { s: r.status, a: mall.isActive });
  r = await call(ADMIN, "POST", "/api/products/manage", { productId: mp0.id, action: "hide" });
  mall = await db.mallProduct.findUnique({ where: { linkedProductId: mp0.id } }); ok(r.status === 200 && mall.isActive === false, "숨기기 → K 브랜드몰에서도 내림", { s: r.status, a: mall.isActive });
  r = await call(ADMIN, "POST", "/api/products/manage", { productId: mp0.id, action: "show" });
  mall = await db.mallProduct.findUnique({ where: { linkedProductId: mp0.id } }); ok(r.status === 200 && mall.isActive === true, "다시 공개 → 다시 진열", { s: r.status, a: mall.isActive });
  // 2026-12-17 재점검: K 브랜드몰 관리에서 본사 상품 진열을 직접 끄고 켜도 상품 저장 때 되돌아가지 않아야 한다
  r = await call(ADMIN, "PATCH", "/api/admin/mall/products", { id: mall.id, quick: true, isActive: false });
  r = await call(ADMIN, "PUT", `/api/products/${mp0.id}`, { name: `${TAG} 몰상품2`, basePrice: 31000, supplyPrice: 18000 });
  mall = await db.mallProduct.findUnique({ where: { linkedProductId: mp0.id } }); ok(r.status === 200 && mall.isActive === false, "몰 관리에서 내린 본사 상품 → 상품 저장 뒤에도 내림 유지", { s: r.status, a: mall.isActive });
  r = await call(ADMIN, "PATCH", "/api/admin/mall/products", { id: mall.id, quick: true, isActive: true });
  r = await call(ADMIN, "PUT", `/api/products/${mp0.id}`, { name: `${TAG} 몰상품2`, basePrice: 31000, supplyPrice: 18000 });
  mall = await db.mallProduct.findUnique({ where: { linkedProductId: mp0.id } }); ok(r.status === 200 && mall.isActive === true, "몰 관리에서 다시 올린 본사 상품 → 상품 저장 뒤에도 진열 유지", { s: r.status, a: mall.isActive });
  if (SVC === "sb") {
    r = await call(BRAND, "POST", "/api/products/register", { name: `${TAG} 브랜드몰`, basePrice: 20000, supplyPrice: 20000, stock: 5, mall: { enabled: true, listPrice: 30000, supplyPrice: 15000, shippingFee: 0 } });
    const bp = r.json?.product; let bm = bp && await db.mallProduct.findUnique({ where: { linkedProductId: bp.id } });
    ok(r.status === 200 && bm && bm.isActive === false, "브랜드 등록 → 폐쇄몰 상품은 승인 전 미진열", { s: r.status, e: r.json, a: bm?.isActive });
    if (bp) {
      r = await call(ADMIN, "POST", "/api/admin/products/approve", { action: "approve_product", productId: bp.id });
      bm = await db.mallProduct.findUnique({ where: { linkedProductId: bp.id } });
      ok(bm?.isActive === true, "최고관리자 상품 승인 → 폐쇄몰 진열", bm?.isActive);
      const link = await db.mallProductBrand.findUnique({ where: { productId: bm.id } }).catch(() => null);
      ok(link?.brandUserId === uBrand.id, "폐쇄몰 상품이 그 브랜드에 연결", link);
      r = await call(BRAND2, "GET", `/api/products/mall-link?productId=${bp.id}`); ok(r.status === 403, "다른 브랜드가 연결 정보 조회 → 403", r.status);
    }
  } else {
    r = await call(BRAND, "POST", "/api/products/register", { name: `${TAG} 브랜드몰`, basePrice: 20000, supplyPrice: 20000, stock: 5, mall: { enabled: true, listPrice: 30000, supplyPrice: 15000 } });
    ok(!r.json?.product || !(await db.mallProduct.findUnique({ where: { linkedProductId: r.json.product.id } })), "K 라이브 박스: 관리자 외에는 폐쇄몰 연결 안 됨", r.status);
  }

  sec("G 패키지 주문 수량·재고(2026-12-17 재점검)");
  const pkg = await db.packageProduct.create({ data: { name: `${TAG} 패키지`, packagePrice: 10000, stock: 2, status: "APPROVED", creatorId: uAdmin.id, creatorRole: "SUPER_ADMIN" } });
  const pk = (quantity: unknown) => call(BUYER, "POST", "/api/package-orders", { packageId: pkg.id, quantity, buyerName: "a", buyerPhone: "01000000000", buyerAddress: "a" });
  r = await pk(-3); ok(r.status === 400, "음수 수량 → 거절", r.status);
  r = await pk(1.5); ok(r.status === 400, "소수 수량 → 거절", r.status);
  const two = await Promise.all([pk(2), pk(2)]);
  const left = await db.packageProduct.findUnique({ where: { id: pkg.id } });
  ok(two.filter((x) => x.status === 201).length === 1 && left.stock === 0, "마지막 재고 동시 주문 → 한 건만 접수, 재고 0", { s: two.map((x) => x.status), stock: left.stock });

  console.log(`\n결과: 통과 ${pass} · 실패 ${fail}`);
}
main().catch((e) => { console.error(e); fail++; }).finally(async () => { await db.$disconnect(); process.exit(fail ? 1 : 0); });
