// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외).
// 2026-12-31 네 번째 전체 점검 수정분: 공휴일·한국 날짜, 세무 집계(환불), 주문 200건이 넘을 때의 주문 관리 화면을
// 실제 Next 서버(HTTP)와 로컬 DB로 확인한다. 실행(app 폴더):
//   node --env-file=.env --require=./scripts/mall-tests/react-cache-for-sim.cjs --import tsx scripts/fix-tests/audit-1231d-sim.ts
import "../klivebox-sim-guard.cjs";
import { encode } from "next-auth/jwt";
import { randomUUID } from "node:crypto";
import * as XLSX from "xlsx";
import { PrismaClient } from "@/generated/prisma";
import { getKoreanHolidays } from "@/lib/businessDays";
import { dDayNumber, getCancelEvents, getSellerPeriodAggregates, nextOccurrence, TAX_CALENDAR_EVENTS } from "@/lib/taxAdmin";
import { BRAND_ACCOUNTS_ENABLED } from "@/lib/accountLabels";
import { kstDayRange, kstYm, kstYmd } from "@/lib/kstDate";

const BASE = process.env.SIM_BASE || "http://127.0.0.1:3099";
const db = new PrismaClient();
const TAG = "a31d" + randomUUID().slice(0, 8);
let pass = 0, fail = 0;
const eq = (actual: unknown, expected: unknown, label: string) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { pass++; console.log("  ✔", label); }
  else { fail++; console.log("  ✘", label, "나온 값", JSON.stringify(actual)?.slice(0, 300), "기대", JSON.stringify(expected)); }
};
const makeUser = (role, key) => db.user.create({ data: { email: `${TAG}-${key}@sim.test`, name: `${TAG}-${key}`, role, isActive: true } });
const login = async (id, role) => `klivebox.session=${await encode({ token: { sub: id, role, name: TAG, email: `${id}@sim.test`, mfaVerified: true }, secret: process.env.AUTH_SECRET || "", salt: "klivebox.session" })}`;
const get = async (cookie, path) => { const r = await fetch(BASE + path, { headers: { cookie }, redirect: "manual" }); return { status: r.status, body: Buffer.from(await r.arrayBuffer()) }; };
const at = (ymd, time = "12:00:00") => new Date(`${ymd}T${time}+09:00`);
const agg = async (sellerId, from, to) => {
  const r = (await getSellerPeriodAggregates(db, { ...kstDayRange(from, to), sellerId })).get(sellerId);
  return r ? [r.totalPaid, r.cancelAmount, r.confirmedAmount] : null;
};

async function main() {
  console.log("[1] 공휴일·한국 날짜");
  const off = (y) => [...getKoreanHolidays(y)].map((d) => d.slice(5));
  eq(["05-01", "06-03", "07-17"].every((d) => off(2026).includes(d)), true, "2026 노동절·지방선거·제헌절");
  eq(off(2026).includes("09-28"), false, "2026 추석 토요일에는 대체공휴일 없음");
  eq(["02-09", "05-03", "07-19", "08-16", "10-04", "10-11", "12-27"].every((d) => off(2027).includes(d)), true, "2027 대체공휴일 7일");
  eq(off(2027).includes("02-10"), false, "2027 설날 대체공휴일은 하루만");
  eq(off(2025).includes("07-17"), false, "2025 제헌절은 평일");
  eq([kstYmd(new Date("2026-12-31T15:30:00Z")), kstYm(new Date("2026-12-31T14:59:00Z"))], ["2027-01-01", "2026-12"], "한국 날짜 경계");
  const range = kstDayRange("2026-12-01", "2026-12-31");
  eq([range.start.toISOString(), range.end.toISOString()], ["2026-11-30T15:00:00.000Z", "2026-12-31T15:00:00.000Z"], "12월 기간은 12/1 0시~12/31 끝까지");
  const monthly = TAX_CALENDAR_EVENTS.find((e) => e.recur === "MONTHLY_10");
  const tenth = new Date(2026, 11, 10, 15, 0);
  eq(dDayNumber(nextOccurrence(monthly, tenth).due, tenth), 0, "마감일 당일은 D-Day");

  const [admin, su, mu, bu, buyer] = await Promise.all([makeUser("SUPER_ADMIN", "admin"), makeUser("SELLER", "s"), makeUser("MIDDLE_ADMIN", "m"), makeUser("BRAND_ADMIN", "b"), makeUser("BUYER", "buyer")]);
  const mid = await db.middleAdminProfile.create({ data: { userId: mu.id, name: TAG, isApproved: true } });
  const seller = await db.sellerProfile.create({ data: { userId: su.id, shopName: TAG, slug: TAG, isApproved: true, middleAdminId: mid.id, commissionRate: 5 } });
  const brand = await db.brandProfile.create({ data: { userId: bu.id, brandName: TAG } });
  const category = await db.category.create({ data: { name: TAG, slug: TAG } });
  const product = await db.product.create({ data: { name: `${TAG} 상품`, slug: TAG, brandId: brand.id, categoryId: category.id, basePrice: 1000, supplyPrice: 700, isApproved: true } });
  const adminCookie = await login(admin.id, "SUPER_ADMIN");
  const order = (n, extra) => ({
    id: `${TAG}-${n}`, orderNumber: `${TAG}-${n}`, userId: buyer.id, sellerId: seller.id, status: "DELIVERED", paymentStatus: "COMPLETED", deliveryStatus: "DELIVERED",
    totalAmount: 1000, finalAmount: 1000, shippingName: "받는이", shippingPhone: "010-1234-5678", shippingAddress: "서울", pgTid: `t-${TAG}-${n}`, ...extra,
  });

  console.log("[2] 세무 집계: 결제한 달과 환불한 달");
  const social = (extra) => ({ sellerId: seller.id, title: "주문서", name: "받는이", phone: "010-1234-5678", address: "서울", orderType: "CARD", ...extra });
  await db.order.createMany({ data: [
    order("t1", { finalAmount: 100000, paidAt: at("2025-10-05"), createdAt: at("2025-10-05") }),
    // 10월 결제 → 11월 전액 환불
    order("t2", { finalAmount: 30000, paidAt: at("2025-10-06"), createdAt: at("2025-10-06"), status: "REFUNDED", paymentStatus: "REFUNDED", cancelApprovedAt: at("2025-11-02"), refundedAt: at("2025-11-02"), cancelledAt: at("2025-11-02") }),
    // 10월에 5천원, 11월에 3천원 나눠 부분취소
    order("t3", { finalAmount: 20000, paidAt: at("2025-10-07"), createdAt: at("2025-10-07"), partialCancelAmount: 8000, refundedAt: at("2025-11-03"),
      pgAuthData: JSON.stringify({ cancels: [{ at: at("2025-10-20").toISOString(), ccAmt: 5000 }, { at: at("2025-11-03").toISOString(), ccAmt: 3000 }] }) }),
    // 말일 밤 결제
    order("t4", { finalAmount: 7000, paidAt: at("2025-10-31", "23:30:00"), createdAt: at("2025-10-31") }),
  ] });
  const partialForm = await db.socialOrder.create({ data: social({ amount: 40000, paymentStatus: "REFUNDED", status: "CANCELLED", paidAt: at("2025-10-08"), cancelStatus: "COMPLETED", cancelledAt: at("2025-10-25"), cancelAmount: 30000, partialCancelledAmount: 10000 }) });
  await db.partialCancelRequest.create({ data: { socialOrderId: partialForm.id, sellerId: seller.id, amount: 10000, reason: "x", status: "APPROVED", requestedBy: su.id, processedAt: at("2025-10-15") } });
  await db.socialOrder.create({ data: social({ orderType: "ACCOUNT", amount: 55000, paymentStatus: "CANCELLED", status: "CANCELLED", cancelStatus: "COMPLETED", cancelledAt: at("2025-10-26"), cancelAmount: 55000 }) });
  eq(await agg(seller.id, "2025-10-01", "2025-10-31"), [197000, 45000, 152000], "10월: 결제 197,000 − 환불 45,000 (돈 안 낸 취소 주문서는 제외)");
  eq(await agg(seller.id, "2025-11-01", "2025-11-30"), [0, 33000, 0], "11월: 환불 33,000만");
  eq((await getCancelEvents(db, { ...kstDayRange("2025-10-01", "2025-11-30"), sellerId: seller.id })).map((e) => e.amount).sort((a, b) => a - b), [3000, 5000, 10000, 30000, 30000], "환불 내역 5건(전액 환불 포함)");
  const r = kstDayRange("2025-10-01", "2025-10-31");
  const q = new URLSearchParams({ start: r.start.toISOString(), end: r.end.toISOString() });
  const api = JSON.parse((await get(adminCookie, `/api/admin/tax/settlements?${q}&sellerId=${seller.id}`)).body.toString());
  eq([api.rows[0].confirmedAmount, api.detail.orders.length, api.detail.orders.find((o) => o.label.endsWith("t2")).cancelled], [152000, 4, 30000], "정산 명세서에 전액 환불 주문도 표시");
  const file = await get(adminCookie, `/api/admin/tax/export?type=settlement-all&${q}`);
  eq([file.status, XLSX.utils.sheet_to_json(XLSX.read(file.body).Sheets["전체 셀러 정산 집계"]).find((x) => x["셀러명"] === TAG)?.["취소/환불"]], [200, 45000], "정산 집계 엑셀");
  eq((await get(adminCookie, "/api/admin/tax/export?type=settlement-all&start=x&end=y")).status, 400, "잘못된 기간은 안내");
  eq((await get(adminCookie, "/api/admin/tax/export?type=accountant-packet&year=2025&quarter=4")).status, 200, "세무기장 자료 묶음");

  console.log("[3] 주문이 많을 때 주문 관리");
  const base = Date.now() - 86400_000;
  await db.order.createMany({ data: Array.from({ length: 260 }, (_, i) => order(`n${String(i).padStart(3, "0")}`, {
    createdAt: new Date(base - i * 60_000), paidAt: new Date(base - i * 60_000),
    ...(i === 250 ? { status: "PAID", deliveryStatus: "PAYMENT_COMPLETED" } : {}),
    ...(i === 251 ? { status: "PAID", cancelStatus: "REQUESTED", cancelRequestedAt: new Date() } : {}),
  })) });
  const nums = [...await db.order.findMany({ where: { orderNumber: { startsWith: `${TAG}-n` } }, select: { id: true } })];
  await db.orderItem.createMany({ data: nums.map((o) => ({ orderId: o.id, productId: product.id, productName: product.name, quantity: 1, price: 1000, totalPrice: 1000, supplyPriceSnap: 700 })) });
  // 새 주문 260건이 전체에서 가장 최근이 되도록 다른 시험 자료보다 위에 있는지와 상관없이 파트너·브랜드 화면으로 확인한다
  const partner = await login(mu.id, "MIDDLE_ADMIN"), brandCookie = await login(bu.id, "BRAND_ADMIN");
  const has = (html, n) => html.includes(`${TAG}-${n}`);
  for (const [name, cookie, path] of [["파트너", partner, "/middle/orders"], ["브랜드", brandCookie, "/brand/orders"], ["본사", adminCookie, "/admin/orders"]]) {
    const open = name === "브랜드" && !BRAND_ACCOUNTS_ENABLED ? 307 : 200; // 브랜드 계정 기능이 꺼져 있으면 대문으로 보낸다
    const first = await get(cookie, path); const html = first.body.toString();
    eq([first.status, has(html, "n249"), has(html, "n250"), has(html, "n251")], [open, false, true, true], `${name}: 발송 전·취소 요청 주문은 오래돼도 보임`);
    eq(has((await get(cookie, `${path}?q=${TAG}-n255`)).body.toString(), "n255"), true, `${name}: 전체 주문에서 주문번호 찾기`);
    const day = kstYmd(at("2025-10-05"));
    if (name !== "브랜드") eq(has((await get(cookie, `${path}?q=${TAG}&from=${day}&to=${day}`)).body.toString(), "t1"), true, `${name}: 지난 날짜로 찾기`);
    eq(has((await get(cookie, `${path}?n=400&q=${TAG}`)).body.toString(), "n259"), true, `${name}: 더 불러오기`);
    eq((await get(cookie, `${path}?q=a&q=b&from=zzz&n=-5`)).status, open, `${name}: 이상한 주소도 열림`);
  }
  const sales = (html) => html.replace(/\\"/g, '"').match(/"salesSummary":\{[^}]*\}/)?.[0];
  eq(JSON.parse(`{${sales((await get(partner, "/middle/orders")).body.toString())}}`).salesSummary.totalAll, 260000 + 100000 + 12000 + 7000, "파트너: 매출은 불러온 200건이 아니라 전체 기준");
  eq(JSON.parse(`{${sales((await get(brandCookie, "/brand/orders")).body.toString())}}`).salesSummary.totalAll, 260 * 700, "브랜드: 매출은 전체 공급가 기준");

  console.log("[4] 구매자 화면의 개수·운송장·리뷰");
  const buyerCookie = await login(buyer.id, "BUYER");
  await db.order.create({ data: order("ship", { status: "SHIPPING", deliveryStatus: "SHIPPING", createdAt: new Date(), paidAt: new Date(), deliveryTracking: "987654321012", deliveryCourier: "CJ대한통운" }) });
  await db.orderItem.createMany({ data: Array.from({ length: 5 }, (_, i) => ({ orderId: `${TAG}-ship`, productId: product.id, productName: `${TAG} 품목${i}`, quantity: 1, price: 200, totalPrice: 200 })) });
  const mine = (await get(buyerCookie, `/shop/${TAG}/orders?tab=orders`)).body.toString().replace(/<!-- -->/g, "");
  const total = await db.order.count({ where: { userId: buyer.id, sellerId: seller.id } });
  eq([mine.includes("987654321012"), mine.includes(`>${total}</span>`), mine.includes("더 보기")], [true, true, true], "셀러샵 주문 내역: 운송장 번호·전체 개수·더 보기");
  eq((await get(buyerCookie, "/my/shipping")).body.toString().replace(/<!-- -->/g, "").includes("외 4건"), true, "배송 조회: 상품 5개면 '외 4건'");
  await db.user.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ id: `${TAG}-r${i}`, email: `${TAG}-r${i}@sim.test`, name: "리뷰", role: "BUYER" as const })) });
  await db.review.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ userId: `${TAG}-r${i}`, productId: product.id, rating: i < 30 ? 1 : 5, content: "좋아요", createdAt: new Date(base + i * 1000) })) });
  const detail = JSON.parse((await get(buyerCookie, `/api/products/public-detail?id=${product.id}`)).body.toString());
  eq([detail.reviewCount, detail.avgRating], [60, 3], "상품 정보: 리뷰 60개·평점 3.0");
  const page = (await get(buyerCookie, `/products/${product.id}`)).body.toString().replace(/<!-- -->/g, "");
  eq([/리뷰 ?\(?60/.test(page), page.includes("최근 리뷰 50개")], [true, true], "상품 상세: 전체 리뷰 개수와 최근 50개 안내");

  await db.partialCancelRequest.deleteMany({ where: { sellerId: seller.id } });
  await db.socialOrder.deleteMany({ where: { sellerId: seller.id } });
  await db.order.deleteMany({ where: { sellerId: seller.id } });
  await db.product.delete({ where: { id: product.id } });
  await db.category.delete({ where: { id: category.id } });
  await db.brandProfile.delete({ where: { id: brand.id } });
  await db.sellerProfile.delete({ where: { id: seller.id } });
  await db.middleAdminProfile.delete({ where: { id: mid.id } });
  await db.user.deleteMany({ where: { email: { startsWith: TAG } } });
  console.log(`통과 ${pass} / 실패 ${fail}`);
  process.exitCode = fail ? 1 : 0;
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());
