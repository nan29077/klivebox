// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외).
// 2026-12-03 전체 점검 2차 수정분 시뮬레이션 — 실제 API 처리 코드(route.ts)를 그대로 불러 시험 DB 에서 돌린다.
//  [D] 알림톡 관리 API 최고관리자 전용   [F-1] 파트너 정산 조회 오류   [F-3] 수수료율 조회 권한
//  [F-4] 셀러샵 주문서 카드결제 — 취소된 주문서 결제 완료 방지·자동 취소   [E] 계정 정지 API(본인 정지 방지)
//  · 로그인 세션·시드페이 승인/취소·알림은 가짜로 바꾼다(실제 결제망·발송 없음)
//  · 일회용 로컬 DB 에서만 실행(운영 DB 주소면 바로 멈춤)
// 실행(app 폴더): KLIVEBOX_DATABASE_URL=mysql://…@127.0.0.1/<시험DB> npx tsx --tsconfig tsconfig.json scripts/security-tests/access-guard-sim.ts
// (로그인 상태 재확인[E]·화면 이동[F-2]은 실제 서버가 필요해 session-guard-http.ts 에서 확인한다)
import "../klivebox-sim-guard.cjs";
import { randomUUID } from "node:crypto";

process.env.SEEDPAY_MID = "testmid0001";
process.env.SEEDPAY_MERCHANT_KEY = "local-simulation-only";
const dbUrl = new URL(process.env.KLIVEBOX_DATABASE_URL || "mysql://x/x");
if (!["127.0.0.1", "localhost"].includes(dbUrl.hostname)) throw new Error("시뮬레이션은 로컬 DB에서만 실행합니다.");

// ── 가짜 모듈 ─────────────────────────────────────────
let SESSION: any = null;
const pg = { approvals: 0, cancels: [] as any[], approvalHook: null as null | (() => Promise<void>), cancelResult: "0000", lastTid: "", netCancels: 0, netOk: true };
let failNotice = false;
const alerts: any[] = [];
const noopProxy = new Proxy({}, { get: (_t, k) => (k === "__esModule" ? true : k === "BUYER_NOTICE" ? {} : async () => { if (failNotice && k === "sendBuyerOrderNotice") throw new Error("모의 알림 오류"); }) });
{
  const Module = require("node:module");
  const origLoad = Module._load;
  const cache = new Map<string, any>();
  Module._load = function (request: string, ...rest: unknown[]) {
    if (request === "server-only") return {};
    if (request === "@/lib/auth") return { auth: async () => SESSION, signIn: async () => {}, signOut: async () => {}, handlers: {} };
    if (request === "@/lib/notifications") return new Proxy({}, { get: (_t, k) => (k === "__esModule" ? true : async (x: any) => { if (k === "notifyAdmins") alerts.push(x); }) });
    if (request === "@/lib/alimtalkTriggers" || request === "@/lib/buyerOrderNotify") return noopProxy;
    if (request === "@/lib/seedpay") {
      if (!cache.has(request)) {
        const real = origLoad.call(this, request, ...rest);
        cache.set(request, {
          ...real,
          ensureSeedpayConfigured: () => {},
          requestApproval: async (_url: string, p: any) => {
            pg.approvals++; pg.lastTid = p.tid;
            if (pg.approvalHook) await pg.approvalHook();
            return { resultCd: "0000", resultMsg: "OK", tid: p.tid, method: "CARD", quotaMon: "00" };
          },
          requestCancel: async (input: any) => {
            pg.cancels.push(input);
            if (pg.cancelResult === "THROW") throw new Error("network down");
            return { resultCd: pg.cancelResult, resultMsg: pg.cancelResult === "0000" ? "취소 성공" : "실패" };
          },
          requestNetCancel: async () => { pg.netCancels++; return { ok: pg.netOk }; },
        });
      }
      return cache.get(request);
    }
    return origLoad.call(this, request, ...rest);
  };
  const React = require("react");
  if (typeof React.cache !== "function") React.cache = (fn: unknown) => fn;
}

const { PrismaClient } = require("@/generated/prisma");
const { NextRequest } = require("next/server");
const db = new PrismaClient();
const TAG = "AGSIM" + randomUUID().slice(0, 6);
let pass = 0, fail = 0;
const ok = (cond: boolean, label: string, detail?: unknown) => {
  if (cond) { pass++; console.log("  ✔", label); }
  else { fail++; console.log("  ✘", label, detail === undefined ? "" : JSON.stringify(detail)?.slice(0, 500)); }
};
const R = (p: string) => require(p);
const nreq = (path: string, init?: any) => new NextRequest("http://localhost" + path, init);
const jreq = (path: string, body: any, method = "POST") => nreq(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return new Request("http://localhost/api/payments/seedpay/form-result", { method: "POST", body: f });
};
// Next 15(K 라이브 박스)는 params 가 Promise, Next 14(K 라이브 박스)는 객체 — 둘 다 되게
const params = (o: Record<string, string>) => ({ params: Object.assign(Promise.resolve(o), o) });
const sess = (u: any, extra: any = {}) => ({ user: { id: u.id, role: u.role, email: u.email, name: u.name, ...extra } });
async function call(fn: Promise<Response>) {
  const r = await fn;
  const text = await r.text();
  let body: any = null;
  try { body = JSON.parse(text); } catch {}
  return { status: r.status, body, text };
}

async function main() {
  const mk = (role: string, label: string, extra: any = {}) => db.user.create({ data: { role, name: `${TAG}-${label}`, email: `${TAG}-${label}@sim.invalid`, ...extra } });
  const uAdmin = await mk("SUPER_ADMIN", "admin");
  const uAdmin2 = await mk("SUPER_ADMIN", "admin2");
  const uSeller = await mk("SELLER", "seller");
  const uBuyer = await mk("BUYER", "buyer");
  const uMid = await mk("MIDDLE_ADMIN", "mid");
  const uMidPending = await mk("MIDDLE_ADMIN", "midpending");
  const uBrand = await mk("BRAND_ADMIN", "brand");
  const seller = await db.sellerProfile.create({ data: { userId: uSeller.id, slug: `${TAG}-s`.toLowerCase(), shopName: `${TAG} 샵`, isApproved: true } });
  const mid = await db.middleAdminProfile.create({ data: { userId: uMid.id, name: `${TAG} 파트너`, isApproved: true } });
  const midPending = await db.middleAdminProfile.create({ data: { userId: uMidPending.id, name: `${TAG} 승인 전 파트너`, isApproved: false } });
  const brand = await db.brandProfile.create({ data: { userId: uBrand.id, brandName: `${TAG} 브랜드`, middleAdminId: mid.id } });

  const S = {
    anon: null,
    admin: sess(uAdmin),
    seller: sess(uSeller, { sellerSlug: seller.slug }),
    buyer: sess(uBuyer),
    mid: sess(uMid, { middleAdminId: mid.id }),
    midPending: sess(uMidPending, { middleAdminId: midPending.id }),
    brand: sess(uBrand, { brandId: brand.id }),
  };

  // ── [D] 알림톡 관리 API ───────────────────────────────
  console.log("\n[D] 알림톡 관리 API — 최고관리자 전용");
  const alim = {
    "사용량 조회": () => R("@/app/api/admin/alimtalk/route").GET(nreq("/api/admin/alimtalk")),
    "셀러별 내역": () => R("@/app/api/admin/alimtalk/[sellerId]/route").GET(nreq("/api/admin/alimtalk/x"), params({ sellerId: seller.id })),
    "단가 조회": () => R("@/app/api/admin/alimtalk/price/route").GET(),
    "단가 변경": () => R("@/app/api/admin/alimtalk/price/route").PUT(jreq("/api/admin/alimtalk/price", { pricePerMsg: 1 }, "PUT")),
    "용도-템플릿 연결 조회": () => R("@/app/api/admin/alimtalk/templates/route").GET(),
    "용도-템플릿 연결 저장": () => R("@/app/api/admin/alimtalk/templates/route").POST(jreq("/api/admin/alimtalk/templates", {})),
    "템플릿 신청 목록": () => R("@/app/api/admin/alimtalk/templates/register/route").GET(),
    "템플릿 신청": () => R("@/app/api/admin/alimtalk/templates/register/route").POST(jreq("/api/admin/alimtalk/templates/register", {})),
    "테스트 발송": () => R("@/app/api/admin/alimtalk/templates/test/route").POST(jreq("/api/admin/alimtalk/templates/test", {})),
    "무료 발송 대상 조회": () => R("@/app/api/admin/alimtalk/free-send/route").GET(nreq("/api/admin/alimtalk/free-send?audience=all")),
    "무료 발송": () => R("@/app/api/admin/alimtalk/free-send/route").POST(jreq("/api/admin/alimtalk/free-send", {})),
  };
  for (const [who, label] of [["mid", "파트너"], ["midPending", "승인 전 파트너"], ["seller", "셀러"], ["brand", "브랜드"], ["buyer", "구매자"], ["anon", "비로그인"]] as const) {
    const bad: string[] = [];
    for (const [name, fn] of Object.entries(alim)) {
      SESSION = S[who];
      const r = await call(fn());
      if (r.status !== 401 && r.status !== 403) bad.push(`${name}=${r.status}`);
    }
    ok(bad.length === 0, `${label}: 알림톡 관리 API 11개 모두 막힘(401·403)`, bad);
  }
  {
    // 최고관리자는 그대로 — 권한 확인을 통과하는지(401·403 이 아닌지) + 외부 호출이 없는 조회는 200 인지
    const passed: string[] = [], blocked: string[] = [];
    for (const name of ["사용량 조회", "단가 조회", "용도-템플릿 연결 조회"]) {
      SESSION = S.admin;
      const r = await call(alim[name]());
      (r.status === 200 ? passed : blocked).push(`${name}=${r.status}`);
    }
    ok(blocked.length === 0, "최고관리자: 조회 3개 정상(200)", blocked);
    SESSION = S.admin;
    const one = await call(alim["셀러별 내역"]());
    ok(one.status === 404 && one.body?.error === "Account not found", "최고관리자: 셀러별 내역은 권한 확인 통과(알림톡 계정이 없는 시험 셀러라 404)", one);
    SESSION = S.admin;
    const t = await call(alim["용도-템플릿 연결 저장"]());
    ok(t.status !== 401 && t.status !== 403, `최고관리자: 연결 저장은 권한 확인 통과(빈 입력이라 ${t.status})`, t.body);
    SESSION = S.admin;
    const ts = await call(alim["테스트 발송"]());
    ok(ts.status !== 401 && ts.status !== 403, `최고관리자: 테스트 발송은 권한 확인 통과(빈 입력이라 ${ts.status})`, ts.body);
  }

  // ── [F-1] 파트너 정산 조회 ─────────────────────────────
  console.log("\n[F-1] 파트너 정산 조회 API");
  await db.middleAdminSettlement.create({ data: { middleAdminId: mid.id, periodStart: new Date("2026-11-01"), periodEnd: new Date("2026-11-30"), totalSales: 100000, marginAmount: 10000, settlementAmount: 9000 } });
  SESSION = S.mid;
  const ms = await call(R("@/app/api/middle/settlements/route").GET());
  ok(ms.status === 200 && ms.body?.settlements?.length === 1 && Array.isArray(ms.body?.brandPayouts), "파트너: 정산 조회 200(예전에는 항상 오류)", { status: ms.status, body: ms.body });
  ok(ms.body?.brandPayouts?.[0]?.brandName === brand.brandName && ms.body.brandPayouts[0].payableAmount === 0, "소속 브랜드 지급 현황이 함께 내려옴", ms.body?.brandPayouts);
  SESSION = S.seller;
  ok((await call(R("@/app/api/middle/settlements/route").GET())).status === 403, "셀러: 파트너 정산 조회 403");

  // ── [F-3] 수수료율 조회 ───────────────────────────────
  console.log("\n[F-3] 수수료율 조회 API");
  const fees = () => R("@/app/api/admin/platform-fees/route").GET();
  SESSION = S.anon; ok((await call(fees())).status === 401, "비로그인: 수수료율 조회 401(예전에는 열려 있음)");
  SESSION = S.buyer; ok((await call(fees())).status === 403, "구매자: 수수료율 조회 403");
  SESSION = S.seller; { const r = await call(fees()); ok(r.status === 200 && typeof r.body?.sellerFeeRate === "number", "셀러: 수수료율 조회 200", r.body); }
  SESSION = S.mid; ok((await call(fees())).status === 200, "파트너: 수수료율 조회 200");
  const mentor = () => R("@/app/api/admin/mentor-commission-rate/route").GET();
  SESSION = S.anon; ok((await call(mentor())).status === 401, "비로그인: 멘토 커미션율 조회 401(예전에는 열려 있음)");
  SESSION = S.buyer; ok((await call(mentor())).status === 403, "구매자: 멘토 커미션율 조회 403");
  SESSION = S.admin; { const r = await call(mentor()); ok(r.status === 200 && typeof r.body?.mentorCommissionRate === "number", "최고관리자: 멘토 커미션율 조회 200", r.body); }
  SESSION = S.admin; const before = await call(fees()); ok(before.status === 200, "최고관리자: 수수료율 조회 200");
  SESSION = S.seller;
  ok((await call(R("@/app/api/admin/platform-fees/route").PUT(jreq("/api/admin/platform-fees", { sellerFeeRate: 1, middleAdminFeeRate: 1, brandFeeRate: 1, nodeFeeRate: 1 }, "PUT")))).status === 403, "셀러: 수수료율 변경 403(그대로)");
  {
    // 저장은 시험 DB 에 설정 행이 있을 때만(같은 값으로 다시 저장 — 값은 바뀌지 않는다)
    let row = await db.platformFeeSettings.findFirst({ orderBy: { id: "asc" } }).catch(() => null);
    let temp = false;
    if (!row) {
      // 설정 행이 없는 시험 DB — 지금 쓰이는 기본값 그대로 임시 행을 만들고 끝나면 지운다
      row = await db.platformFeeSettings.create({ data: { sellerFeeRate: before.body.sellerFeeRate, middleAdminFeeRate: before.body.middleAdminFeeRate, brandFeeRate: before.body.brandFeeRate } }).catch(() => null);
      temp = !!row;
    }
    if (row) {
      const same = { sellerFeeRate: Number(row.sellerFeeRate), middleAdminFeeRate: Number(row.middleAdminFeeRate), brandFeeRate: Number(row.brandFeeRate), nodeFeeRate: Number(row.nodeFeeRate ?? 0) };
      SESSION = S.admin;
      const r = await call(R("@/app/api/admin/platform-fees/route").PUT(jreq("/api/admin/platform-fees", same, "PUT")));
      ok(r.status === 200 && r.body?.sellerFeeRate === same.sellerFeeRate, "최고관리자: 수수료율 저장 정상(같은 값으로 다시 저장)", r.body);
      if (temp) await db.platformFeeSettings.delete({ where: { id: row.id } }).catch(() => {});
    } else {
      console.log("  - 최고관리자 수수료율 저장: 시험 DB 에 설정 행이 없어 건너뜀");
    }
  }

  // ── [E] 계정 정지 API ────────────────────────────────
  console.log("\n[E] 계정 정지 API");
  const toggle = (body: any) => R("@/app/api/admin/users/toggle/route").POST(jreq("/api/admin/users/toggle", body));
  SESSION = S.admin;
  { const r = await call(toggle({ userId: uAdmin.id, isActive: false })); ok(r.status === 400 && (await db.user.findUnique({ where: { id: uAdmin.id } })).isActive === true, "최고관리자가 본인 계정 정지 → 400, 정지 안 됨", r.body); }
  SESSION = S.admin;
  { const r = await call(toggle({ userId: uAdmin2.id, isActive: false })); ok(r.status === 200 && (await db.user.findUnique({ where: { id: uAdmin2.id } })).isActive === false, "다른 계정 정지 → 200", r.body); }
  SESSION = S.admin;
  { const r = await call(toggle({ userId: uAdmin2.id, isActive: true })); ok(r.status === 200 && (await db.user.findUnique({ where: { id: uAdmin2.id } })).isActive === true, "정지 해제 → 200", r.body); }
  SESSION = S.seller;
  ok((await call(toggle({ userId: uBuyer.id, isActive: false }))).status === 403, "셀러: 계정 정지 API 403(그대로)");
  {
    // 계정 상태 확인 모듈 — DB 를 읽을 수 없을 때는 "모름"(로그인 유지)
    const g = R("@/lib/sessionGuard");
    ok((await g.accountState(uSeller.id))?.role === "SELLER", "계정 상태 확인: 정상 계정 → 역할·소속 값");
    ok((await g.accountState("no-such-user-" + TAG)) === "gone", "계정 상태 확인: 없는 계정 → 차단 대상");
    await db.user.update({ where: { id: uBuyer.id }, data: { isActive: false } });
    ok((await g.accountState(uBuyer.id)) === "gone", "계정 상태 확인: 정지 계정 → 차단 대상");
    await db.user.update({ where: { id: uBuyer.id }, data: { isActive: true } });
    ok((await g.accountState(uBuyer.id)) === "gone", "60초 안에는 보관한 값을 다시 씀(DB 를 매번 읽지 않음)");
    g.forgetAccountState(uBuyer.id);
    ok((await g.accountState(uBuyer.id))?.role === "BUYER", "정지 해제 API 가 보관 값을 지우면 바로 반영");
    const many = await Promise.all(Array.from({ length: 20 }, () => g.accountState(uMid.id)));
    ok(many.every((m) => m?.middleAdminId === mid.id), "같은 계정을 동시에 20번 물어도 같은 값");
  }

  // ── [F-4] 셀러샵 주문서 카드결제 ───────────────────────
  console.log("\n[F-4] 셀러샵 주문서 카드결제 — 취소된 주문서");
  const seedpay = R("@/lib/seedpay");
  const formResult = () => R("@/app/api/payments/seedpay/form-result/route");
  let seq = 0;
  const mkOrder = (extra: any = {}) => db.socialOrder.create({
    data: { sellerId: seller.id, name: "시험", address: "서울 시험로 1", phone: "01000000000", orderType: "CARD", title: `${TAG} 주문서`, amount: 13000, buyerUserId: uBuyer.id, payToken: `${TAG}tok${++seq}`, ...extra },
  });
  const cb = (o: any, over: Record<string, string> = {}) => {
    const ediDate = "20261203170000", amount = "13000", tid = `TID${TAG}${seq}${Math.random().toString(36).slice(2, 6)}`;
    return form({ resultCd: "0000", resultMsg: "OK", nonce: "n", tid, mId: "testmid0001", orderId: `SF${o.id}`, amount, ediDate, payData: "p", signData: seedpay.buildSignVerifyHash(tid, "testmid0001", ediDate, amount, `SF${o.id}`), approvalUrl: "https://pay.seedpayments.co.kr/x", netCancelUrl: "", mbsReserved: o.id, ...over });
  };
  const run = async (o: any, over?: Record<string, string>) => { const r = await call(formResult().POST(cb(o, over))); const row = await db.socialOrder.findUnique({ where: { id: o.id } }); return { ...r, row }; };
  const reset = () => { pg.approvals = 0; pg.cancels = []; pg.approvalHook = null; pg.cancelResult = "0000"; alerts.length = 0; pg.netCancels = 0; pg.netOk = true; };

  { reset(); const o = await mkOrder(); const r = await run(o);
    ok(r.row.paymentStatus === "PAID" && r.row.status === "CONFIRMED" && !!r.row.pgTid && !!r.row.paidAt && pg.approvals === 1 && pg.cancels.length === 0 && /status=success/.test(r.text), "정상 결제 → 결제 완료(승인 1회, 취소 0회)", { row: r.row, pg }); }
  { reset(); const o = await mkOrder({ paymentStatus: null }); const r = await run(o);
    ok(r.row.paymentStatus === "PAID" && pg.approvals === 1, "결제 상태 값이 비어 있는 옛 주문서도 정상 결제 완료", r.row); }
  { reset(); const o = await mkOrder({ cancelStatus: "REQUESTED" }); const r = await run(o);
    ok(r.row.paymentStatus === "PAID" && pg.cancels.length === 0, "취소 '요청중'(완료 아님) 상태는 예전처럼 결제 완료", r.row); }
  { reset(); const o = await mkOrder({ cancelStatus: "COMPLETED", paymentStatus: "REFUNDED", status: "CANCELLED" }); const r = await run(o);
    ok(r.row.paymentStatus === "REFUNDED" && r.row.status === "CANCELLED" && pg.approvals === 0 && /status=fail/.test(r.text), "이미 취소된 주문서 → 승인하지 않음(카드 결제 확정 안 됨), 상태 그대로", { row: r.row, pg }); }
  { reset(); const o = await mkOrder();
    pg.approvalHook = async () => { await db.socialOrder.update({ where: { id: o.id }, data: { cancelStatus: "COMPLETED", paymentStatus: "CANCELLED", status: "CANCELLED" } }); };
    const r = await run(o);
    ok(r.row.paymentStatus === "CANCELLED" && r.row.cancelStatus === "COMPLETED" && !r.row.paidAt, "승인하는 사이 취소됨 → 결제 완료로 바꾸지 않음", r.row);
    ok(pg.approvals === 1 && pg.cancels.length === 1 && Number(pg.cancels[0].ccAmt) === 13000 && pg.cancels[0].partCanFlg === "0" && !!pg.cancels[0].tid, "방금 승인된 카드 결제 13,000원 자동 전액 취소", pg.cancels);
    ok(/status=fail/.test(r.text) && r.text.includes(encodeURIComponent("결제를 취소했어요")), "구매자 안내: 결제를 취소했어요");
    const log = await db.paymentLog.findFirst({ where: { stage: "cancel", message: { contains: o.id } }, orderBy: { createdAt: "desc" } }).catch(() => null);
    ok(!!log && log.status === "success", "결제 기록에 자동 취소 성공이 남음", log); }
  { reset(); const o = await mkOrder(); pg.cancelResult = "9999";
    pg.approvalHook = async () => { await db.socialOrder.update({ where: { id: o.id }, data: { cancelStatus: "COMPLETED", paymentStatus: "CANCELLED", status: "CANCELLED" } }); };
    const r = await run(o);
    const log = await db.paymentLog.findFirst({ where: { stage: "cancel", message: { contains: o.id } }, orderBy: { createdAt: "desc" } }).catch(() => null);
    ok(r.row.paymentStatus === "CANCELLED" && pg.cancels.length === 1 && r.text.includes(encodeURIComponent("셀러에게 문의")) && log?.status === "fail" && /수기 취소 필요/.test(log?.message ?? ""), "자동 취소가 실패하면 → 결제 완료로 바꾸지 않고 '수기 취소 필요' 기록", { row: r.row, log }); }
  { reset(); const o = await mkOrder(); pg.cancelResult = "THROW";
    pg.approvalHook = async () => { await db.socialOrder.update({ where: { id: o.id }, data: { cancelStatus: "COMPLETED", paymentStatus: "CANCELLED", status: "CANCELLED" } }); };
    const r = await run(o);
    ok(r.status === 200 && r.row.paymentStatus === "CANCELLED" && /status=fail/.test(r.text), "자동 취소 요청이 통신 오류여도 화면은 정상 응답(실패 안내)", r.row); }
  { reset(); const o = await mkOrder();
    pg.approvalHook = async () => { await db.socialOrder.update({ where: { id: o.id }, data: { paymentStatus: "PAID", status: "CONFIRMED", paidAt: new Date(), pgTid: "OTHER" } }); };
    const r = await run(o);
    ok(r.row.paymentStatus === "PAID" && r.row.pgTid === "OTHER" && pg.cancels.length === 1 && pg.cancels[0].tid !== "OTHER" && alerts.length === 0 && /status=success/.test(r.text), "결제창 두 개로 두 번 결제 → 먼저 결제한 건은 유지, 나중 결제는 자동 취소", { row: r.row, pg }); }
  { reset(); const o = await mkOrder(); pg.cancelResult = "9999";
    pg.approvalHook = async () => { await db.socialOrder.update({ where: { id: o.id }, data: { paymentStatus: "PAID", status: "CONFIRMED", paidAt: new Date(), pgTid: "OTHER" } }); };
    const r = await run(o);
    ok(r.row.pgTid === "OTHER" && alerts.length === 1 && alerts[0].message.includes("환불"), "중복 결제 자동 취소가 실패하면 본사에 환불 알림", alerts); }
  { reset(); const o = await mkOrder();
    pg.approvalHook = async () => { await db.socialOrder.update({ where: { id: o.id }, data: { paymentStatus: "PAID", status: "CONFIRMED", paidAt: new Date(), pgTid: pg.lastTid } }); };
    const r = await run(o);
    ok(r.row.paymentStatus === "PAID" && pg.cancels.length === 0 && /status=success/.test(r.text), "같은 거래의 통지가 먼저 저장한 경우 → 예전처럼 성공, 자동 취소 없음", { row: r.row, pg }); }
  { reset(); const o = await mkOrder(); failNotice = true;
    const r = await run(o, { netCancelUrl: "https://pay.seedpayments.co.kr/n" }); failNotice = false;
    ok(r.row.paymentStatus === "PAID" && pg.netCancels === 0 && /status=success/.test(r.text), "결제 저장 뒤 알림에서 오류가 나도 카드 결제를 되돌리지 않음", { row: r.row, pg }); }
  { reset(); const o = await mkOrder(); pg.netOk = false;
    pg.approvalHook = async () => { throw new Error("모의 통신 끊김"); };
    const r = await run(o, { netCancelUrl: "https://pay.seedpayments.co.kr/n" });
    ok(r.row.paymentStatus !== "PAID" && pg.netCancels === 1 && alerts.length === 1 && alerts[0].message.includes("확인하지 못했어요"), "결제 결과를 끝내 확인하지 못하면 본사에 알림", { alerts, pg }); }
  { reset(); const o = await mkOrder({ paymentStatus: "PAID", status: "CONFIRMED" }); const r = await run(o, { resultCd: "9999" });
    ok(r.row.paymentStatus === "PAID" && pg.approvals === 0 && /status=success/.test(r.text), "이미 결제 완료된 주문서의 중복 통지 → 예전처럼 무시", r.row); }
  { reset(); const o = await mkOrder(); const r = await run(o, { amount: "1000" });
    ok(r.row.paymentStatus !== "PAID" && pg.approvals === 0 && /status=fail/.test(r.text), "금액이 다른 통지 → 예전처럼 승인하지 않음", r.row); }
  { reset(); const o = await mkOrder();
    for (const signData of ["", "invalid"]) {
      const r = await run(o, { signData });
      ok(r.row.paymentStatus === "PENDING" && pg.approvals === 0 && /status=fail/.test(r.text), signData ? "서명 불일치 시 대기 상태와 승인 횟수 보존" : "서명 누락 시 대기 상태와 승인 횟수 보존");
    }
  }

  // ── 정리 ─────────────────────────────────────────────
  await db.paymentLog.deleteMany({ where: { message: { contains: "socialOrderId=" }, createdAt: { gte: new Date(Date.now() - 600000) } } }).catch(() => {});
  await db.socialOrder.deleteMany({ where: { sellerId: seller.id } });
  await db.middleAdminSettlement.deleteMany({ where: { middleAdminId: mid.id } });
  await db.brandProfile.deleteMany({ where: { id: brand.id } });
  await db.middleAdminProfile.deleteMany({ where: { id: { in: [mid.id, midPending.id] } } });
  await db.sellerProfile.deleteMany({ where: { id: seller.id } });
  await db.user.deleteMany({ where: { email: { startsWith: TAG } } });

  console.log(`\n결과: 통과 ${pass} / 실패 ${fail}`);
  await db.$disconnect();
  process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
