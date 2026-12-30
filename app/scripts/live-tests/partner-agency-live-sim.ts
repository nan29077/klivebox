// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외).
// 2026-12-08 파트너·에이전시 라이브 채널 + 에이전시 복수 파트너 소속 시뮬레이션
//  · 실제 서버 코드(lib·route.ts)를 그대로 불러 일회용 로컬 DB 에서 돌린다(로그인 세션만 가짜)
//  · 운영 DB 주소면 바로 멈춘다
// 실행(app 폴더): KLIVEBOX_DATABASE_URL=mysql://root:simpw@localhost:3307/klivebox_sim npx tsx --tsconfig tsconfig.json scripts/live-tests/partner-agency-live-sim.ts
import "../klivebox-sim-guard.cjs";
import { randomUUID } from "node:crypto";

const dbUrl = new URL(process.env.KLIVEBOX_DATABASE_URL || "mysql://x/x");
if (!["127.0.0.1", "localhost"].includes(dbUrl.hostname)) throw new Error("시뮬레이션은 로컬 DB에서만 실행합니다.");
process.env.AUTH_SECRET = process.env.AUTH_SECRET || "sim-secret";
for (const k of Object.keys(process.env)) if (k.startsWith("AWS_")) delete process.env[k]; // IVS 호출 방지

let SESSION: any = null;
const noopProxy = new Proxy({}, { get: (_t, k) => (k === "__esModule" ? true : async () => undefined) });
{
  const Module = require("node:module");
  const origLoad = Module._load;
  Module._load = function (request: string, ...rest: unknown[]) {
    if (request === "server-only") return {};
    if (request === "next/headers") return { headers: () => new Headers(), cookies: () => ({ get: () => undefined }) };
    if (request === "@/lib/auth") return { auth: async () => SESSION, signIn: async () => {}, signOut: async () => {}, handlers: {} };
    if (request === "@/lib/alimtalkTriggers" || request === "@/lib/notifications" || request === "@/lib/buyerOrderNotify" || request === "@/lib/liveNotify") return noopProxy;
    return origLoad.call(this, request, ...rest);
  };
  const React = require("react");
  if (typeof React.cache !== "function") React.cache = (fn: unknown) => fn;
}

const { prisma } = require("@/lib/prisma");
const lc = require("@/lib/liveChannel");
const pa = require("@/lib/partnerAgency");
const { partnerOrderShares, getPlatformFees, getSellerSettlementSummary } = require("@/lib/settlement");
const { agencyLedger } = require("@/lib/agencyLedger");
const { liveProductProblemList } = require("@/lib/productAccess");
const { signChannelToken, verifyChannelToken, verifyImpersonationToken } = require("@/lib/impersonation");
const livePoints = require("@/lib/livePoints");

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}`, detail === undefined ? "" : JSON.stringify(detail));
  }
}
const uid = () => randomUUID().replace(/-/g, "").slice(0, 12);
const db = prisma as any;

async function json(res: Response) {
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
function req(url: string, method: string, body?: any) {
  return new Request(`http://localhost${url}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }) as any;
}

async function mkUser(role: string, name: string) {
  return prisma.user.create({ data: { email: `${uid()}@sim.local`, name, role, isActive: true } });
}
async function mkSeller(name: string, opts: { middleAdminId?: string | null; agencyId?: string | null } = {}) {
  const u = await mkUser("SELLER", name);
  const p = await prisma.sellerProfile.create({ data: { userId: u.id, slug: `s-${uid()}`, shopName: name, isApproved: true, ...(opts.middleAdminId ? { middleAdminId: opts.middleAdminId } : {}) } });
  if (opts.agencyId) await db.mallSellerTag.create({ data: { userId: u.id, agencyId: opts.agencyId } });
  return { user: u, profile: p };
}
async function mkOrder(sellerId: string, product: any, qty = 1, extra: any = {}) {
  const sale = Number(product.basePrice) * qty;
  const o = await prisma.order.create({
    data: {
      orderNumber: `SIM${uid()}`,
      sellerId,
      totalAmount: sale,
      finalAmount: sale,
      paymentStatus: "COMPLETED",
      status: "PAID",
      paidAt: new Date(Date.now() - 40 * 86400_000),
      sellerFeeRateSnap: 5,
      ...extra,
      items: {
        create: [{
          productId: product.id,
          productName: product.name,
          price: product.basePrice,
          quantity: qty,
          totalPrice: sale,
          supplyPriceSnap: product.supplyPrice,
          priceModelSnap: "SUPPLY",
          sellerFeeRateSnap: 5,
          isSellerProductSnap: false,
          // 실제 주문과 같게: 파트너 상품은 수취인(파트너)을 기록한다
          ...(product.middleAdminId ? { recipientRole: "MIDDLE_ADMIN", recipientId: product.middleAdminId } : {}),
        }],
      },
    },
  });
  return o;
}

async function main() {
  console.log("── 준비: 파트너 P1·P2, 에이전시 A, 셀러 S1(P1+A)·S2(A 독립)·S3(P1만), 상품");
  const pu = await mkUser("MIDDLE_ADMIN", "파트너1");
  const P1 = await prisma.middleAdminProfile.create({ data: { userId: pu.id, name: "파트너1", companyName: "P1컴퍼니", isApproved: true } });
  const pu2 = await mkUser("MIDDLE_ADMIN", "파트너2");
  const P2 = await prisma.middleAdminProfile.create({ data: { userId: pu2.id, name: "파트너2", companyName: "P2컴퍼니", isApproved: true } });
  await db.kliveboxPartnerSplit.upsert({ where: { middleAdminId: P1.id }, create: { middleAdminId: P1.id, partnerRate: 30 }, update: { partnerRate: 30 } });
  const au = await mkUser("BUYER", "에이전시A");
  const A = await db.mallAgency.create({ data: { name: "에이전시A", code: `AG${uid().slice(0, 6).toUpperCase()}`, isActive: true } });
  await db.kliveboxAgencyAccount.create({ data: { agencyId: A.id, userId: au.id, status: "APPROVED" } });
  await db.kliveboxAgencyPartner.create({ data: { id: `pa_${A.id}`, agencyId: A.id, middleAdminId: P1.id, rate: 3, status: "APPROVED", code: `PL${uid().slice(0, 6).toUpperCase()}`, origin: "PARTNER", isHome: true } });
  const S1 = await mkSeller("셀러1", { middleAdminId: P1.id, agencyId: A.id });
  const S2 = await mkSeller("셀러2", { agencyId: A.id });
  const S3 = await mkSeller("셀러3", { middleAdminId: P1.id });
  const S4 = await mkSeller("셀러4(무소속)");
  const cat = await db.category.findFirst().catch(() => null) ?? (await db.category.create({ data: { name: "시뮬", slug: `c-${uid()}` } }).catch(() => null));
  const prodBase = (name: string, price: number, supply: number, extra: any = {}) =>
    prisma.product.create({ data: { name, slug: `p-${uid()}`, basePrice: price, supplyPrice: supply, priceModel: "SUPPLY", isActive: true, isApproved: true, totalStock: 100, ...(cat ? { categoryId: cat.id } : {}), ...extra } });
  const I1 = await prodBase("본사 세럼", 30000, 21000);
  const PP1 = await prodBase("P1 크림", 20000, 12000, { middleAdminId: P1.id });
  const PP2 = await prodBase("P2 토너", 10000, 6000, { middleAdminId: P2.id });

  console.log("── 1단계: 에이전시 복수 파트너 소속");
  {
    const before = await pa.agencyLinks(A.id);
    check("기존 연결 1개(P1, 승인)", before.length === 1 && before[0].middleAdminId === P1.id);
    const { partnerCodeOf } = require("@/lib/partnerLink");
    const code2 = await partnerCodeOf(prisma, pu2.id);
    check("P2 파트너 코드 발급", !!code2, code2);
    await pa.requestAgencyPartner(A.id, code2, au.id);
    const pend = await pa.listPartnerAgencies(P2.id);
    check("P2 의 에이전시 목록에 승인 대기로 보임", pend.some((r) => r.agency?.id === A.id && r.status === "PENDING"), pend.map((r) => r.status));
    await pa.decidePartnerAgencyLink(P2.id, A.id, { action: "APPROVE", rate: 4 }, pu2.id);
    const after = await pa.agencyLinks(A.id);
    check("P2 승인 후 연결 2개", after.length === 2);
    const l2 = after.find((l) => l.middleAdminId === P2.id);
    check("P2 연결에 셀러 가입 코드·수수료 4%", !!l2?.code && l2.rate === 4, l2);
    const join = await pa.resolveAgencyJoinCode(prisma, l2.code);
    check("P2 연결 코드로 가입하면 에이전시A + P2 소속", join?.agency?.id === A.id && join?.middleAdminId === P2.id, join);
  }

  console.log("── 2단계: 채널 준비(방송실·숨김·지갑)");
  check("라이브 채널 표 준비됨", await lc.liveChannelReady());

  const costs = require("@/app/api/admin/live-costs/route");
  const costsUrl = "http://localhost/api/admin/live-costs";
  const adjust = (body: object) => costs.POST(new Request(costsUrl, { method: "POST", body: JSON.stringify(body) }));
  const grant = (sellerId: string, amount: number) => adjust({ action: "grant", sellerId, amount, memo: "자체 송출 포인트 검사" });
  SESSION = { user: { id: S1.user.id, role: "SELLER" } };
  check("셀러는 포인트를 직접 지급할 수 없음", (await grant(S1.profile.id, 500)).status === 403);
  const manager = await mkUser("SUPER_ADMIN", "포인트 관리자");
  SESSION = { user: { id: manager.id, role: "SUPER_ADMIN" } };
  for (const [hostType, hostId] of [["PARTNER", P1.id], ["AGENCY", A.id]]) {
    const res = await adjust({ action: "prepare_wallet", hostType, hostId });
    check(hostType + " 첫 방송 전 채널 지갑 준비", res.ok && !!(await res.json()).sellerId);
  }
  const pSlots = await lc.ensureSlots("PARTNER", P1.id);
  const aSlots = await lc.ensureSlots("AGENCY", A.id);
  check("파트너 방송실 기본 5개", pSlots.length === 5, pSlots.length);
  check("에이전시 방송실 기본 5개", aSlots.length === 5, aSlots.length);
  const again = await lc.ensureSlots("PARTNER", P1.id);
  check("다시 불러도 더 만들지 않음", again.length === 5);
  const pSlot1 = pSlots[0].sellerId;
  const pSlot2 = pSlots[1].sellerId;
  const aSlot1 = aSlots[0].sellerId;
  const accounts = (await (await costs.GET(new Request(costsUrl))).json()).sellers;
  for (const [name, id] of [["셀러", S1.profile.id], ["파트너", pSlot1], ["에이전시", aSlot1]]) {
    check(name + " 첫 송출 전 포인트 대상에 표시", accounts.some((s: any) => s.sellerId === id));
    const before = await livePoints.walletBalance(id);
    const result = await grant(id, 500);
    check(name + " 자체 송출 포인트 지급", result.ok && (await livePoints.walletBalance(id)) === before + 500);
    check(name + " 포인트 조정", result.ok && (await grant(id, -500)).ok && (await livePoints.walletBalance(id)) === before);
  }
  SESSION = null;
  const pProf = await prisma.sellerProfile.findUnique({ where: { id: pSlot1 } });
  check("파트너 방송실은 파트너 소속(배분율 100%)", pProf.middleAdminId === P1.id && Number((await db.kliveboxPartnerSellerSplit.findUnique({ where: { sellerId: pSlot1 } })).partnerRate) === 100);
  const aProf = await prisma.sellerProfile.findUnique({ where: { id: aSlot1 } });
  const aTag = await db.mallSellerTag.findUnique({ where: { userId: aProf.userId } });
  check("에이전시 방송실은 파트너·에이전시 소속 없음", !aProf.middleAdminId && !aTag);
  const slotUser = await prisma.user.findUnique({ where: { id: pProf.userId } });
  check("방송실 계정은 비밀번호 없음(일반 로그인 불가)", !slotUser.password);
  const hostSellers = await lc.hostSellerIds("PARTNER", P1.id);
  check("파트너 소속 셀러 목록에 방송실 제외(S1·S3만)", hostSellers.length === 2 && hostSellers.includes(S1.profile.id) && hostSellers.includes(S3.profile.id), hostSellers);
  const agencySellers = await lc.hostSellerIds("AGENCY", A.id);
  check("에이전시 소속 셀러 S1·S2", agencySellers.length === 2 && agencySellers.includes(S2.profile.id));
  check("지갑: 방송실 2 → 방송실 1", (await lc.walletSellerId(pSlot2)) === pSlot1);
  check("지갑: 일반 셀러는 자기 자신", (await lc.walletSellerId(S1.profile.id)) === S1.profile.id);
  await livePoints.adjustLivePoints({ sellerId: pSlot2, amount: 50000, memo: "sim" });
  const w1 = await prisma.sellerProfile.findUnique({ where: { id: pSlot1 }, select: { livePointBalance: true } });
  const w2 = await prisma.sellerProfile.findUnique({ where: { id: pSlot2 }, select: { livePointBalance: true } });
  check("방송실 2에 지급해도 채널 지갑(방송실 1)에 들어감", Number(w1.livePointBalance) === 50000 && Number(w2.livePointBalance) === 0, [w1, w2]);
  check("방송실 2 잔액 조회 = 지갑 잔액", (await livePoints.walletBalance(pSlot2)) === 50000);

  console.log("── 동시 방송 수(최고관리자)");
  await lc.setHostMaxConcurrent("PARTNER", P1.id, 7, null);
  check("7로 늘리면 방송실 7개", (await lc.ensureSlots("PARTNER", P1.id)).length === 7);
  await lc.setHostMaxConcurrent("PARTNER", P1.id, 3, null);
  const shrunk = await lc.ensureSlots("PARTNER", P1.id);
  check("3으로 줄이면 4~7번은 '사용 안 함'(지우지 않음)", shrunk.length === 7 && shrunk.filter((s) => s.locked).length === 4);
  let lockErr: any = null;
  try {
    await lc.slotUserId("PARTNER", P1.id, 5);
  } catch (e) {
    lockErr = e;
  }
  check("사용 안 함 방송실은 들어갈 수 없음", !!lockErr);
  let badMax: any = null;
  try {
    await lc.setHostMaxConcurrent("PARTNER", P1.id, 0, null);
  } catch (e) {
    badMax = e;
  }
  check("동시 방송 수 0은 거절", !!badMax);
  await lc.setHostMaxConcurrent("PARTNER", P1.id, 5, null);

  console.log("── 방송실 들어가기 토큰");
  {
    const t = signChannelToken(slotUser.id, pu.id);
    const v = verifyChannelToken(t);
    check("토큰 확인: 방송실 계정 + 돌아갈 계정", v?.userId === slotUser.id && v?.back === pu.id);
    check("채널 토큰은 임시 로그인 토큰으로 쓸 수 없음", verifyImpersonationToken(t) === null);
    check("변조된 토큰은 거절", verifyChannelToken(t.slice(0, -2) + "xx") === null);
    SESSION = { user: { id: pu.id, role: "MIDDLE_ADMIN", middleAdminId: P1.id } };
    const enter = require("@/app/api/live-channel/enter/route");
    const r = await json(await enter.POST(req("/api/live-channel/enter", "POST", { slotNo: 1 })));
    check("파트너가 방송실 1 들어가기 토큰 받음", r.status === 200 && verifyChannelToken(r.body.token)?.userId === slotUser.id, r);
    SESSION = { user: { id: S1.user.id, role: "SELLER" } };
    const r2 = await json(await enter.POST(req("/api/live-channel/enter", "POST", { slotNo: 1 })));
    check("일반 셀러는 방송실에 들어갈 수 없음", r2.status >= 400, r2);
    SESSION = { user: { id: slotUser.id, role: "SELLER", channelBack: pu.id } };
    const exit = require("@/app/api/live-channel/exit/route");
    const r3 = await json(await exit.POST());
    check("방송실에서 돌아가기 → 파트너 계정 토큰, /middle/live", r3.status === 200 && verifyChannelToken(r3.body.token)?.userId === pu.id && r3.body.href === "/middle/live", r3);
    SESSION = { user: { id: au.id, role: "BUYER" } };
    const r4 = await json(await enter.POST(req("/api/live-channel/enter", "POST", { slotNo: 2 })));
    check("에이전시가 자기 방송실 2 들어가기", r4.status === 200, r4);
    SESSION = { user: { id: S1.user.id, role: "SELLER" } };
    const r5 = await json(await exit.POST());
    check("방송실 세션이 아니면 돌아가기 거절", r5.status === 400);
  }

  console.log("── 채널 상품 담기");
  await lc.setChannelProducts("PARTNER", P1.id, { add: [I1.id, PP1.id] });
  let p2err: any = null;
  try {
    await lc.setChannelProducts("PARTNER", P1.id, { add: [PP2.id] });
  } catch (e) {
    p2err = e;
  }
  check("파트너 채널: 다른 파트너 상품은 못 담음", !!p2err);
  const shopCount = await prisma.sellerShopProduct.count({ where: { sellerId: { in: pSlots.slice(0, 5).map((s) => s.sellerId) }, productId: { in: [I1.id, PP1.id] }, isApproved: true } });
  check("파트너 채널 상품이 방송실 5개 모두에 담김(10줄)", shopCount === 10, shopCount);
  await lc.setChannelProducts("AGENCY", A.id, { add: [I1.id, PP1.id, PP2.id] });
  const aList = await lc.listChannelProducts("AGENCY", A.id);
  check("에이전시 채널: 본사 + 소속 파트너(P1·P2) 상품 담김", aList.filter((p) => p.added).length === 3, aList.map((p) => [p.name, p.added]));
  const probA = await liveProductProblemList(aSlot1, [PP1.id, PP2.id, I1.id]);
  check("에이전시 방송실은 소속 파트너 상품을 방송에 올릴 수 있음", probA.length === 0, probA);
  const probS4 = await liveProductProblemList(S4.profile.id, [PP1.id]);
  check("무소속 셀러는 파트너 상품을 못 올림(기존 규칙 그대로)", probS4.length === 1, probS4);
  await lc.setChannelProducts("AGENCY", A.id, { remove: [PP2.id] });
  check("상품 빼기 → 모든 방송실에서 빠짐", (await prisma.sellerShopProduct.count({ where: { productId: PP2.id } })) === 0);

  console.log("── 개인 방송 허용(한 곳이라도 끄면 막힘)");
  check("처음에는 S1 개인 방송 허용", (await lc.personalLiveBlock(S1.profile.id)) === null);
  await lc.saveHostSeller("PARTNER", P1.id, { sellerId: S1.profile.id, personalLive: false });
  check("파트너가 S1 끄면 막힘", !!(await lc.personalLiveBlock(S1.profile.id)));
  check("S3(같은 파트너)는 여전히 허용", (await lc.personalLiveBlock(S3.profile.id)) === null);
  await lc.saveHostDefaults("AGENCY", A.id, { personalLiveDefault: false }, null);
  check("에이전시 기본값 끔 → S2 막힘", !!(await lc.personalLiveBlock(S2.profile.id)));
  await lc.saveHostSeller("AGENCY", A.id, { sellerId: S2.profile.id, personalLive: true });
  check("에이전시가 S2만 허용(셀러별 값 우선) → 풀림", (await lc.personalLiveBlock(S2.profile.id)) === null);
  await lc.saveHostSeller("PARTNER", P1.id, { sellerId: S1.profile.id, personalLive: null });
  check("파트너 S1 기본값으로 → 그래도 에이전시 기본값 끔이라 막힘", !!(await lc.personalLiveBlock(S1.profile.id)));
  check("방송실은 개인 방송 제한 대상 아님", (await lc.personalLiveBlock(pSlot1)) === null);
  let badSeller: any = null;
  try {
    await lc.saveHostSeller("PARTNER", P1.id, { sellerId: S2.profile.id, personalLive: false });
  } catch (e) {
    badSeller = e;
  }
  check("소속이 아닌 셀러 설정은 거절", !!badSeller);

  console.log("── 라이브 만들기·시작(실제 /api/live 처리 코드)");
  const live = require("@/app/api/live/route");
  SESSION = { user: { id: S1.user.id, role: "SELLER" } };
  const blocked = await json(await live.POST(req("/api/live", "POST", { action: "create", title: "S1 개인", productIds: [] })));
  check("개인 방송 막힌 S1 은 방송 만들기 거절(403)", blocked.status === 403, blocked);
  await lc.saveHostDefaults("AGENCY", A.id, { personalLiveDefault: true }, null);
  const own = await json(await live.POST(req("/api/live", "POST", { action: "create", title: "S1 개인", productIds: [] })));
  check("허용하면 S1 개인 방송 만들기 성공", own.status === 200, own);
  await lc.saveHostDefaults("PARTNER", P1.id, { appearRateDefault: 10 }, null);
  await lc.saveHostSeller("AGENCY", A.id, { sellerId: S2.profile.id, appearRate: 20 });
  SESSION = { user: { id: slotUser.id, role: "SELLER", channelBack: pu.id } };
  const notMine = await json(await live.POST(req("/api/live", "POST", { action: "create", title: "채널", appearSellerId: S2.profile.id, productIds: [] })));
  check("파트너 방송실: 소속 아닌 셀러(S2)는 진행 셀러로 못 고름", notMine.status === 400, notMine);
  const ch = await json(await live.POST(req("/api/live", "POST", { action: "create", title: "P1 채널 방송", appearSellerId: S1.profile.id, productIds: [I1.id, PP1.id] })));
  check("파트너 방송실: S1 진행 + 채널 상품으로 만들기 성공", ch.status === 200, ch);
  const chId = ch.body.live?.id;
  check("진행 셀러 기록됨", (await lc.appearanceOfLive(chId)) === S1.profile.id);
  // S1 개인 방송을 LIVE 로 → 채널 방송 시작은 막혀야 함
  SESSION = { user: { id: S1.user.id, role: "SELLER" } };
  const ownStart = await json(await live.POST(req("/api/live", "POST", { action: "start", liveId: own.body.live.id })));
  check("S1 개인 방송 시작", ownStart.status === 200, ownStart);
  SESSION = { user: { id: slotUser.id, role: "SELLER", channelBack: pu.id } };
  const chStartBusy = await json(await live.POST(req("/api/live", "POST", { action: "start", liveId: chId })));
  check("S1 이 개인 방송 중이면 채널 방송 시작 거절(한 셀러 한 방송)", chStartBusy.status === 409, chStartBusy);
  await prisma.liveStream.update({ where: { id: own.body.live.id }, data: { status: "ENDED", endedAt: new Date() } });
  const chStart = await json(await live.POST(req("/api/live", "POST", { action: "start", liveId: chId })));
  check("개인 방송이 끝나면 채널 방송 시작", chStart.status === 200, chStart);
  SESSION = { user: { id: S1.user.id, role: "SELLER" } };
  const own2 = await json(await live.POST(req("/api/live", "POST", { action: "create", title: "S1 개인2", productIds: [] })));
  const own2Start = await json(await live.POST(req("/api/live", "POST", { action: "start", liveId: own2.body.live?.id })));
  check("채널 방송에 출연 중이면 개인 방송 시작 거절", own2Start.status === 409, own2Start);
  // 다른 방송실에서 S1 을 또 고르면 거절
  const slot2User = (await prisma.sellerProfile.findUnique({ where: { id: pSlot2 } })).userId;
  SESSION = { user: { id: slot2User, role: "SELLER", channelBack: pu.id } };
  const dup = await json(await live.POST(req("/api/live", "POST", { action: "create", title: "중복", appearSellerId: S1.profile.id, productIds: [] })));
  check("다른 방송실에서 같은 셀러(방송 중) 고르기 거절", dup.status === 409, dup);
  const noAppear = await json(await live.POST(req("/api/live", "POST", { action: "create", title: "진행 없음", productIds: [I1.id] })));
  check("진행 셀러 없이 방송 만들기 가능(동시 방송 2)", noAppear.status === 200, noAppear);
  const noStart = await json(await live.POST(req("/api/live", "POST", { action: "start", liveId: noAppear.body.live?.id })));
  check("방송실 2 동시 방송 시작", noStart.status === 200, noStart);

  console.log("── 정산: 파트너 채널(본사 공급 상품 3%·에이전시 2% 없음·출연 수수료 차감)");
  const fees = await getPlatformFees();
  const o1 = await mkOrder(pSlot1, I1, 1);
  await lc.recordAppearanceOrder(o1.id, pSlot1, chId);
  const rec = await db.kliveboxAppearanceOrder.findUnique({ where: { orderId: o1.id } });
  check("주문 당시 출연 수수료 10% 기록", rec && Number(rec.rate) === 10 && rec.appearSellerId === S1.profile.id, rec);
  // %를 바꿔도 지난 주문은 그대로
  await lc.saveHostDefaults("PARTNER", P1.id, { appearRateDefault: 50 }, null);
  const shares = await partnerOrderShares(P1.id, fees);
  const sh = shares.find((x) => x.order.id === o1.id);
  // 30,000 공급 21,000 → 셀러 몫 9,000, 수수료 30,000×5%×1.1 = 1,650, 추가 수수료 3% = 900
  // 파트너 몫 = 9,000 − 1,650 + 900 = 8,250 / 순이익 = 9,000 − 1,650 = 7,350 → 출연 10% = 735 → 정산 7,515
  check("파트너 몫 8,250원(셀러 몫 − 수수료 + 추가 수수료 3%)", sh?.share === 8250, sh);
  check("에이전시 2% 없음", sh?.agencyFee === 0, sh);
  check("출연 수수료 735원(주문 당시 10%, 나중에 바꾼 50% 아님)", sh?.appearFee === 735, sh);
  check("파트너 정산액 7,515원", sh?.settle === 7515, sh);
  const s1sum = await getSellerSettlementSummary(S1.profile.id, fees);
  const ap = s1sum.orders.filter((x) => x.kind === "APPEARANCE");
  check("S1 정산에 '채널 출연 수수료' 735원 한 줄", ap.length === 1 && ap[0].settlementAmount === 735 && /채널 출연 수수료/.test(ap[0].productNames[0]), ap);
  check("S1 출연 수수료 합계 735 · 판매 금액에는 안 들어감", s1sum.appearanceTotal === 735 && s1sum.totalGrossAmount === 0, { t: s1sum.appearanceTotal, g: s1sum.totalGrossAmount });
  check("정산일 지난 주문 → 출금 가능에 포함", s1sum.withdrawableAmount === 735, s1sum.withdrawableAmount);
  const slotSum = await getSellerSettlementSummary(pSlot1, fees);
  check("파트너 방송실 자체 셀러 정산은 0원", slotSum.availableTotal === 0, slotSum.availableTotal);

  console.log("── 정산: 에이전시 채널(파트너 몫·2% 없음, 파트너 상품은 파트너 원가·몫만)");
  await lc.saveHostDefaults("PARTNER", P1.id, { appearRateDefault: 10 }, null);
  const aSlotUser = aProf.userId;
  SESSION = { user: { id: aSlotUser, role: "SELLER", channelBack: au.id } };
  const ach = await json(await live.POST(req("/api/live", "POST", { action: "create", title: "A 채널", appearSellerId: S2.profile.id, productIds: [I1.id, PP1.id] })));
  check("에이전시 방송실: S2 진행으로 만들기", ach.status === 200, ach);
  await json(await live.POST(req("/api/live", "POST", { action: "start", liveId: ach.body.live?.id })));
  const o2 = await mkOrder(aSlot1, I1, 1);
  await lc.recordAppearanceOrder(o2.id, aSlot1, null); // 방송 id 없이 → 그 방송실의 방송 중 라이브로 기록
  const o3 = await mkOrder(aSlot1, PP1, 1);
  await lc.recordAppearanceOrder(o3.id, aSlot1, ach.body.live?.id);
  const earn = await lc.channelOrderEarnings("AGENCY", A.id);
  const e2 = earn.find((x) => x.orderId === o2.id);
  const e3 = earn.find((x) => x.orderId === o3.id);
  // o2: 30,000 본사 → 셀러 몫 9,000 − 1,650 = 7,350, 출연 20% = 1,470 → 에이전시 5,880
  check("에이전시 채널 본사 상품: 7,350 − 출연 1,470 = 5,880", e2?.amount === 5880 && e2?.appearFee === 1470, e2);
  // o3: 20,000 P1 상품(원가 12,000, 셀러 몫 8,000) → P1 몫 30% 2,400, 남은 5,600 − 수수료 1,100 = 4,500, 출연 20% = 900 → 3,600
  check("에이전시 채널 파트너 상품: 4,500 − 출연 900 = 3,600", e3?.amount === 3600 && e3?.appearFee === 900, e3);
  const p1shares = await partnerOrderShares(P1.id, fees);
  const p1o3 = p1shares.find((x) => x.order.id === o3.id);
  check("P1 은 자기 상품 원가 12,000 + 몫 2,400 = 14,400 (에이전시 채널 판매)", p1o3?.share === 14400 && p1o3?.agencyFee === 0 && !p1o3?.appearFee, p1o3);
  check("P1 은 에이전시 채널 본사 상품 주문에 몫 없음", !p1shares.some((x) => x.order.id === o2.id));
  const ledger = await agencyLedger(A.id);
  const chLines = ledger.lines.filter((l) => l.source === "CHANNEL");
  check("에이전시 정산에 채널 방송 줄 2개(5,880 + 3,600)", chLines.length === 2 && chLines.reduce((s, l) => s + l.amount, 0) === 9480, chLines.map((l) => l.amount));
  check("에이전시 정산 묶음에 '에이전시 채널 방송'", ledger.groups.some((g) => g.source === "CHANNEL"));
  const izLinesForChannel = ledger.lines.filter((l) => l.source !== "CHANNEL" && (l.key === o2.orderNumber || l.key === o3.orderNumber));
  check("채널 주문에 에이전시 2%(본사)·파트너 소속 수수료 줄 없음", izLinesForChannel.length === 0, izLinesForChannel);
  const s2sum = await getSellerSettlementSummary(S2.profile.id, fees);
  check("S2 출연 수수료 1,470 + 900 = 2,370", s2sum.appearanceTotal === 2370, s2sum.appearanceTotal);

  console.log("── 취소·부분취소");
  await prisma.order.update({ where: { id: o3.id }, data: { status: "CANCELLED" } });
  const s2after = await getSellerSettlementSummary(S2.profile.id, fees);
  check("주문 취소 → S2 출연 수수료에서 빠짐(1,470)", s2after.appearanceTotal === 1470, s2after.appearanceTotal);
  check("주문 취소 → 에이전시 채널 줄에서 빠짐", !(await lc.channelOrderEarnings("AGENCY", A.id)).some((x) => x.orderId === o3.id));
  await prisma.order.update({ where: { id: o2.id }, data: { partialCancelAmount: 15000 } });
  const half = (await lc.appearanceFees({ orderIds: [o2.id] })).get(o2.id);
  check("절반 부분취소 → 출연 수수료 절반(735)", half?.fee === 735, half);
  await prisma.order.update({ where: { id: o1.id }, data: { cancelStatus: "REQUESTED" } });
  const s1c = await getSellerSettlementSummary(S1.profile.id, fees);
  check("취소 진행 중 → 출금 가능에서 빠지고 '취소 진행'으로", s1c.withdrawableAmount === 0 && s1c.cancelPendingTotal === 735, { w: s1c.withdrawableAmount, c: s1c.cancelPendingTotal });

  console.log("── 출금·목록 보호");
  SESSION = { user: { id: slotUser.id, role: "SELLER", channelBack: pu.id } };
  const payouts = require("@/app/api/seller/payouts/route");
  const po = await json(await payouts.POST(req("/api/seller/payouts", "POST", { bankName: "국민", accountNumber: "1", accountHolder: "x", bizNumber: "1", amount: 1000 })));
  check("방송실 계정은 출금 신청 거절", po.status === 403, po);
  const { getPartnerSplitSettings } = require("@/lib/partnerSplit");
  const split = await getPartnerSplitSettings(P1.id);
  check("정산 비율 화면 셀러 목록에 방송실 없음", split.sellers.every((s) => !pSlots.some((x) => x.sellerId === s.sellerId)) && split.sellers.length === 2, split.sellers.length);
  const { getAdminSellers } = require("@/lib/adminSellers");
  const admins = await getAdminSellers();
  const adminList = Array.isArray(admins) ? admins : admins?.sellers ?? [];
  check("최고관리자 셀러 목록에 방송실 없음", !adminList.some((s) => pSlots.some((x) => x.sellerId === (s.id ?? s.sellerId))), adminList.length);

  console.log("── 화면용 API(파트너·에이전시 라이브 커머스)");
  SESSION = { user: { id: pu.id, role: "MIDDLE_ADMIN", middleAdminId: P1.id } };
  const host = require("@/app/api/live-channel/host/route");
  const ov = await json(await host.GET(req("/api/live-channel/host", "GET")));
  check("파트너 라이브 커머스 화면 데이터(방송실 5 + 셀러 2)", ov.status === 200 && ov.body.slots.length >= 5 && ov.body.sellers.length === 2, { s: ov.status, e: ov.body.error });
  check("방송실 1 은 방송 중 + 진행 셀러 S1", ov.body.slots[0].live?.status === "LIVE" && ov.body.slots[0].appearSeller?.sellerId === S1.profile.id, ov.body.slots[0]);
  SESSION = { user: { id: slotUser.id, role: "SELLER", channelBack: pu.id } };
  const inSlot = await json(await host.GET(req("/api/live-channel/host", "GET")));
  check("방송실 안에서는 채널 관리 화면 API 거절", inSlot.status === 403, inSlot);
  const me = require("@/app/api/live-channel/me/route");
  const meR = await json(await me.GET());
  check("방송실 안 진행 셀러 목록(S1·S3, S1 은 방송 중)", meR.body.slot && meR.body.sellers.length === 2 && meR.body.sellers.find((s) => s.sellerId === S1.profile.id)?.liveNow === true, meR.body);
  SESSION = { user: { id: "admin", role: "SUPER_ADMIN" } };
  const adm = require("@/app/api/admin/live-hosts/route");
  const admR = await json(await adm.PATCH(req("/api/admin/live-hosts", "PATCH", { hostType: "AGENCY", hostId: A.id, maxConcurrent: 2 })));
  check("최고관리자: 에이전시 동시 방송 수 2로", admR.status === 200 && admR.body.settings.maxConcurrent === 2, admR);
  SESSION = { user: { id: pu.id, role: "MIDDLE_ADMIN", middleAdminId: P1.id } };
  const admDeny = await json(await adm.PATCH(req("/api/admin/live-hosts", "PATCH", { hostType: "PARTNER", hostId: P1.id, maxConcurrent: 20 })));
  check("파트너는 동시 방송 수를 못 바꿈", admDeny.status === 403);

  console.log("── 2차: 채널 스튜디오 설정 복사·방송실 화면 수");
  check("방송실 1은 스튜디오(보조 방송실 아님)", (await lc.isSecondaryRoom(pSlot1)) === false);
  check("방송실 2는 보조 방송실", (await lc.isSecondaryRoom(pSlot2)) === true);
  await prisma.sellerProfile.update({ where: { id: pSlot1 }, data: { liveSiteSettings: JSON.stringify({ intro: "스튜디오 설정" }), purchaseOverlaySound: false, shopDescription: "채널 공식 샵" } });
  await prisma.chatBotConfig.upsert({ where: { sellerId: pSlot1 }, create: { sellerId: pSlot1, enabled: true }, update: { enabled: true } }).catch((e) => console.log("  (챗봇 생성 생략)", e?.message));
  const { purchaseStickerKey } = require("@/lib/purchaseOverlayDesign");
  await prisma.setting.upsert({ where: { key: purchaseStickerKey(pSlot1) }, create: { key: purchaseStickerKey(pSlot1), value: "sim-sticker" }, update: { value: "sim-sticker" } });
  await lc.syncChannelRooms("PARTNER", P1.id);
  const r2 = await prisma.sellerProfile.findUnique({ where: { id: pSlot2 }, select: { liveSiteSettings: true, purchaseOverlaySound: true, shopDescription: true, purchaseOverlayToken: true, slug: true } });
  const r1 = await prisma.sellerProfile.findUnique({ where: { id: pSlot1 }, select: { purchaseOverlayToken: true, slug: true } });
  check("스튜디오 라이브 사이트 설정이 방송실 2에 복사", r2.liveSiteSettings === JSON.stringify({ intro: "스튜디오 설정" }) && r2.purchaseOverlaySound === false && r2.shopDescription === "채널 공식 샵", r2);
  check("OBS 오버레이 주소(토큰)는 방송실마다 따로", r2.purchaseOverlayToken !== r1.purchaseOverlayToken || r1.purchaseOverlayToken == null);
  const bot2 = await prisma.chatBotConfig.findUnique({ where: { sellerId: pSlot2 } }).catch(() => null);
  check("AI 챗봇 설정 복사", !!bot2 && bot2.enabled === true, bot2?.enabled);
  const st2 = await prisma.setting.findUnique({ where: { key: purchaseStickerKey(pSlot2) } });
  check("구매 알림 스티커 복사", st2?.value === "sim-sticker", st2);
  SESSION = { user: { id: slot2User, role: "SELLER", channelBack: pu.id, channelSlotNo: 2 } };
  const ovRoute = require("@/app/api/seller/purchase-overlay/route");
  const stickerDeny = await json(await ovRoute.POST(req("/api/seller/purchase-overlay", "POST", { action: "sticker", stickerId: "" })));
  check("방송실 2는 스티커를 못 바꿈(스튜디오에서만)", stickerDeny.status === 403, stickerDeny);
  const resetOk = await json(await ovRoute.POST(req("/api/seller/purchase-overlay", "POST", { action: "reset" })));
  check("방송실 2도 구매 리스트 초기화는 가능", resetOk.status === 200, resetOk.status);
  SESSION = { user: { id: pu.id, role: "MIDDLE_ADMIN", middleAdminId: P1.id } };
  const ov2 = await json(await host.GET(req("/api/live-channel/host", "GET")));
  check("방송실은 최고관리자가 정한 5개만 보임(7개 중)", ov2.body.slots?.length === 5, ov2.body.slots?.map((x) => x.slotNo));

  console.log("── 2차: 공식 샵 하나·채널 이름·진행 셀러");
  check("방송실 2 샵 주소 → 방송실 1 샵 주소", (await lc.channelShopRedirectSlug(r2.slug)) === r1.slug);
  check("방송실 1 샵 주소는 그대로", (await lc.channelShopRedirectSlug(r1.slug)) === null);
  check("일반 셀러 샵 주소는 그대로", (await lc.channelShopRedirectSlug(S1.profile.slug)) === null);
  const info = (await lc.channelLiveInfo([{ id: chId, sellerId: pSlot1 }])).get(chId);
  check("채널 방송 정보: 채널(방송실 1) + 진행 셀러 S1", info?.root.id === pSlot1 && info?.appear?.id === S1.profile.id && info?.appear?.shopName === "셀러1", info);
  const chLive = await prisma.liveStream.findUnique({ where: { id: chId }, select: { shareCode: true } });
  const chRoute = require("@/app/api/live/[code]/channel/route");
  SESSION = null;
  const chView = await json(await chRoute.GET(req(`/api/live/${chLive.shareCode}/channel`, "GET"), { params: { code: chLive.shareCode } }));
  check("시청 화면 데이터에 진행 셀러 이름", chView.body.channel?.appearSeller?.shopName === "셀러1", chView.body.channel?.appearSeller);
  const noApLive = await prisma.liveStream.findUnique({ where: { id: noAppear.body.live.id }, select: { shareCode: true } });
  const chView2 = await json(await chRoute.GET(req(`/api/live/${noApLive.shareCode}/channel`, "GET"), { params: { code: noApLive.shareCode } }));
  check("방송실 2 방송도 채널(방송실 1) 샵 주소로 보임", chView2.body.channel?.seller?.slug === r1.slug && chView2.body.channel?.appearSeller === null, chView2.body.channel?.seller);
  check("방송실 2 방송의 주문 기준 셀러는 방송실 2 그대로", chView2.body.channel?.seller?.id === pSlot2);

  console.log("── 2차: 팔로우·알림(한 사람에게 한 번, 비용은 채널)");
  const bu = await mkUser("BUYER", "구매자1");
  const buyer = await prisma.buyerProfile.create({ data: { userId: bu.id, liveAlimtalkOptIn: true } });
  SESSION = { user: { id: bu.id, role: "BUYER" } };
  const pick = require("@/app/api/sellers/pick/route");
  const pk = await json(await pick.POST(req("/api/sellers/pick", "POST", { sellerId: pSlot2 })));
  check("방송실 2 팔로우 → 채널(방송실 1) 팔로우로", pk.body.picked === true && !!(await prisma.sellerFollower.findUnique({ where: { buyerId_sellerId: { buyerId: buyer.id, sellerId: pSlot1 } } })), pk);
  check("방송실 2 에는 팔로우가 안 생김", !(await prisma.sellerFollower.findUnique({ where: { buyerId_sellerId: { buyerId: buyer.id, sellerId: pSlot2 } } })));
  await prisma.sellerFollower.create({ data: { buyerId: buyer.id, sellerId: S1.profile.id } });
  const aud = await lc.liveAudience(chId, pSlot1);
  check("알림 대상: 채널 + 진행 셀러 팔로워, 비용은 채널", aud.followerSellerIds.length === 2 && aud.followerSellerIds.includes(pSlot1) && aud.followerSellerIds.includes(S1.profile.id) && aud.billSellerId === pSlot1, aud);
  const aud2 = await lc.liveAudience(noAppear.body.live.id, pSlot2);
  check("방송실 2 방송 알림 비용도 채널(방송실 1)", aud2.billSellerId === pSlot1 && aud2.followerSellerIds.length === 1 && aud2.followerSellerIds[0] === pSlot1, aud2);
  const realNotif = require("../../src/lib/notifications");
  await prisma.notification.deleteMany({ where: { userId: bu.id } }).catch(() => {});
  await realNotif.createLiveStartNotifications(chId);
  const nCount = await prisma.notification.count({ where: { userId: bu.id } }).catch(() => -1);
  check("채널·진행 셀러 둘 다 팔로우해도 앱 알림은 한 번", nCount === 1, nCount);
  const nRow = await prisma.notification.findFirst({ where: { userId: bu.id } }).catch(() => null);
  check("앱 알림 제목에 채널 이름 + 진행 셀러", !!nRow && /셀러1/.test(nRow.title), nRow?.title);
  const alimEngine = require("@/lib/alimtalkEngine");
  check("알림톡 발송 함수 준비", typeof alimEngine.sendTemplatedAlimtalk === "function");

  console.log("── 2차: 채널 주문 한 화면(방송실·방송·진행 셀러)");
  const o4 = await mkOrder(pSlot2, I1, 1, { liveStreamId: noAppear.body.live.id });
  const o5 = await mkOrder(pSlot1, I1, 2, { liveStreamId: chId });
  const allOrders = await lc.listChannelOrders("PARTNER", P1.id);
  const row4 = allOrders.find((o) => o.orderId === o4.id);
  const row5 = allOrders.find((o) => o.orderId === o5.id);
  check("채널 주문에 방송실 1·2 주문이 함께", !!row4 && !!row5 && allOrders.length >= 3, allOrders.length);
  check("방송실 2 주문: 방송실 2·방송 제목·진행 셀러 없음", row4?.slotNo === 2 && row4?.liveTitle === "진행 없음" && row4?.appearSeller === null, row4);
  check("방송실 1 주문: 진행 셀러 셀러1", row5?.slotNo === 1 && row5?.appearSeller === "셀러1" && row5?.amount === 60000, row5);
  const only2 = await lc.listChannelOrders("PARTNER", P1.id, { slotNo: 2 });
  check("방송실 2만 골라 보기", only2.length >= 1 && only2.every((o) => o.slotNo === 2), only2.map((o) => o.slotNo));
  SESSION = { user: { id: pu.id, role: "MIDDLE_ADMIN", middleAdminId: P1.id } };
  const ordApi = await json(await host.GET(req("/api/live-channel/host?orders=1", "GET")));
  check("채널 주문 API", ordApi.status === 200 && Array.isArray(ordApi.body.orders) && ordApi.body.orders.some((o) => o.orderId === o4.id), ordApi.status);

  console.log("── 2차: 게임은 채널 공용");
  const g = await prisma.game.create({ data: { sellerId: pSlot2, title: "채널 룰렛", type: "ROULETTE", items: JSON.stringify(["A", "B"]) } }).catch((e) => (console.log("  (게임 생성 실패)", e?.message), null));
  if (g) {
    SESSION = { user: { id: slotUser.id, role: "SELLER", channelBack: pu.id, channelSlotNo: 1 } };
    const games = require("@/app/api/seller/games/route");
    const gl = await json(await games.GET(req("/api/seller/games", "GET")));
    check("방송실 1에서 방송실 2가 만든 게임이 보임", gl.body.games?.some((x) => x.id === g.id), gl.body.games?.length);
    const gid = require("@/app/api/seller/games/[id]/route");
    const gs = await json(await gid.PATCH(req(`/api/seller/games/${g.id}`, "PATCH", { action: "start", roundId: "" }), { params: { id: g.id } }));
    // 게임 진행은 원본 게임이 아니라 방송실마다 따로(gameRun) 저장된다
    const run = await prisma.gameRun.findFirst({ where: { gameId: g.id, sellerId: pSlot1 } });
    check("방송실 1에서 시작하면 방송실 1에서 진행(시청 화면에서 보임)", gs.status === 200 && run?.status === "RUNNING", { s: gs.status, e: gs.body?.error, run: run?.status });
    SESSION = { user: { id: S4.user.id, role: "SELLER" } };
    const gDeny = await json(await gid.PATCH(req(`/api/seller/games/${g.id}`, "PATCH", { action: "finish", roundId: "" }), { params: { id: g.id } }));
    check("다른 셀러는 채널 게임을 못 건드림", [403, 404, 409].includes(gDeny.status), gDeny.status);
  }

  console.log("── 2차: 방송 시작 잠금(같은 셀러 동시 시작)");
  SESSION = { user: { id: S3.user.id, role: "SELLER" } };
  const s3own = await json(await live.POST(req("/api/live", "POST", { action: "create", title: "S3 개인", productIds: [] })));
  const slot3User = (await prisma.sellerProfile.findUnique({ where: { id: pSlots[2].sellerId } })).userId;
  SESSION = { user: { id: slot3User, role: "SELLER", channelBack: pu.id } };
  const s3ch = await json(await live.POST(req("/api/live", "POST", { action: "create", title: "S3 채널", appearSellerId: S3.profile.id, productIds: [] })));
  check("S3 개인 방송·채널 방송(S3 진행) 둘 다 만들기", s3own.status === 200 && s3ch.status === 200, [s3own.status, s3ch.status, s3ch.body?.error]);
  const startAs = async (sess: any, liveId: string) => {
    SESSION = sess;
    return json(await live.POST(req("/api/live", "POST", { action: "start", liveId })));
  };
  // 세션은 전역이라 두 요청을 번갈아 넣는다 — auth() 는 처리 맨 앞에서 읽히므로 바로 다음 요청 세션으로 바꿔도 된다
  const pA = startAs({ user: { id: S3.user.id, role: "SELLER" } }, s3own.body.live.id);
  const pB = startAs({ user: { id: slot3User, role: "SELLER", channelBack: pu.id } }, s3ch.body.live.id);
  const [ra, rb] = await Promise.all([pA, pB]);
  const okCount = [ra, rb].filter((r) => r.status === 200).length;
  check("같은 셀러(S3) 두 방송을 동시에 시작해도 하나만 시작", okCount === 1, [ra.status, rb.status, ra.body?.error, rb.body?.error]);
  const s3Live = await prisma.liveStream.count({ where: { id: { in: [s3own.body.live.id, s3ch.body.live.id] }, status: "LIVE" } });
  check("DB에도 LIVE 는 하나", s3Live === 1, s3Live);

  console.log("── 2차: 집계 제외·리뷰 사진");
  const slotIds = await lc.channelSlotIds();
  check("방송실 목록(집계 제외용)", slotIds.includes(pSlot1) && slotIds.includes(aSlot1));
  const sitemap = require("@/app/sitemap");
  const sm = await sitemap.default();
  check("사이트맵에 방송실 샵 없음", !sm.some((x) => x.url.includes(`/shop/${r1.slug}`) || x.url.includes(`/shop/${r2.slug}`)), sm.length);
  const { isOwnUploadUrl } = require("@/lib/ownUploadUrl");
  process.env.AWS_S3_PUBLIC_URL = "https://cdn.example-sim.net";
  check("리뷰 사진: 우리 서버 /uploads 허용", isOwnUploadUrl("/uploads/abc.jpg"));
  check("리뷰 사진: 우리 S3(CloudFront) 주소 허용", isOwnUploadUrl("https://cdn.example-sim.net/uploads/abc.jpg"));
  check("리뷰 사진: 다른 사이트 주소 거절", !isOwnUploadUrl("https://evil.example.com/uploads/abc.jpg") && !isOwnUploadUrl("http://cdn.example-sim.net/uploads/a.jpg") && !isOwnUploadUrl("/uploads/../x"));
  delete process.env.AWS_S3_PUBLIC_URL;

  console.log("── 장기 정산과 출금 계좌 보존");
  const { requestAgencyPayout } = require("@/lib/agencyLedger");
  const { requestPartnerPayout, decidePartnerPayout, listPartnerPayoutRequests, partnerPayoutState } = require("@/lib/partnerPayout");
  const oldDate = new Date("2025-01-01T00:00:00Z");
  const asOf = new Date("2026-12-09T06:00:00Z");
  const bank = { bankName: "모의은행", accountHolder: "모의예금주", accountNumber: "1110001234" };
  const old = await db.mallAgency.create({ data: { name: "장기 이력", code: uid(), createdAt: oldDate, ...bank } });
  await db.mallAgencyPayout.create({ data: { agencyId: old.id, channel: "MALL", month: "2025-01", amount: 50000, rate: 10, sales: 500000, paidAt: oldDate } });
  const sale = await db.mallOrder.create({ data: { userId: bu.id, orderNumber: uid(), status: "PAID", entryType: "SELLER", captainSellerId: S1.profile.id,
    agencyIdSnap: old.id, agencyRateSnap: 10, listAmount: 800000, itemAmount: 800000, finalAmount: 800000, paidAt: new Date("2026-10-10T12:00:00Z") } });
  const first = await agencyLedger(old.id, db, asOf);
  check("18개월 전 월 지급 50,000원과 최근 미지급 80,000원 분리", first.confirmed === 130000 && first.paidLegacy === 50000 && first.withdrawable === 80000, first.withdrawable);
  await db.mallOrder.update({ where: { id: sale.id }, data: { listAmount: 2010000, itemAmount: 2010000, finalAmount: 2010000 } });
  await db.kliveboxAgencyPayoutRequest.createMany({ data: Array.from({ length: 201 }, () => ({ agencyId: old.id, amount: 1000, status: "PAID" })) });
  const full = await agencyLedger(old.id, db, asOf);
  check("지급 201건 전체 차감, 표시 200건과 분리", full.withdrawable === 0 && full.paid === 201000 && full.payouts.length === 200, full.withdrawable);
  await db.mallOrder.update({ where: { id: sale.id }, data: { listAmount: 2040000, itemAmount: 2040000, finalAmount: 2040000 } });
  // 이전 신청이 잔액 조회 직후 접수되어 지급까지 끝난 순서를 실제 DB에서 고정한다.
  const beforeReserve = (interleave: () => Promise<unknown>) => new Proxy(db, { get(target, key) {
    if (key !== "$transaction") return target[key];
    return async (run: any) => { await interleave(); return target.$transaction(run); };
  } });
  const lateAgency = beforeReserve(() => db.kliveboxAgencyPayoutRequest.create({ data: { agencyId: old.id, amount: 3000, status: "PAID" } }));
  const rejects = async (work: Promise<unknown>, word: string) => work.then(() => false, (error: Error) => error.message.includes(word));
  check("잠금 직전 지급된 에이전시 잔액을 재사용하지 않음", await rejects(requestAgencyPayout(old.id, au.id, { amount: 3000 }, lateAgency), "출금 가능 금액"));
  const broken = new Proxy(db, { get(target, key) { return key === "mallAgencyPayout" ? { findMany: async () => { throw Error("월 정산 조회 장애"); } } : target[key]; } });
  check("장부 조회 장애 전파", await rejects(agencyLedger(old.id, broken, asOf), "월 정산 조회 장애"));
  await db.middleAdminProfile.update({ where: { id: P1.id }, data: bank });
  const funds = (await partnerPayoutState(P1.id)).withdrawable;
  check("파트너 출금 테스트 잔액", funds >= 2000, funds);
  const parallel = await Promise.allSettled([requestPartnerPayout(P1.id, { amount: 1000 }), requestPartnerPayout(P1.id, { amount: 1000 })]);
  check("파트너 동시 출금 1건만 접수", parallel.filter(r => r.status === "fulfilled").length === 1);
  const accepted = parallel.find(r => r.status === "fulfilled");
  if (!accepted || accepted.status !== "fulfilled") throw Error("파트너 출금 미접수");
  await db.middleAdminProfile.update({ where: { id: P1.id }, data: { accountNumber: "2220001234" } });
  const listed = (await listPartnerPayoutRequests()).find(r => r.id === accepted.value.id);
  check("끝 네 자리가 같아도 신청 당시 계좌 유지", listed?.accountNumber === bank.accountNumber);
  await decidePartnerPayout({ id: accepted.value.id, action: "PAID" });
  const left = funds - 1000;
  const latePartner = beforeReserve(() => db.middleManagerSettlement.create({ data: { middleAdminId: P1.id, status: "PAID", periodLabel: "다른 지급", totalAmount: left } }));
  check("잠금 직전 지급된 파트너 잔액을 재사용하지 않음", await rejects(requestPartnerPayout(P1.id, { amount: left }, latePartner), "출금 가능 금액"));
  const legacyRequest = await db.middleManagerSettlement.create({ data: { middleAdminId: P1.id, periodLabel: "이전 신청", memo: "[출금신청] 은행 ****1234 예금주", totalAmount: 1000, status: "PAID" } });
  const legacyView = (await listPartnerPayoutRequests()).find(r => r.id === legacyRequest.id);
  check("이전 신청은 원래 마스킹 기록만 표시", legacyView?.legacyBank === "은행 ****1234 예금주" && !legacyView.accountNumber);

  console.log("── 라이브 복합 주문·쿠폰·장바구니 회귀");
  SESSION = { user: { id: bu.id, role: "BUYER" } };
  const cartApi = require("@/app/api/cart/route");
  const ordersApi = require("@/app/api/orders/route");
  const { clearPaidCartItems } = require("@/lib/cartLive");
  const post = async (route, url, body) => json(await route.POST(req(url, "POST", body)));
  for (const [hostType, hostId, slotId, first, second] of [
    ["PARTNER", P1.id, pSlot1, S1.profile.id, S3.profile.id],
    ["AGENCY", A.id, aSlot1, S1.profile.id, S2.profile.id],
  ]) {
    const product = await prodBase("출연료 비교 상품", 30000, 21000, { freeShipping: true });
    const variant = await prisma.productVariant.create({ data: { productId: product.id, name: "기본", price: 30000, stock: 40 } });
    await prisma.sellerShopProduct.create({ data: { sellerId: slotId, productId: product.id, isApproved: true, isActive: true } });
    const rows = [];
    const slot = await lc.slotOf(slotId);
    for (const who of [first, second]) {
      await lc.saveHostSeller(hostType, hostId, { sellerId: who, appearRate: 10 });
      const show = await prisma.liveStream.create({ data: { sellerId: slotId, title: "출연료 회귀", shareCode: uid(), status: "ENDED", startedAt: new Date(Date.now()-3600000), endedAt: new Date(),
        products: { create: { productId: product.id, isVisible: true } } } });
      await lc.setAppearance(show.id, slot, who);
      const line = { productId: product.id, variantId: variant.id, sellerId: slotId, quantity: 1, liveStreamId: show.id };
      const added = await post(cartApi, "/api/cart", line);
      check(hostType + " 방송별 동일 옵션 담기", added.status === 201, added);
      rows.push({ ...line, cartItemId: added.body.item.id });
    }
    check(hostType + " 방송별 줄 분리", rows[0].cartItemId !== rows[1].cartItemId);
    const missing = await post(cartApi, "/api/cart", { ...rows[0], variantId: null });
    check(hostType + " 필수 옵션 누락 거절", missing.status === 400 && missing.body.code === "OPTION_REQUIRED");
    const order = async (lines, extra = {}) => { const b = { sellerId: slotId, items: lines, shippingName: "검증", shippingPhone: "01000000000", shippingAddress: "시험 주소" + (extra.addr||""), ...extra }; delete b.addr;
      const { expectedTotal, ...qb } = b; const q = await post(ordersApi, "/api/orders", { ...qb, quoteOnly: true });
      return post(ordersApi, "/api/orders", { ...b, expectedQuote: q.body.quote, attempt: crypto.randomUUID() }); };
    const coupon = await prisma.liveCoupon.create({ data: { liveStreamId: rows[0].liveStreamId, code: uid().toUpperCase(),
      discountType: "AMOUNT", discountValue: 3000, validDays: 1, maxCount: 1 } });
    const validated = await json(await require("@/app/api/coupons/validate/route").GET(req("/api/coupons/validate?code=" + coupon.code + "&totalAmount=30000&sellerId=" + slotId, "GET")));
    const otherBuyer = await mkUser("BUYER", "마지막 쿠폰");
    SESSION = { user: { id: otherBuyer.id, role: "BUYER" } };
    const lastClaim = await post(live, "/api/live", { action: "claim_coupon", couponId: coupon.id });
    SESSION = { user: { id: bu.id, role: "BUYER" } };
    const beforeOrders = await prisma.order.count({ where: { sellerId: slotId } });
    const sold = await order([rows[0]], { couponCode: coupon.code, expectedTotal: 27000 });
    check(hostType + " 쿠폰 확인 뒤 마지막 장 소진 → 주문 생성 전 중단", validated.body.discountAmount === 3000 && lastClaim.body.success && sold.status === 409 && sold.body.code === "COUPON_CHANGED" && await prisma.order.count({ where: { sellerId: slotId } }) === beforeOrders);
    const changed = await order([rows[0]], { expectedTotal: 29000 });
    check(hostType + " 구매자가 확인한 금액 변경 차단", changed.status === 409 && changed.body.code === "TOTAL_CHANGED");
    const direct = await order([{ ...rows[0], cartItemId: undefined }]);
    await prisma.order.update({ where: { id: direct.body.order.id }, data: { paymentStatus: "COMPLETED", status: "PAID" } });
    check(hostType + " 바로구매 시 기존 장바구니 보존", await clearPaidCartItems(direct.body.order.id) === 0 && await prisma.cartItem.count({ where: { id: { in: rows.map(r => r.cartItemId) } } }) === 2);
    const mixed = await order(rows, {}); check(hostType + " 다른 회차 혼합 결제 거절", mixed.status === 400, mixed);
    const ids = [];
    for (const [i, who] of [first, second].entries()) {
      const purchase = await order([rows[i]], { expectedTotal: 30000 });
      check(hostType + " 회차별 주문 생성", purchase.status === 201, purchase);
      const oid = purchase.body.order.id; ids.push(oid);
      await prisma.order.update({ where: { id: oid }, data: { paymentStatus: "COMPLETED", status: "PAID", paidAt: new Date() } });
      const fee = (await lc.appearanceFees({ orderIds: [oid], appearSellerId: who })).get(oid);
      check(hostType + " 진행자 출연료 735원", fee?.fee === 735 && fee.net === 7350, fee);
    }
    await Promise.all([post(cartApi, "/api/cart", rows[0]), post(cartApi, "/api/cart", rows[0])]);
    await Promise.all(ids.flatMap(id => [clearPaidCartItems(id), clearPaidCartItems(id)]));
    const remainder = await prisma.cartItem.findUnique({ where: { id: rows[0].cartItemId } });
    check(hostType + " 동시 추가와 중복 결제 콜백 후 추가 수량만 보존", remainder?.quantity === 2 && !await prisma.cartItem.findUnique({ where: { id: rows[1].cartItemId } }));
    await prisma.liveStream.update({ where: { id: rows[0].liveStreamId }, data: { endedAt: new Date(Date.now() - 3 * 86400000) } });
    await prisma.liveCoupon.update({ where: { id: coupon.id }, data: { maxCount: 2 } });
    const expired = await post(live, "/api/live", { action: "claim_coupon", couponId: coupon.id });
    check(hostType + " 만료 쿠폰 신규 발급 거절", expired.status === 410);
  }

  console.log("── IVS 재연결·지연 이벤트");
  const ivs = require("@/app/api/live/ivs-events/route");
  process.env.IVS_WEBHOOK_SECRET = "local-simulation-only";
  const arn = "arn:aws:ivs:ap-northeast-2:000000000000:channel/" + uid();
  const ivsSeller = (await mkSeller("녹화 검증")).profile;
  await prisma.sellerProfile.update({ where: { id: ivsSeller.id }, data: { ivsChannelArn: arn } });
  const createShow = (status) => prisma.liveStream.create({ data: { sellerId: ivsSeller.id, platform: "IVS",
    title: "녹화 검증", shareCode: uid(), status, startedAt: status === "LIVE" ? new Date() : null } });
  const a = await createShow("LIVE");
  const sendEvent = async (type, detail) => json(await ivs.POST(new Request("http://localhost/api/live/ivs-events", {
    method: "POST", headers: { "Content-Type": "application/json", "x-ivs-webhook-secret": process.env.IVS_WEBHOOK_SECRET },
    body: JSON.stringify({ "detail-type": type, resources: [arn], time: new Date().toISOString(), detail }),
  })));
  const start = stream_id => sendEvent("IVS Stream State Change", { event_name: "Stream Start", stream_id });
  const finish = stream_id => sendEvent("IVS Recording State Change", { recording_status: "Recording End", stream_id, recording_s3_key_prefix: "test/" + stream_id });
  check("연결 전 녹화 이벤트는 재시도", (await finish("first")).status === 503);
  await start("first");
  await start("second");
  await prisma.liveStream.update({ where: { id: a.id }, data: { status: "ENDED", endedAt: new Date() } });
  const b = await createShow("SCHEDULED");
  check("재연결 전 녹화 완료도 원래 편성으로", (await finish("first")).body.liveId === a.id);
  await finish("second");
  await finish("first");
  await start("first");
  const oldShow = await prisma.liveStream.findUniqueOrThrow({ where: { id: a.id } });
  const upcomingShow = await prisma.liveStream.findUniqueOrThrow({ where: { id: b.id } });
  check("재전송 이후 최신 세션 및 녹화 유지", oldShow.ivsRecordPrefix === "test/second" && oldShow.ivsStreamId === "second");
  check("다음 예약 방송에 이전 영상·신호 없음", !upcomingShow.ivsRecordPrefix && !upcomingShow.ivsStreamId);

  console.log(`\n결과: 통과 ${pass} · 실패 ${fail}`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
