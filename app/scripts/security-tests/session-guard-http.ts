// @ts-nocheck — 개발용 점검 스크립트(빌드 타입 검사 제외).
// 2026-12-03 전체 점검 2차 수정분 — 실제로 띄운 서버(next start/dev)에 로그인 쿠키로 요청해 확인한다.
//  [E] 정지·삭제 계정은 이미 로그인돼 있어도 바로 막힘, 역할 변경 반영   [D] 알림톡 관리 화면·API
//  [F-2] 최고관리자 전용 화면을 다른 역할이 열면 자기 첫 화면으로 이동   [F-3] 수수료율 조회
//  · 일회용 로컬 DB + 로컬 서버에서만 실행(운영 주소면 바로 멈춤). 시험 계정을 만들고 끝나면 지운다.
// 실행(app 폴더, 서버를 먼저 띄운 뒤):
//   KLIVEBOX_DATABASE_URL=mysql://…@127.0.0.1/<시험DB> AUTH_SECRET=<서버와 같은 값> SIM_BASE=http://localhost:3100 npx tsx --tsconfig tsconfig.json scripts/security-tests/session-guard-http.ts
//   SIM_SKIP_WAIT=1 → 60초 기다리는 확인(직접 DB 변경·역할 변경)을 건너뜀
import "../klivebox-sim-guard.cjs";
import { randomUUID } from "node:crypto";
import { encode } from "next-auth/jwt";

const dbUrl = new URL(process.env.KLIVEBOX_DATABASE_URL || "mysql://x/x");
if (!["127.0.0.1", "localhost"].includes(dbUrl.hostname)) throw new Error("로컬 DB에서만 실행합니다.");
const BASE = process.env.SIM_BASE || "";
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error("SIM_BASE 는 로컬 서버 주소여야 합니다.");
const SECRET = process.env.AUTH_SECRET || "";
if (!SECRET) throw new Error("AUTH_SECRET 이 필요합니다(시험 서버와 같은 값).");
const SKIP_WAIT = process.env.SIM_SKIP_WAIT === "1";

const { PrismaClient } = require("@/generated/prisma");
const db = new PrismaClient();
const TAG = "SGH" + randomUUID().slice(0, 6);
let pass = 0, fail = 0;
const ok = (cond: boolean, label: string, detail?: unknown) => {
  if (cond) { pass++; console.log("  ✔", label); }
  else { fail++; console.log("  ✘", label, detail === undefined ? "" : JSON.stringify(detail)?.slice(0, 400)); }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const cookieOf = async (u: any, extra: any = {}) =>
  "klivebox.session=" + (await encode({ token: { sub: u.id, role: u.role, name: u.name, email: u.email, mfaVerified: true, sellerSlug: null, brandId: null, middleAdminId: null, ...extra }, secret: SECRET, salt: "klivebox.session" }));
async function http(path: string, ck?: string | null, init: any = {}) {
  const r = await fetch(BASE + path, { redirect: "manual", ...init, headers: { ...(ck ? { cookie: ck } : {}), ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers || {}) } });
  const text = await r.text();
  let body: any = undefined;
  try { body = JSON.parse(text); } catch {}
  return { status: r.status, body, text, location: r.headers.get("location"), setCookie: r.headers.get("set-cookie") || "" };
}
const session = async (ck: string) => (await http("/api/auth/session", ck)).body;
// 화면 요청이 다른 곳으로 보내졌는지 — 응답 헤더(307) 또는 화면 안 이동 표시
function redirectTarget(r: any): string | null {
  if (r.status >= 300 && r.status < 400 && r.location) return new URL(r.location, BASE).pathname;
  const m = r.text.match(/NEXT_REDIRECT;(?:replace|push);([^;]+);/) || r.text.match(/http-equiv="refresh" content="\d+;url=([^"]+)"/);
  return m ? new URL(m[1].replace(/&amp;/g, "&"), BASE).pathname : null;
}

async function main() {
  const mk = (role: string, label: string, extra: any = {}) => db.user.create({ data: { role, name: `${TAG}-${label}`, email: `${TAG}-${label}@sim.invalid`, ...extra } });
  const uAdmin = await mk("SUPER_ADMIN", "admin");
  const uSeller = await mk("SELLER", "seller");
  const uSeller2 = await mk("SELLER", "seller2");
  const uSeller3 = await mk("SELLER", "seller3");
  const uGone = await mk("BUYER", "gone");
  const uOff = await mk("SELLER", "off", { isActive: false });
  const uBuyer = await mk("BUYER", "buyer");
  const uMid = await mk("MIDDLE_ADMIN", "mid");
  const uMidPending = await mk("MIDDLE_ADMIN", "midpending");
  const uBrand = await mk("BRAND_ADMIN", "brand");
  const sp = (u: any, n: string) => db.sellerProfile.create({ data: { userId: u.id, slug: `${TAG}-${n}`.toLowerCase(), shopName: `${TAG} ${n}`, isApproved: true } });
  const seller = await sp(uSeller, "s1"); const seller2 = await sp(uSeller2, "s2"); const seller3 = await sp(uSeller3, "s3"); await sp(uOff, "s4");
  const mid = await db.middleAdminProfile.create({ data: { userId: uMid.id, name: `${TAG} 파트너`, isApproved: true } });
  const midPending = await db.middleAdminProfile.create({ data: { userId: uMidPending.id, name: `${TAG} 승인 전`, isApproved: false } });
  const brand = await db.brandProfile.create({ data: { userId: uBrand.id, brandName: `${TAG} 브랜드` } });

  const C = {
    admin: await cookieOf(uAdmin),
    seller: await cookieOf(uSeller, { sellerSlug: seller.slug }),
    seller2: await cookieOf(uSeller2, { sellerSlug: seller2.slug }),
    seller3: await cookieOf(uSeller3, { sellerSlug: seller3.slug }),
    gone: await cookieOf(uGone),
    off: await cookieOf(uOff),
    buyer: await cookieOf(uBuyer),
    mid: await cookieOf(uMid, { middleAdminId: mid.id }),
    midPending: await cookieOf(uMidPending, { middleAdminId: midPending.id }),
    brand: await cookieOf(uBrand, { brandId: brand.id }),
  };
  const SELLER_API = "/api/seller/bank-account";

  // ── [E] 정지 계정 ────────────────────────────────────
  console.log("\n[E] 정지 계정 — 이미 로그인돼 있어도 막힘");
  ok((await session(C.seller))?.user?.role === "SELLER" && (await http(SELLER_API, C.seller)).status === 200, "정지 전: 셀러 로그인 상태 정상, 셀러 API 200");
  ok((await session(C.admin))?.user?.role === "SUPER_ADMIN", "최고관리자 로그인 상태 정상");
  {
    const t = await http("/api/admin/users/toggle", C.admin, { method: "POST", body: JSON.stringify({ userId: uSeller.id, isActive: false }) });
    ok(t.status === 200, "최고관리자가 셀러를 정지 → 200", t.body);
    const s = await http("/api/auth/session", C.seller);
    ok(!s.body?.user, "정지 직후: 같은 로그인 쿠키로 로그인 상태 조회 → 로그아웃 상태", s.body);
    ok(/authjs\.session-token=;/.test(s.setCookie) || /Max-Age=0/i.test(s.setCookie), "서버가 로그인 쿠키를 지움", s.setCookie.slice(0, 120));
    const a = await http(SELLER_API, C.seller);
    ok(a.status === 401 || a.status === 403, `정지 직후: 셀러 API → ${a.status}(예전에는 200)`, a.body);
    const p = await http("/seller", C.seller);
    ok(redirectTarget(p) === "/auth/login", "정지 직후: 셀러 화면 → 로그인 화면으로 이동", { status: p.status, to: redirectTarget(p) });
  }
  {
    const self = await http("/api/admin/users/toggle", C.admin, { method: "POST", body: JSON.stringify({ userId: uAdmin.id, isActive: false }) });
    ok(self.status === 400 && (await session(C.admin))?.user?.role === "SUPER_ADMIN", "최고관리자가 본인 계정 정지 → 400, 로그인 유지", self.body);
    const t = await http("/api/admin/users/toggle", C.admin, { method: "POST", body: JSON.stringify({ userId: uSeller.id, isActive: true }) });
    ok(t.status === 200 && (await http(SELLER_API, C.seller)).status === 200, "정지 해제 → 바로 다시 사용 가능");
  }
  ok(!(await session(C.off))?.user && [401, 403].includes((await http(SELLER_API, C.off)).status), "처음부터 정지 상태인 계정의 로그인 쿠키 → 막힘");
  {
    // 파트너 관리 화면의 '사용 중지'
    ok((await session(C.mid))?.user?.role === "MIDDLE_ADMIN", "파트너 로그인 상태 정상");
    const t = await http("/api/admin/middle-admins", C.admin, { method: "PUT", body: JSON.stringify({ middleAdminId: mid.id, isActive: false }) });
    ok(t.status === 200 && !(await session(C.mid))?.user, "파트너 관리에서 사용 중지 → 그 파트너 로그인 바로 막힘", t.body);
    await http("/api/admin/middle-admins", C.admin, { method: "PUT", body: JSON.stringify({ middleAdminId: mid.id, isActive: true }) });
    ok((await session(C.mid))?.user?.role === "MIDDLE_ADMIN", "다시 사용 → 바로 복구");
  }
  if (!SKIP_WAIT) {
    console.log("  … DB 를 직접 바꾼 경우(다른 경로의 정지·역할 변경·삭제) 확인 — 60초 기다림");
    ok((await session(C.seller2))?.user?.role === "SELLER" && (await session(C.seller3))?.user?.role === "SELLER" && !!(await session(C.gone))?.user, "변경 전: 세 계정 모두 로그인 상태");
    await db.user.update({ where: { id: uSeller2.id }, data: { isActive: false } }); // 정지 API 를 거치지 않은 정지
    await db.user.update({ where: { id: uSeller3.id }, data: { role: "BUYER" } });   // 역할 변경
    await db.user.delete({ where: { id: uGone.id } });                                // 계정 삭제
    const early = (await session(C.seller2))?.user?.role;
    console.log(`    (직후 조회: ${early ?? "로그아웃"} — 60초 안에는 보관한 값을 쓸 수 있음)`);
    await sleep(62_000);
    ok(!(await session(C.seller2))?.user && [401, 403].includes((await http(SELLER_API, C.seller2)).status), "직접 정지된 계정 → 60초 뒤 막힘");
    const s3 = await session(C.seller3);
    ok(s3?.user?.role === "BUYER", "역할이 바뀐 계정 → 60초 뒤 새 역할(구매자)로 반영", s3?.user);
    ok([401, 403].includes((await http(SELLER_API, C.seller3)).status), "역할이 바뀐 계정 → 셀러 API 막힘");
    ok(!(await session(C.gone))?.user, "삭제된 계정 → 60초 뒤 막힘");
    ok((await session(C.seller))?.user?.role === "SELLER" && (await session(C.admin))?.user?.role === "SUPER_ADMIN", "다른 정상 계정은 그대로 로그인 상태");
  }

  // ── [D] 알림톡 관리 ──────────────────────────────────
  console.log("\n[D] 알림톡 관리 — 실제 서버");
  for (const [who, label] of [["mid", "파트너"], ["midPending", "승인 전 파트너"], ["seller", "셀러"], ["buyer", "구매자"]] as const) {
    const st = [
      (await http("/api/admin/alimtalk", C[who])).status,
      (await http("/api/admin/alimtalk/price", C[who])).status,
      (await http("/api/admin/alimtalk/templates", C[who])).status,
      (await http("/api/admin/alimtalk/templates/register", C[who])).status,
      (await http("/api/admin/alimtalk/templates", C[who], { method: "POST", body: "{}" })).status,
      (await http("/api/admin/alimtalk/templates/test", C[who], { method: "POST", body: "{}" })).status,
    ];
    ok(st.every((s) => s === 403), `${label}: 알림톡 조회·연결 저장·테스트 발송 모두 403`, st);
  }
  ok((await http("/api/admin/alimtalk", null)).status === 401, "비로그인: 알림톡 사용량 조회 401");
  ok((await http("/api/admin/alimtalk", C.admin)).status === 200 && (await http("/api/admin/alimtalk/price", C.admin)).status === 200 && (await http("/api/admin/alimtalk/templates", C.admin)).status === 200, "최고관리자: 알림톡 조회 200(그대로)");
  {
    const m = await http("/admin/alimtalk", C.mid);
    ok(redirectTarget(m) === "/middle", "파트너가 알림톡 관리 화면을 열면 → 파트너 첫 화면으로 이동", { status: m.status, to: redirectTarget(m) });
    const a = await http("/admin/alimtalk", C.admin);
    ok(a.status === 200 && !redirectTarget(a), "최고관리자: 알림톡 관리 화면 정상", { status: a.status, to: redirectTarget(a) });
  }

  // ── [F-2] 최고관리자 전용 화면 ─────────────────────────
  console.log("\n[F-2] 최고관리자 전용 화면 7곳"); // /admin/live-products 는 2026-12-03 메뉴를 없애 /admin/products 로 보내므로 뺐다.
  const pages = ["/admin/contact-settings", "/admin/inquiries", "/admin/products/edit/x", "/admin/seller-rates", "/admin/site/footer", "/admin/support/chatbot", "/admin/tax/print/settlement"];
  const home = { seller: "/seller", mid: "/middle", brand: "/brand", buyer: "/" } as Record<string, string>;
  for (const [who, label] of [["seller", "셀러"], ["mid", "파트너"], ["brand", "브랜드"], ["buyer", "구매자"]] as const) {
    const bad: string[] = [];
    for (const p of pages) {
      const r = await http(p, C[who]);
      const to = redirectTarget(r);
      // 브랜드 계정을 쓰지 않는 서비스(K 라이브 박스)는 공통 틀이 먼저 "/" 로 보낸다
      if (!(to === home[who] || (who === "brand" && to === "/"))) bad.push(`${p}→${to ?? "그대로 열림(" + r.status + ")"}`);
    }
    ok(bad.length === 0, `${label}: 7곳 모두 자기 첫 화면으로 이동(예전에는 화면 틀이 열림)`, bad);
  }
  {
    const bad: string[] = [];
    for (const p of pages) { const r = await http(p, null); if (redirectTarget(r) !== "/auth/login") bad.push(`${p}→${redirectTarget(r)}`); }
    ok(bad.length === 0, "비로그인: 7곳 모두 로그인 화면으로 이동", bad);
    const bad2: string[] = [];
    for (const p of pages) { const r = await http(p, C.admin); if (r.status !== 200 || redirectTarget(r)) bad2.push(`${p}=${r.status}→${redirectTarget(r)}`); }
    ok(bad2.length === 0, "최고관리자: 7곳 모두 정상으로 열림(그대로)", bad2);
  }

  // ── [F-1]·[F-3] ─────────────────────────────────────
  console.log("\n[F-1]·[F-3] 실제 서버");
  { const r = await http("/api/middle/settlements", C.mid); ok(r.status === 200 && Array.isArray(r.body?.settlements), "파트너 정산 조회 200(예전에는 500)", { status: r.status }); }
  ok((await http("/api/admin/platform-fees", null)).status === 401, "비로그인: 수수료율 조회 401(예전에는 200)");
  ok((await http("/api/admin/platform-fees", C.buyer)).status === 403, "구매자: 수수료율 조회 403");
  ok((await http("/api/admin/platform-fees", C.admin)).status === 200, "최고관리자: 수수료율 조회 200");
  ok((await http("/api/admin/mentor-commission-rate", null)).status === 401 && (await http("/api/admin/mentor-commission-rate", C.admin)).status === 200, "멘토 커미션율 조회: 비로그인 401, 최고관리자 200");

  // ── 정리 ─────────────────────────────────────────────
  await db.brandProfile.deleteMany({ where: { id: brand.id } });
  await db.middleAdminProfile.deleteMany({ where: { id: { in: [mid.id, midPending.id] } } });
  await db.sellerProfile.deleteMany({ where: { slug: { startsWith: TAG.toLowerCase() } } });
  await db.user.deleteMany({ where: { email: { startsWith: TAG } } });
  console.log(`\n결과: 통과 ${pass} / 실패 ${fail}`);
  await db.$disconnect();
  process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
