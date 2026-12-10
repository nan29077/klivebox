// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외). 실행 방법은 docs/MALL.md 참고.
// 폐쇄몰 E2E: 실제 Next 서버(로컬 DB) + HTTP 요청으로 관리자·셀러·크루 흐름 전체 확인
import { encode } from "next-auth/jwt";
import * as XLSX from "xlsx";
import fs from "fs";
const ids = JSON.parse(fs.readFileSync(process.env.MALL_E2E_IDS || "scripts/mall-tests/mall-e2e-ids.json", "utf8"));

const BASE = "http://localhost:3100";
const SECRET = "e2e-local-secret-0123456789abcdef0123456789abcdef";
let pass = 0, fail = 0;
const ok = (c: boolean, label: string, d?: unknown) => { if (c) { pass++; console.log("  ✔", label); } else { fail++; console.log("  ✘", label, typeof d === "string" ? d.slice(0, 300) : JSON.stringify(d)?.slice(0, 400)); } };

async function cookieFor(sub: string, role: string, name: string, email: string) {
  const token = await encode({ token: { sub, role, name, email, mfaVerified: true, sellerSlug: role === "SELLER" ? "e2e-captain" : null }, secret: SECRET, salt: "authjs.session-token" });
  return `authjs.session-token=${token}`;
}
type Who = string | null;
async function call(who: Who, method: string, path: string, body?: unknown) {
  const r = await fetch(BASE + path, { method, headers: { ...(who ? { cookie: who } : {}), ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}) }, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined, redirect: "manual" });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}

async function main() {
  const ADMIN = await cookieFor(ids.admin, "SUPER_ADMIN", "관리자", "admin@e2e.local");
  const SELLER = await cookieFor(ids.seller, "SELLER", "캡틴", "seller@e2e.local");
  const A = await cookieFor(ids.a, "BUYER", "크루A", "a@e2e.local");
  const B = await cookieFor(ids.b, "BUYER", "크루B", "b@e2e.local");
  const C = await cookieFor(ids.c, "BUYER", "일반C", "c@e2e.local");

  console.log("\n[권한]");
  ok((await call(A, "GET", "/api/admin/mall/rates")).status === 403, "구매자는 관리자 API 403");
  ok((await call(null, "GET", "/api/admin/mall/orders")).status === 403, "비로그인 관리자 API 403");
  ok((await call(A, "GET", "/api/seller/mall/codes")).status === 403, "구매자는 셀러 코드 API 403");
  ok((await call(null, "POST", "/api/mall/join", { code: "X" })).status === 401, "비로그인 가입 401");

  console.log("\n[관리자 설정]");
  const rates = await call(ADMIN, "GET", "/api/admin/mall/rates");
  ok(rates.json?.rates?.captainDiscountRate === 10 && rates.json.rates.captainCommissionRate === 10 && rates.json.rates.crewDiscountRate === 10 && rates.json.rates.crewPointRate === 5 && rates.json.rates.sellerSelfDiscountRate === 10, "초기 비율: 셀러 단계 10%/10%, 크루 단계 10%/5%, 셀러 본인 10%", rates.json);
  ok((await call(ADMIN, "PUT", "/api/admin/mall/rates", { ...rates.json.rates, crewPointRate: -1 })).status === 400, "음수 비율 저장 거부");
  ok((await call(ADMIN, "PUT", "/api/admin/mall/rates", rates.json.rates)).status === 200, "비율 저장");
  const cat = await call(ADMIN, "POST", "/api/admin/mall/categories", { name: "스킨케어", sourceKeys: [] });
  const sub = await call(ADMIN, "POST", "/api/admin/mall/categories", { name: "세럼·앰플", parentId: cat.json.id, sourceKeys: ["스킨케어>앰플"] });
  ok(!!sub.json?.id, "카테고리·하위·이즈뷰 분류 연결 생성");
  const p1 = await call(ADMIN, "POST", "/api/admin/mall/products", { name: "리페어 앰플", brandName: "IZ:BEAU", categoryId: sub.json.id, listPrice: 30000, supplyPrice: 15000, stock: 5, thumbnail: "/x.jpg", images: [], options: [] });
  const p2 = await call(ADMIN, "POST", "/api/admin/mall/products", { name: "립 틴트", categoryId: cat.json.id, listPrice: 12000, supplyPrice: 5000, options: [{ label: "로즈", extraPrice: 0 }, { label: "레드", extraPrice: 1000 }] });
  ok(!!p1.json?.id && !!p2.json?.id, "상품 직접 등록 2개");
  ok((await call(ADMIN, "POST", "/api/admin/mall/products", { name: "x", listPrice: 0, supplyPrice: 0 })).status === 400, "정상가 0 등록 거부");
  const bad = await call(ADMIN, "POST", "/api/admin/mall/products", { name: "역마진 상품", listPrice: 10000, supplyPrice: 9500 });
  const plist = await call(ADMIN, "GET", "/api/admin/mall/products");
  ok(plist.json?.total === 3 && plist.json.products.find((p: any) => p.id === bad.json.id)?.margin.warn === true, "목록 3개 + 역마진 상품 경고 표시", plist.json?.products?.map((p: any) => p.margin));
  await call(ADMIN, "PATCH", "/api/admin/mall/products", { id: bad.json.id, quick: true, isActive: false });
  ok((await call(ADMIN, "POST", "/api/admin/mall/banners", { title: "메인", imageUrl: "/b.jpg", position: "MAIN" })).status === 200, "배너 등록");
  ok((await call(ADMIN, "POST", "/api/admin/mall/exhibitions", { title: "크루 픽", productIds: [p1.json.id, p2.json.id] })).status === 200, "기획전 등록");

  console.log("\n[엑셀 대량 등록]");
  const ws = XLSX.utils.aoa_to_sheet([["상품코드", "상품명", "브랜드", "이즈뷰분류", "카테고리", "정상가", "공급가", "배송비", "재고", "대표이미지URL", "추가이미지URL", "옵션", "상세설명"], ["IZ-1", "엑셀 세럼", "IZ:BEAU", "스킨케어>앰플", "", "25,000", 12000, "", 10, "", "", "", ""], ["IZ-2", "엑셀 크림", "IZ:BEAU", "모름", "", 20000, 9000, "", "", "", "", "기본:0|대용량:5000", ""]]);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "상품");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  const fd = () => { const f = new FormData(); f.append("file", new Blob([buf]), "a.xlsx"); return f; };
  const dry = fd(); dry.append("dryRun", "1");
  const r1 = await call(ADMIN, "POST", "/api/admin/mall/upload", dry);
  ok(r1.json?.dryRun && r1.json.create === 2 && r1.json.unmapped?.includes("모름"), "검사: 신규 2, 미연결 분류 '모름' 안내", r1.json);
  const r2 = await call(ADMIN, "POST", "/api/admin/mall/upload", fd());
  ok(r2.json?.done === 2, "등록 2건", r2.json);
  const r3 = await call(ADMIN, "POST", "/api/admin/mall/upload", fd());
  ok(r3.json?.update === 2 && r3.json.create === 0, "같은 파일 다시 올리면 수정 2건(중복 생성 없음)", r3.json);
  const ex = await call(ADMIN, "GET", "/api/admin/mall/products?q=" + encodeURIComponent("엑셀 세럼"));
  ok(ex.json?.products?.[0]?.categoryId === sub.json.id, "이즈뷰 분류 연결표로 카테고리 자동 연결");
  ok((await call(ADMIN, "GET", "/api/admin/mall/upload")).status === 200, "엑셀 양식 내려받기");

  console.log("\n[셀러 코드]");
  const ign = await call(SELLER, "POST", "/api/seller/mall/codes", { name: "할인율 무시", discountRate: 50 });
  ok(ign.status === 200, "셀러가 할인율을 보내도 무시(본사 설정 사용)", ign.json);
  const code = await call(SELLER, "POST", "/api/seller/mall/codes", { name: "구독자", code: "capt10", discountRate: 10 });
  ok(code.json?.code === "CAPT10", "셀러 코드 CAPT10(10%) 생성(소문자 → 대문자)", code.json);
  ok((await call(SELLER, "POST", "/api/seller/mall/codes", { name: "중복", code: "CAPT10", discountRate: 5 })).status === 409, "중복 코드 거부");
  const auto = await call(SELLER, "POST", "/api/seller/mall/codes", { name: "쿠폰", isCoupon: true, maxUses: 1, discountRate: 7 });
  ok(/^S[A-Z0-9]{7}$/.test(auto.json?.code ?? ""), "자동 코드 쿠폰 생성(선착순 1명)", auto.json);
  const scl = await call(SELLER, "GET", "/api/seller/mall/codes");
  ok(scl.json?.rates?.discountRate === 10 && scl.json.codes.every((c: any) => c.discountRate === 10) && scl.json.codes.some((c: any) => c.maxUses === null), "셀러 화면: 모든 코드 할인 10%(본사 설정), 인원 비우면 무제한", scl.json?.rates);

  console.log("\n[가입]");
  const pv = await call(null, "GET", "/api/mall/join?code=capt10");
  ok(pv.json?.kind === "SELLER" && pv.json.shopName === "캡틴뷰티" && pv.json.discountRate === 10, "비로그인 코드 미리보기", pv.json);
  const sj = await call(SELLER, "POST", "/api/mall/join", { code: "CAPT10" });
  ok(sj.json?.member?.entryType === "SELF" && sj.json.member.discountRate === 10, "셀러 계정은 셀러 본인 구매 회원(10%)", sj.json);
  ok((await call(C, "POST", "/api/mall/join", {})).status === 400, "코드 없이 가입 차단");
  const ja = await call(A, "POST", "/api/mall/join", { code: "CAPT10" });
  ok(ja.json?.member?.entryType === "SELLER" && ja.json.member.discountRate === 10, "A: 캡틴 크루 등록", ja.json);
  const jb = await call(B, "POST", "/api/mall/join", { code: ja.json.member.inviteCode });
  ok(jb.json?.member?.entryType === "CREW" && jb.json.member.discountRate === 10, "B: A 초대 코드로 등록(크루 단계 10%)", jb.json);
  ok((await call(A, "POST", "/api/mall/join", { code: jb.json.member.inviteCode })).status === 409, "A 소속 변경 차단");
  await call(C, "POST", "/api/mall/join", { code: auto.json.code });
  ok((await call(B, "POST", "/api/mall/join", { code: auto.json.code })).status === 409, "쿠폰 선착순 1명 이후/기존 회원 차단");

  console.log("\n[화면(로그인 상태)]");
  const homeA = await call(A, "GET", "/mall");
  ok(homeA.status === 200 && homeA.text.includes("캡틴뷰티 크루") && /27,000(<!-- -->)?\s*(<[^>]+>)*\s*원/.test(homeA.text), "A 메인: 소속 표시 + 회원가 27,000원");
  const homeG = await call(null, "GET", "/mall");
  ok(/30,000/.test(homeG.text) && !/27,000/.test(homeG.text) && !homeG.text.includes("미리보기 화면"), "비로그인 메인: 정상가만, 예시 데이터 아님");
  const det = await call(B, "GET", `/mall/products/${p1.json.id}`);
  ok(/27,000/.test(det.text), "B 상세: 10% 회원가 27,000원");
  ok((await call(null, "GET", `/mall/products/${bad.json.id}`)).status === 404, "진열 중지 상품 상세 404");
  for (const [who, path] of [[A, "/mall/products"], [A, "/mall/cart"], [A, "/mall/checkout"], [A, "/mall/join"], [A, "/mall/my"], [ADMIN, "/admin/mall"], [ADMIN, "/admin/mall?tab=products"], [SELLER, "/seller/mall"]] as [string, string][]) {
    const r = await call(who, "GET", path);
    ok(r.status === 200 && !/Unhandled Runtime Error|Application error/.test(r.text), `페이지 ${path} 200`, r.status);
  }

  console.log("\n[주문 → 결제 → 배송 → 확정]");
  const q = await call(A, "POST", "/api/mall/quote", { items: [{ productId: p1.json.id, quantity: 2 }], pointRequested: 0 });
  ok(q.json?.itemAmount === 54000 && q.json.shippingFee === 0, "견적: 54,000 무료배송", q.json);
  ok((await call(A, "POST", "/api/mall/orders", { items: [{ productId: p1.json.id, quantity: 1 }], address: {} })).status === 400, "배송지 없이 주문 거부");
  const addr = { receiverName: "크루A", receiverPhone: "010-1234-5678", zipCode: "06000", address1: "서울시 강남구", address2: "1층" };
  const o1 = await call(A, "POST", "/api/mall/orders", { items: [{ productId: p1.json.id, quantity: 2 }], address: addr });
  ok(o1.json?.status === "PENDING" && o1.json.finalAmount === 54000 && o1.json.testPay === true, "주문 생성(결제 대기, 개발 테스트 결제)", o1.json);
  ok((await call(B, "GET", `/api/mall/orders/${o1.json.orderId}`)).status === 404, "남의 주문 조회 404");
  ok((await call(B, "PATCH", `/api/mall/orders/${o1.json.orderId}`, { action: "test-pay" })).status === 404, "남의 주문 결제 처리 404");
  const paid = await call(A, "PATCH", `/api/mall/orders/${o1.json.orderId}`, { action: "test-pay" });
  ok(paid.json?.order?.status === "PAID", "테스트 결제 → 결제 완료");
  const launch = await call(A, "GET", `/api/mall/pay/launch?orderId=${o1.json.orderId}`);
  ok(launch.status === 200 && /결제창을 열지 못했어요/.test(launch.text), "결제 완료 주문은 결제창 재호출 차단(안내 화면)");
  ok((await call(A, "PATCH", `/api/mall/orders/${o1.json.orderId}`, { action: "confirm" })).status === 400, "결제 완료 상태에서 고객 구매확정 불가(배송 후 가능)");
  for (const action of ["PREPARING", "SHIPPING", "DELIVERED"]) {
    const r = await call(ADMIN, "PATCH", "/api/admin/mall/orders", { id: o1.json.orderId, action, externalOrderNo: "IZ-9001", courier: "CJ", trackingNo: "5555" });
    ok(r.status === 200, `관리자 ${action}`, r.json);
  }
  const conf = await call(A, "PATCH", `/api/mall/orders/${o1.json.orderId}`, { action: "confirm" });
  ok(conf.json?.order?.status === "CONFIRMED" && conf.json.order.trackingNo === "5555", "고객 구매 확정(송장 표시)");
  const orderPage = await call(A, "GET", `/mall/my/orders/${o1.json.orderId}`);
  ok(orderPage.status === 200 && orderPage.text.includes("5555"), "주문 상세 화면");

  console.log("\n[크루 B 구매 → A 포인트]");
  const o2 = await call(B, "POST", "/api/mall/orders", { items: [{ productId: p2.json.id, quantity: 1, optionLabel: "레드" }], address: addr });
  ok(o2.json?.finalAmount === 11700 + 3000, "옵션 레드(+1,000) 13,000 → 10% 11,700 + 배송 3,000", o2.json);
  await call(B, "PATCH", `/api/mall/orders/${o2.json.orderId}`, { action: "test-pay" });
  await call(ADMIN, "PATCH", "/api/admin/mall/orders", { id: o2.json.orderId, action: "CONFIRMED" });
  const meA = await call(A, "GET", "/api/mall/me");
  ok(meA.json?.member?.pointBalance === 585 && meA.json.invited === 1, "A 포인트 585P(11,700의 5%), 초대 1명", meA.json?.member);

  console.log("\n[포인트 사용 + 고객 취소]");
  const o3 = await call(A, "POST", "/api/mall/orders", { items: [{ productId: p2.json.id, quantity: 1, optionLabel: "로즈" }], pointRequested: 585, address: addr });
  ok(o3.json?.finalAmount === 10800 + 3000 - 585, "10,800 + 3,000 - 585P = 13,215", o3.json);
  await call(A, "PATCH", `/api/mall/orders/${o3.json.orderId}`, { action: "test-pay" });
  const can = await call(A, "PATCH", `/api/mall/orders/${o3.json.orderId}`, { action: "cancel" });
  ok(can.json?.order?.status === "CANCELLED", "결제 완료 주문 고객 취소");
  ok((await call(A, "GET", "/api/mall/me")).json?.member?.pointBalance === 585, "포인트 585P 환급");

  console.log("\n[재고]");
  ok((await call(B, "POST", "/api/mall/orders", { items: [{ productId: p1.json.id, quantity: 4 }], address: addr })).status === 400, "재고 3개 남은 상품 4개 주문 거부");

  console.log("\n[CS 접수 → 이즈뷰 요청 → 처리]");
  const cs = await call(A, "POST", `/api/mall/orders/${o1.json.orderId}/cs`, { type: "RETURN", content: "상품 파손으로 반품 원해요" });
  ok(!!cs.json?.id, "고객 반품 요청 접수");
  const csl = await call(ADMIN, "GET", "/api/admin/mall/cs?status=RECEIVED");
  ok(csl.json?.requests?.[0]?.order?.externalOrderNo === "IZ-9001", "관리자 CS 목록(이즈뷰 주문번호 포함)");
  await call(ADMIN, "PATCH", "/api/admin/mall/cs", { id: cs.json.id, status: "REQUESTED", izbeauRef: "R-77" });
  await call(ADMIN, "PATCH", "/api/admin/mall/cs", { id: cs.json.id, status: "DONE", adminMemo: "반품 회수 완료, 환불 처리했어요" });
  ok((await call(A, "GET", "/api/mall/me")).json?.cs?.[0]?.adminMemo?.includes("반품 회수"), "고객 마이페이지에 답변 표시");

  console.log("\n[정산 → 정산 후 반품 차감]");
  let st = await call(ADMIN, "GET", "/api/admin/mall/settlements");
  ok(st.json?.sellers?.[0]?.payable === 5400 && st.json.sellers[0].crewCount === 2, "셀러 정산 가능 5,400 / 데려온 회원 2명(코드 A + 쿠폰 C, 셀러 본인 제외)", st.json);
  ok((await call(ADMIN, "POST", "/api/admin/mall/settlements", { sellerId: ids.sellerProfile })).status === 200, "정산 처리");
  await call(ADMIN, "PATCH", "/api/admin/mall/orders", { id: o1.json.orderId, action: "CANCEL" });
  st = await call(ADMIN, "GET", "/api/admin/mall/settlements");
  ok(st.json?.sellers?.[0]?.net === -5400 && st.json.sellers[0].settledTotal === 5400, "정산 후 반품 → 다음 정산 -5,400", st.json);
  const sc = await call(SELLER, "GET", "/api/seller/mall/codes");
  ok(sc.json?.crewCount === 2 && sc.json.summary.net === -5400 && sc.json.codes.length === 3, "셀러 화면 요약(데려온 회원 2·정산 예정 -5,400·코드 3)", sc.json?.summary);

  console.log("\n[회원·포인트 관리]");
  const mem = await call(ADMIN, "GET", "/api/admin/mall/members");
  ok(mem.json?.total === 4, "회원 4명(A·B·C + 셀러 본인)", mem.json?.total);
  ok((await call(ADMIN, "POST", "/api/admin/mall/points", { userId: ids.b, delta: 1000, memo: "" })).status === 400, "사유 없는 포인트 조정 거부");
  ok((await call(ADMIN, "POST", "/api/admin/mall/points", { userId: ids.b, delta: 1000, memo: "이벤트" })).status === 200, "포인트 1,000 지급");
  const led = await call(ADMIN, "GET", "/api/admin/mall/points");
  ok(led.json?.ledger?.length >= 4 && typeof led.json.outstanding === "number", "포인트 장부·미사용 합계", led.json?.outstanding);
  const ords = await call(ADMIN, "GET", "/api/admin/mall/orders?status=");
  ok(ords.json?.total === 3 && ords.json.counts.CANCELLED === 1 && ords.json.counts.RETURNED === 1, "주문 목록·상태별 건수", ords.json?.counts);


  console.log("\n[셀러별 비율 · 셀러 본인 구매]");
  const sr0 = await call(ADMIN, "GET", "/api/admin/mall/seller-rates");
  ok(sr0.json?.sellers?.[0]?.override === null && sr0.json.sellers[0].effective.discountRate === 10, "셀러별 비율 목록(지정 없음 = 공통값)", sr0.json?.sellers?.[0]);
  ok((await call(ADMIN, "PUT", "/api/admin/mall/seller-rates", { sellerId: ids.sellerProfile, discountRate: 95 })).status === 400, "범위 밖 셀러별 값 거부");
  const sr1 = await call(ADMIN, "PUT", "/api/admin/mall/seller-rates", { sellerId: ids.sellerProfile, discountRate: 15, commissionRate: 12, selfDiscountRate: "" });
  ok(sr1.json?.effective?.discountRate === 15 && sr1.json.effective.commissionRate === 12 && sr1.json.effective.selfDiscountRate === 10, "셀러별 할인 15%·적립 12% 지정(본인 구매는 빈 칸 → 공통 10%)", sr1.json);
  const qa = await call(A, "POST", "/api/mall/quote", { items: [{ productId: p2.json.id, quantity: 1, optionLabel: "로즈" }] });
  ok(qa.json?.discountRate === 15 && qa.json.itemAmount === 10200, "A 견적: 셀러별 15% 우선 (12,000 → 10,200)", qa.json);
  const qb = await call(B, "POST", "/api/mall/quote", { items: [{ productId: p2.json.id, quantity: 1, optionLabel: "로즈" }] });
  ok(qb.json?.discountRate === 10, "B 견적: 셀러별 값과 무관하게 크루 단계 10%", qb.json);
  ok((await call(A, "GET", "/mall")).text.includes("15%"), "A 화면에 15% 회원가 표시");
  const oa = await call(A, "POST", "/api/mall/orders", { items: [{ productId: p2.json.id, quantity: 1, optionLabel: "로즈" }], address: addr });
  await call(A, "PATCH", `/api/mall/orders/${oa.json.orderId}`, { action: "test-pay" });
  const sumA = await call(ADMIN, "GET", "/api/admin/mall/settlements");
  ok(sumA.json?.sellers?.[0]?.pending === 1224, "셀러 적립 대기 1,224원(10,200의 12%)", sumA.json?.sellers?.[0]);
  const sc2 = await call(SELLER, "GET", "/api/seller/mall/codes");
  ok(sc2.json?.rates?.discountRate === 15 && sc2.json.rates.captainCommissionRate === 12, "셀러 화면에도 15%·12% 표시", sc2.json?.rates);
  await call(ADMIN, "PUT", "/api/admin/mall/seller-rates", { sellerId: ids.sellerProfile, selfDiscountRate: 25, discountRate: 15, commissionRate: 12 });
  const os = await call(SELLER, "POST", "/api/mall/orders", { items: [{ productId: p2.json.id, quantity: 1, optionLabel: "로즈" }], address: addr });
  ok(os.json?.finalAmount === 9000 + 3000, "셀러 본인 구매: 셀러별 25% (12,000 → 9,000 + 배송 3,000)", os.json);
  await call(SELLER, "PATCH", `/api/mall/orders/${os.json.orderId}`, { action: "test-pay" });
  const myS = await call(SELLER, "GET", "/api/mall/me");
  ok(myS.json?.member?.entryType === "SELF" && myS.json.member.discountRate === 25, "셀러 마이페이지: 셀러 본인 구매 25%", myS.json?.member);
  ok((await call(SELLER, "GET", "/mall/my")).status === 200 && (await call(SELLER, "GET", "/mall")).text.includes("셀러 본인 구매"), "셀러 화면 표시");
  const sumS = await call(ADMIN, "GET", "/api/admin/mall/settlements");
  ok(sumS.json?.sellers?.[0]?.pending === 1224, "셀러 본인 구매는 적립 없음(대기 금액 그대로)", sumS.json?.sellers?.[0]);
  const clr = await call(ADMIN, "PUT", "/api/admin/mall/seller-rates", { sellerId: ids.sellerProfile, discountRate: null, commissionRate: null, selfDiscountRate: null });
  ok(clr.json?.effective?.discountRate === 10, "모두 비우면 공통값으로 복귀");
  const prodM = await call(ADMIN, "GET", "/api/admin/mall/products");
  ok(prodM.status === 200, "상품 목록(셀러별 최대값 반영한 마진)", prodM.status);
  ok((await call(ADMIN, "GET", "/admin/mall?tab=seller-rates")).status === 200, "관리자 셀러별 비율 화면 200");

  console.log(`\n결과: 통과 ${pass} / 실패 ${fail}`);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
