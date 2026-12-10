// K 라이브 박스 최고관리자 핵심 지표 8개 계산 — 서버 전용 (2026-12-06)
//
// 01 활동 셀러 수      최근 30일 방송 시작 4회 이상인 승인 셀러
// 02 신규 셀러 유입    이번 주(월~일, 한국시간) 승인된 셀러 (승인 시각 없으면 가입일)
// 03 셀러당 월 매출    최근 30일 매출 ÷ 활동 셀러 수 (카드 / 간편계좌 / K 브랜드몰 / 전체)
// 04 객단가            매출 ÷ 결제 주문 수 (같은 4줄)
// 05 라방 구매 전환율  방송을 30초 이상 본 사람(회원은 1명으로 합침) 중 방송 중~종료 후 N분 안에 그 셀러에게 결제한 사람 + 방송 화면에서 담아 결제·방송 특가·방송 중 주문서 구매자. 자체 송출(동시 송출 없음)은 따로 = 정확 기준
// 06 재구매율          최근 90일 2회 이상 결제 고객 ÷ 전체 결제 고객 (K 브랜드몰 크루 포함)
// 07 판매 상품 수      상품 단위, 판매 중
// 08 본사 마진율     (매출 − 원가 − 파트너·셀러 몫 − 물류비) ÷ 매출 + 실질 마진율(본사 부담 수수료까지 뺌)
//
// 원칙
//  - 매출: 계좌입금 주문서 제외. 결제 완료·취소 아님, 부분취소 금액 차감, 구매자 배송비 제외.
//  - 테스트 계정(test_accounts)과 테스트 주문은 모든 숫자에서 뺀다.
//  - 항목마다 따로 계산한다. 한 항목이 실패해도(예: SQL 실행 전 새 칸이 없음) 나머지는 그대로 보여 준다.
//  - 결과는 1시간 동안 서버 메모리에 두고 다시 쓴다(새로 계산 버튼은 force).
import "server-only";
import { prisma } from "@/lib/prisma";
import { getPlatformFees } from "@/lib/settlement";
import { calcOrderItems, keepRatio, loadSplitRateBook, PARTNER_SPLIT_ENABLED } from "@/lib/partnerSplit";
import { izbeauRateResolver } from "@/lib/feeSettings";
import { brandMallSplit } from "@/lib/mall/brandSplit";
import { agencyBaseOfItem, MALL_SALES, testOrderIds } from "@/lib/agency";
import { influencerOnlyUserIds } from "@/lib/mall/accounts";
import { channelSlotIds } from "@/lib/liveChannel";

/** 셀러 수 집계에서 뺄 계정: 인플루언서 전용 + 파트너·에이전시 채널 방송실(숨은 계정, 2026-12-08 2차) */
async function hiddenSellerUserIds(): Promise<string[]> {
  const [inf, slotIds] = await Promise.all([influencerOnlyUserIds(), channelSlotIds().catch(() => [] as string[])]);
  if (!slotIds.length) return inf;
  const rooms: any[] = await db.sellerProfile.findMany({ where: { id: { in: slotIds } }, select: { userId: true } }).catch(() => []);
  return [...inf, ...rooms.map((r) => r.userId as string)];
}
import { getKpiSettings } from "./settings";
import {
  addMarginPart,
  emptyMarginPart,
  marginOf,
  MIN_WATCH_SEC,
  pct,
  realMarginOf,
  type ChannelKey,
  type KpiResult,
  type KpiSettings,
  type MarginPart,
  type MarginProductRow,
  type Money,
} from "./shared";

const db = prisma as any;
const DAY = 24 * 60 * 60 * 1000;
const KST = 9 * 60 * 60 * 1000;
const TTL_MS = 60 * 60 * 1000;
const ACTIVE_MIN_LIVES = 4;
const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const r0 = (v: number) => Math.round(v);
const phoneKey = (p: unknown) => {
  const d = String(p ?? "").replace(/\D/g, "");
  return d.length >= 9 ? d : null;
};
const CANCELLED = ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"];

/** 이번 주 월요일 0시(한국시간)를 UTC Date 로 */
export function kstWeekStart(now = new Date()): Date {
  const k = new Date(now.getTime() + KST);
  const dow = k.getUTCDay();
  const diff = dow === 0 ? 6 : dow - 1;
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() - diff) - KST);
}

async function testUserIds(): Promise<Set<string>> {
  try {
    const rows = await db.testAccount.findMany({ select: { userId: true } });
    return new Set(rows.map((r: { userId: string }) => r.userId));
  } catch {
    return new Set();
  }
}

/** 결제 시각(없으면 주문 시각)이 기간 안 — top-level OR 충돌을 피하려고 AND 안에 넣어 쓴다 */
const paidBetween = (from: Date, to: Date) => ({ OR: [{ paidAt: { gte: from, lt: to } }, { paidAt: null, createdAt: { gte: from, lt: to } }] });

const isBankOrder = (o: { paymentMethod?: string | null; pgProvider?: string | null }) =>
  String(o.paymentMethod ?? "").toUpperCase() === "BANK" || String(o.pgProvider ?? "").toLowerCase() === "ongi";

type Ctx = { now: Date; tests: Set<string>; settings: KpiSettings; sellerUser: Map<string, string> };

// ── 주문 불러오기(매출·재구매·마진 공용) ──
const MAIN_SELECT = {
  id: true, userId: true, sellerId: true, status: true, paymentMethod: true, pgProvider: true,
  totalAmount: true, discountAmount: true, finalAmount: true, shippingFee: true, partialCancelAmount: true,
  shippingPhone: true, paidAt: true, createdAt: true, agencyIdSnap: true, agencyRateSnap: true, agencyBaseSnap: true,
  sellerFeeRateSnap: true,
  seller: { select: { userId: true, commissionRate: true } },
};
async function mainOrders(from: Date, to: Date, extraSelect: Record<string, unknown> = {}) {
  return db.order.findMany({
    where: { paymentStatus: "COMPLETED", status: { notIn: CANCELLED }, AND: [paidBetween(from, to)] },
    select: { ...MAIN_SELECT, ...extraSelect },
  });
}
async function socialOrders(from: Date, to: Date, extraSelect: Record<string, unknown> = {}) {
  return db.socialOrder.findMany({
    where: {
      paymentStatus: "PAID",
      orderType: "CARD", // 계좌입금 주문서(ACCOUNT)는 제외
      AND: [paidBetween(from, to), { OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] }],
    },
    select: { id: true, sellerId: true, buyerUserId: true, phone: true, amount: true, productAmount: true, partialCancelledAmount: true, pgProvider: true, paidAt: true, createdAt: true, ...extraSelect },
  });
}
async function mallOrders(from: Date, to: Date, extraSelect: Record<string, unknown> = {}) {
  const rows = await db.mallOrder.findMany({
    where: { status: { in: MALL_SALES }, paidAt: { gte: from, lt: to } },
    select: { id: true, userId: true, itemAmount: true, receiverPhone: true, paidAt: true, ...extraSelect },
  });
  const tests = await testOrderIds(db, rows.map((r: any) => r.id));
  return rows.filter((r: any) => !tests.has(r.id));
}

const mainProductAmount = (o: any) => Math.max(0, r0(n(o.finalAmount) - n(o.shippingFee) - n(o.partialCancelAmount)));
const socialProductAmount = (o: any) => Math.max(0, r0((o.productAmount != null ? n(o.productAmount) : n(o.amount)) - n(o.partialCancelledAmount)));
const mainIsTest = (o: any, ctx: Ctx) => (o.userId && ctx.tests.has(o.userId)) || (o.seller?.userId && ctx.tests.has(o.seller.userId));
const socialIsTest = (o: any, ctx: Ctx) => {
  const su = ctx.sellerUser.get(o.sellerId);
  return (su && ctx.tests.has(su)) || (o.buyerUserId && ctx.tests.has(o.buyerUserId));
};

// ── 01 활동 셀러 ──
async function computeActiveSellers(ctx: Ctx): Promise<NonNullable<KpiResult["activeSellers"]>> {
  const since = new Date(ctx.now.getTime() - 30 * DAY);
  const hidden = new Set(await hiddenSellerUserIds());
  const grouped: { sellerId: string; _count: { _all: number } }[] = await db.liveStream.groupBy({
    by: ["sellerId"],
    where: { startedAt: { gte: since, lte: ctx.now } },
    _count: { _all: true },
  });
  const ids = grouped.filter((g) => g._count._all >= ACTIVE_MIN_LIVES).map((g) => g.sellerId);
  const sellers = ids.length
    ? await db.sellerProfile.findMany({ where: { id: { in: ids }, isApproved: true, user: { isActive: true } }, select: { id: true, userId: true, shopName: true } })
    : [];
  const ok = sellers.filter((s: any) => !ctx.tests.has(s.userId) && !hidden.has(s.userId));
  const cnt = new Map(grouped.map((g) => [g.sellerId, g._count._all]));
  const approved = await db.sellerProfile.count({ where: { isApproved: true, user: { isActive: true }, id: { notIn: await channelSlotIds().catch(() => [] as string[]) } } });
  return {
    value: ok.length,
    approved,
    list: ok.map((s: any) => ({ sellerId: s.id, name: s.shopName, lives: cnt.get(s.id) ?? 0 })).sort((a: any, b: any) => b.lives - a.lives),
  };
}

// ── 02 신규 셀러 ──
async function computeNewSellers(ctx: Ctx): Promise<NonNullable<KpiResult["newSellers"]>> {
  const weekStart = kstWeekStart(ctx.now);
  const lastWeekStart = new Date(weekStart.getTime() - 7 * DAY);
  const hidden = new Set(await hiddenSellerUserIds());
  // 승인 시각(approvedAt)이 있으면 그것, 없으면(SQL로 채우기 전) 가입일로 대신 센다
  let rows: any[];
  try {
    rows = await db.sellerProfile.findMany({
      where: { isApproved: true, OR: [{ approvedAt: { gte: lastWeekStart } }, { approvedAt: null, createdAt: { gte: lastWeekStart } }] },
      select: { id: true, userId: true, shopName: true, approvedAt: true, createdAt: true },
    });
  } catch {
    // approvedAt 칸이 아직 없을 때
    rows = (await db.sellerProfile.findMany({ where: { isApproved: true, createdAt: { gte: lastWeekStart } }, select: { id: true, userId: true, shopName: true, createdAt: true } })).map((r: any) => ({ ...r, approvedAt: null }));
  }
  const list = rows
    .filter((r) => !ctx.tests.has(r.userId) && !hidden.has(r.userId))
    .map((r) => ({ sellerId: r.id, name: r.shopName, at: new Date(r.approvedAt ?? r.createdAt), estimated: !r.approvedAt }));
  const thisWeek = list.filter((x) => x.at >= weekStart);
  const lastWeek = list.filter((x) => x.at >= lastWeekStart && x.at < weekStart);
  return {
    thisWeek: thisWeek.length,
    lastWeek: lastWeek.length,
    weekStart: weekStart.toISOString(),
    list: thisWeek.sort((a, b) => b.at.getTime() - a.at.getTime()).map((x) => ({ sellerId: x.sellerId, name: x.name, approvedAt: x.at.toISOString(), estimated: x.estimated })),
  };
}

// ── 03·04 매출 ──
async function computeRevenue(ctx: Ctx) {
  const to = ctx.now;
  const from = new Date(to.getTime() - 30 * DAY);
  const [main, social, mall] = await Promise.all([mainOrders(from, to), socialOrders(from, to), mallOrders(from, to)]);
  const m: Record<ChannelKey, Money> = { card: { amount: 0, count: 0 }, bank: { amount: 0, count: 0 }, mall: { amount: 0, count: 0 } };
  for (const o of main) {
    if (mainIsTest(o, ctx)) continue;
    const k: ChannelKey = isBankOrder(o) ? "bank" : "card";
    m[k].amount += mainProductAmount(o);
    m[k].count += 1;
  }
  for (const o of social) {
    if (socialIsTest(o, ctx)) continue;
    const k: ChannelKey = isBankOrder(o) ? "bank" : "card";
    m[k].amount += socialProductAmount(o);
    m[k].count += 1;
  }
  for (const o of mall) {
    m.mall.amount += Math.max(0, r0(n(o.itemAmount)));
    m.mall.count += 1;
  }
  const total: Money = { amount: m.card.amount + m.bank.amount + m.mall.amount, count: m.card.count + m.bank.count + m.mall.count };
  return { range: { from: from.toISOString(), to: to.toISOString() }, ...m, total };
}

// ── 05 라방 구매 전환율 ──
async function computeConversion(ctx: Ctx): Promise<NonNullable<KpiResult["conversion"]>> {
  const windowMs = ctx.settings.convWindowMin * 60 * 1000;
  const since = new Date(ctx.now.getTime() - 30 * DAY);
  const lives: any[] = await db.liveStream.findMany({
    where: { startedAt: { gte: since, lte: ctx.now } },
    select: { id: true, title: true, sellerId: true, shareCode: true, status: true, platform: true, startedAt: true, endedAt: true, seller: { select: { userId: true, shopName: true } } },
    orderBy: { startedAt: "desc" },
  });
  const real = lives.filter((l) => !ctx.tests.has(l.seller?.userId));
  const empty = { rate: null, buyers: 0, viewers: 0, lives: 0, exactLives: 0, estimatedLives: 0, exactRate: null, selfLives: 0, selfViewers: 0, selfBuyers: 0, selfRate: null, windowMin: ctx.settings.convWindowMin, list: [] };
  if (!real.length) return empty;
  const endOf = (l: any) => {
    const st = new Date(l.startedAt).getTime();
    if (l.endedAt) return new Date(l.endedAt).getTime();
    if (l.status === "LIVE") return ctx.now.getTime();
    return st + 3 * 60 * 60 * 1000; // 종료 시각이 없는 옛 방송은 3시간으로 본다
  };

  // 시청 기록(표가 없으면 빈 값 → 모두 추정으로)
  let logs: any[] = [];
  let loggingStart: number | null = null;
  try {
    logs = await db.liveViewerLog.findMany({ where: { liveStreamId: { in: real.map((l) => l.id) } }, select: { liveStreamId: true, viewerKey: true, userId: true, firstSeenAt: true, lastSeenAt: true } });
    const first = await db.liveViewerLog.findFirst({ orderBy: { firstSeenAt: "asc" }, select: { firstSeenAt: true } });
    loggingStart = first ? new Date(first.firstSeenAt).getTime() : null;
  } catch {
    logs = [];
  }
  // 시청자 = 30초 이상 본 사람. 로그인한 시청자는 기기·브라우저가 달라도 회원 1명으로 센다(2026-12-06 보완 ③)
  const viewersBy = new Map<string, { keys: Set<string>; users: Set<string>; ids: Set<string> }>();
  const loggedLives = new Set<string>(logs.map((v) => v.liveStreamId)); // 기록이 한 줄이라도 있는 방송 = 정확 집계
  const keyUser = new Map<string, string>(); // 방송:시청자키 → 회원(같은 브라우저에서 한 번이라도 로그인했으면)
  for (const v of logs) if (v.userId) keyUser.set(`${v.liveStreamId}:${v.viewerKey}`, v.userId);
  for (const v of logs) {
    if ((new Date(v.lastSeenAt).getTime() - new Date(v.firstSeenAt).getTime()) / 1000 < MIN_WATCH_SEC) continue;
    const e = viewersBy.get(v.liveStreamId) ?? { keys: new Set<string>(), users: new Set<string>(), ids: new Set<string>() };
    const uid = v.userId ?? keyUser.get(`${v.liveStreamId}:${v.viewerKey}`) ?? null;
    e.keys.add(v.viewerKey);
    if (uid) e.users.add(uid);
    e.ids.add(uid ? `u:${uid}` : `v:${v.viewerKey}`);
    viewersBy.set(v.liveStreamId, e);
  }
  // 유튜브 동시 송출을 켠 방송(실패한 것 제외) — 유튜브 시청자는 셀 수 없어 '자체 송출 정확 기준'에서 뺀다
  const simulcast = new Set<string>();
  try {
    const rows: any[] = await db.liveSimulcast.findMany({ where: { liveStreamId: { in: real.map((l) => l.id) } }, select: { liveStreamId: true, status: true } });
    for (const r of rows) if (r.status !== "FAILED") simulcast.add(r.liveStreamId);
  } catch {}

  // 방송 기간에 걸친 주문(셀러별)
  const minStart = Math.min(...real.map((l) => new Date(l.startedAt).getTime()));
  const maxEnd = Math.max(...real.map((l) => endOf(l))) + windowMs;
  const sellerIds = [...new Set(real.map((l) => l.sellerId))];
  const from = new Date(minStart);
  const to = new Date(Math.min(maxEnd, ctx.now.getTime() + 1000));
  const [mainRows, socialRows] = await Promise.all([
    db.order.findMany({
      where: { sellerId: { in: sellerIds }, paymentStatus: "COMPLETED", status: { notIn: CANCELLED }, AND: [paidBetween(from, to)] },
      select: { id: true, userId: true, sellerId: true, paidAt: true, createdAt: true, viewerKey: true, liveStreamId: true, seller: { select: { userId: true } } },
    }).catch(() =>
      // viewerKey 칸이 아직 없을 때
      db.order.findMany({
        where: { sellerId: { in: sellerIds }, paymentStatus: "COMPLETED", status: { notIn: CANCELLED }, AND: [paidBetween(from, to)] },
        select: { id: true, userId: true, sellerId: true, paidAt: true, createdAt: true, seller: { select: { userId: true } } },
      }),
    ),
    db.socialOrder.findMany({
      where: { sellerId: { in: sellerIds }, paymentStatus: "PAID", orderType: "CARD", AND: [paidBetween(from, to), { OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] }] },
      select: { id: true, buyerUserId: true, sellerId: true, paidAt: true, createdAt: true, liveStreamId: true, viewerKey: true },
    }).catch(() =>
      db.socialOrder.findMany({
        where: { sellerId: { in: sellerIds }, paymentStatus: "PAID", orderType: "CARD", AND: [paidBetween(from, to), { OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] }] },
        select: { id: true, buyerUserId: true, sellerId: true, paidAt: true, createdAt: true, liveStreamId: true },
      }),
    ),
  ]);
  // 방송 특가 주문(방송 id 가 정확히 남는다)
  let priceRows: any[] = [];
  try {
    priceRows = await db.livePriceOrder.findMany({ where: { liveStreamId: { in: real.map((l) => l.id) } }, select: { liveStreamId: true, orderId: true } });
  } catch {}
  const priceOrdersBy = new Map<string, Set<string>>();
  for (const p of priceRows) {
    const s = priceOrdersBy.get(p.liveStreamId) ?? new Set<string>();
    s.add(p.orderId);
    priceOrdersBy.set(p.liveStreamId, s);
  }
  type O = { id: string; userId: string | null; viewerKey: string | null; sellerId: string; at: number; liveId: string | null; test: boolean };
  const orders: O[] = [
    ...mainRows.map((o: any) => ({ id: o.id, userId: o.userId ?? null, viewerKey: o.viewerKey ?? null, sellerId: o.sellerId, at: new Date(o.paidAt ?? o.createdAt).getTime(), liveId: o.liveStreamId ?? null, test: !!((o.userId && ctx.tests.has(o.userId)) || (o.seller?.userId && ctx.tests.has(o.seller.userId))) })),
    ...socialRows.map((o: any) => ({ id: o.id, userId: o.buyerUserId ?? null, viewerKey: o.viewerKey ?? null, sellerId: o.sellerId, at: new Date(o.paidAt ?? o.createdAt).getTime(), liveId: o.liveStreamId ?? null, test: !!(o.buyerUserId && ctx.tests.has(o.buyerUserId)) })),
  ];
  // 주문은 이미 결제 완료·취소 아님으로 걸렀다. 방송 특가 주문 중 취소된 건은 orders 에 없으므로 자연히 빠진다
  const orderById = new Map(orders.map((o) => [o.id, o]));

  // 과거 방송(시청 기록 시작 전)은 방문 통계로 추정
  async function estimateViewers(l: any, st: number, en: number): Promise<{ keys: Set<string>; users: Set<string>; ids: Set<string> } | null> {
    try {
      const pvs: any[] = await db.analyticsPageView.findMany({
        where: { pageType: "LIVE", createdAt: { gte: new Date(st), lte: new Date(en) }, path: { startsWith: `/live/${l.shareCode}` } },
        select: { sessionId: true, visitorId: true },
        take: 20000,
      });
      const keys = new Set<string>(pvs.map((p) => p.visitorId));
      const sids = [...new Set(pvs.map((p) => p.sessionId))];
      const users = new Set<string>();
      for (let i = 0; i < sids.length; i += 1000) {
        const ss: any[] = await db.analyticsSession.findMany({ where: { id: { in: sids.slice(i, i + 1000) }, userId: { not: null } }, select: { userId: true } });
        for (const s of ss) users.add(s.userId);
      }
      return { keys, users, ids: new Set<string>([...keys].map((k) => `v:${k}`)) };
    } catch {
      return null;
    }
  }

  // 구매자도 회원 기준으로 1명(비회원 주문이라도 그 브라우저에서 로그인해 본 적 있으면 그 회원)
  const buyerId = (o: { id: string; userId: string | null; viewerKey: string | null }, liveId: string) => {
    const uid = o.userId ?? (o.viewerKey ? keyUser.get(`${liveId}:${o.viewerKey}`) : undefined);
    return uid ? `u:${uid}` : o.viewerKey ? `v:${o.viewerKey}` : `o:${o.id}`;
  };
  const list: NonNullable<KpiResult["conversion"]>["list"] = [];
  let buyers = 0, viewers = 0, exactBuyers = 0, exactViewers = 0, exactLives = 0, estimatedLives = 0;
  let selfLives = 0, selfViewers = 0, selfBuyers = 0;
  for (const l of real) {
    const st = new Date(l.startedAt).getTime();
    const en = endOf(l);
    const winEnd = en + windowMs;
    // 시청 기록이 있는 방송, 또는 시청 기록을 시작한 뒤에 시작한 방송은 정확 집계. 그 전 방송은 방문 통계로 추정
    const exact = loggedLives.has(l.id) || (loggingStart !== null && st >= loggingStart);
    let v: { keys: Set<string>; users: Set<string>; ids: Set<string> } | null = viewersBy.get(l.id) ?? (exact ? { keys: new Set(), users: new Set(), ids: new Set() } : null);
    if (!exact) v = await estimateViewers(l, st, en);
    const vk = v?.keys ?? new Set<string>();
    const vu = v?.users ?? new Set<string>();
    const ids = new Set<string>();
    for (const o of orders) {
      if (o.test || o.sellerId !== l.sellerId || o.at < st || o.at > winEnd) continue;
      const watched = (o.viewerKey && exact && vk.has(o.viewerKey)) || (o.userId && vu.has(o.userId));
      const direct = o.liveId === l.id;
      if (watched || direct) ids.add(buyerId(o, l.id));
    }
    for (const oid of priceOrdersBy.get(l.id) ?? []) {
      const o = orderById.get(oid);
      if (!o || o.test) continue;
      ids.add(buyerId(o, l.id));
    }
    const vc = v?.ids.size ?? 0; // 회원은 1명으로 합친 시청자 수
    const bc = ids.size;
    const self = exact && String(l.platform ?? "").toUpperCase() === "IVS" && !simulcast.has(l.id);
    if (exact) exactLives++; else estimatedLives++;
    if (self) selfLives++;
    if (vc > 0) {
      viewers += vc;
      buyers += bc;
      if (exact) { exactViewers += vc; exactBuyers += bc; }
      if (self) { selfViewers += vc; selfBuyers += bc; }
    }
    list.push({ liveId: l.id, title: l.title, seller: l.seller?.shopName ?? "-", startedAt: new Date(st).toISOString(), viewers: vc, buyers: bc, rate: pct(bc, vc), estimated: !exact, self });
  }
  return { rate: pct(buyers, viewers), buyers, viewers, lives: real.length, exactLives, estimatedLives, exactRate: pct(exactBuyers, exactViewers), selfLives, selfViewers, selfBuyers, selfRate: pct(selfBuyers, selfViewers), windowMin: ctx.settings.convWindowMin, list };
}

// ── 06 재구매율 ──
async function computeRepeat(ctx: Ctx): Promise<NonNullable<KpiResult["repeat"]>> {
  const to = ctx.now;
  const from = new Date(to.getTime() - 90 * DAY);
  const [main, social, mall] = await Promise.all([mainOrders(from, to), socialOrders(from, to), mallOrders(from, to)]);
  const userIds = new Set<string>();
  for (const o of main) if (o.userId) userIds.add(o.userId);
  for (const o of social) if (o.buyerUserId) userIds.add(o.buyerUserId);
  for (const o of mall) if (o.userId) userIds.add(o.userId);
  const phoneOfUser = new Map<string, string | null>();
  const uids = [...userIds];
  for (let i = 0; i < uids.length; i += 1000) {
    const us: any[] = await db.user.findMany({ where: { id: { in: uids.slice(i, i + 1000) } }, select: { id: true, phone: true } });
    for (const u of us) phoneOfUser.set(u.id, phoneKey(u.phone));
  }
  // 같은 고객: 전화번호(회원 전화번호 우선) → 없으면 회원 id
  const keyOf = (userId: string | null | undefined, phone: unknown) => {
    const p = (userId ? phoneOfUser.get(userId) : null) ?? phoneKey(phone);
    if (p) return `p:${p}`;
    return userId ? `u:${userId}` : null;
  };
  const counts = new Map<string, number>();
  const mallKeys = new Set<string>();
  const add = (k: string | null) => { if (k) counts.set(k, (counts.get(k) ?? 0) + 1); };
  for (const o of main) if (!mainIsTest(o, ctx)) add(keyOf(o.userId, o.shippingPhone));
  for (const o of social) if (!socialIsTest(o, ctx)) add(keyOf(o.buyerUserId, o.phone));
  for (const o of mall) {
    if (o.userId && ctx.tests.has(o.userId)) continue;
    const k = keyOf(o.userId, o.receiverPhone);
    add(k);
    if (k) mallKeys.add(k);
  }
  let repeaters = 0;
  for (const c of counts.values()) if (c >= 2) repeaters++;
  return { rate: pct(repeaters, counts.size), repeaters, customers: counts.size, mallCustomers: mallKeys.size };
}

// ── 07 판매 상품 수(상품 단위) ──
async function computeProducts(): Promise<NonNullable<KpiResult["products"]>> {
  const onSale = { isActive: true, isApproved: true };
  const [catalog, catalogPartner, catalogSeller, direct, quick, mallOnly] = await Promise.all([
    db.product.count({ where: onSale }),
    db.product.count({ where: { ...onSale, middleAdminId: { not: null } } }),
    db.product.count({ where: { ...onSale, middleAdminId: null, sellerId: { not: null } } }),
    db.directProduct.count({ where: { isActive: true } }).catch(() => 0),
    db.sellerQuickProduct.count({ where: { isActive: true } }).catch(() => 0),
    // 상품관리와 연결된 몰 상품은 상품관리 쪽에서 이미 셌으므로 뺀다
    db.mallProduct.count({ where: { isActive: true, isSoldOut: false, linkedProductId: null } }).catch(() => 0),
  ]);
  const catalogIzbeau = Math.max(0, catalog - catalogPartner - catalogSeller);
  return { total: catalog + direct + quick + mallOnly, catalog, catalogIzbeau, catalogPartner, catalogSeller, direct, quick, mallOnly };
}

// ── 08 본사 마진율 ──
async function computeMargin(ctx: Ctx): Promise<NonNullable<KpiResult["margin"]>> {
  const to = ctx.now;
  const from = new Date(to.getTime() - 30 * DAY);
  const rate = ctx.settings.defaultCostRate;
  const byPay = { card: emptyMarginPart(), bank: emptyMarginPart(), mall: emptyMarginPart() };
  const prod = new Map<string, MarginProductRow>();
  const izRev = new Map<string, number>(); // 상품별 본사가 받는 돈(일반 주문: 공급가 / 몰: 판매금액) — 상품별 마진 계산용
  const missing = new Set<string>();
  let costEstimated = false;
  let costZeroed = false;
  const prodRow = (key: string, kind: "product" | "mall", id: string, name: string) => {
    let r = prod.get(key);
    if (!r) { r = { key, kind, id, name, sales: 0, supply: 0, cost: 0, qty: 0, costKnown: true, margin: 0, rate: null }; prod.set(key, r); }
    return r;
  };

  // ① 일반 주문(셀러샵) — 본사 공급 상품만(파트너 직접 소싱·셀러 직접 상품 제외). 정산·관리자 수익과 같은 계산(lib/partnerSplit)
  if (PARTNER_SPLIT_ENABLED) {
    const itemSelect = { id: true, productId: true, productName: true, quantity: true, totalPrice: true, supplyPriceSnap: true, priceModelSnap: true, productCommissionRateSnap: true, sellerFeeRateSnap: true, supplierFeeRateSnap: true, isSellerProductSnap: true, recipientRole: true, recipientId: true };
    let orders: any[];
    let snapReady = true;
    try {
      orders = await mainOrders(from, to, { items: { select: { ...itemSelect, izbeauCostSnap: true } } });
    } catch {
      snapReady = false; // 원가 칸이 아직 없을 때
      orders = await mainOrders(from, to, { items: { select: itemSelect } });
    }
    orders = orders.filter((o) => !mainIsTest(o, ctx));
    const fees = await getPlatformFees();
    const pids = [...new Set(orders.flatMap((o) => o.items.map((i: any) => i.productId)))];
    let products: any[] = [];
    const baseSel = { id: true, name: true, supplyPrice: true, priceModel: true, commissionRate: true, sellerId: true, middleAdminId: true, categoryId: true };
    if (pids.length) {
      try { products = await db.product.findMany({ where: { id: { in: pids } }, select: { ...baseSel, izbeauCostPrice: true } }); }
      catch { products = await db.product.findMany({ where: { id: { in: pids } }, select: baseSel }); }
    }
    const pmap = new Map(products.map((p) => [p.id, p]));
    const book = await loadSplitRateBook({ sellerIds: orders.map((o) => o.sellerId), orderItemIds: orders.flatMap((o) => o.items.map((i: any) => i.id)) });
    const izRes = await izbeauRateResolver();
    const izRateOf = (pid: string) => izRes.rateOfCategory(pmap.get(pid)?.categoryId);
    const snapWrites = new Map<string, string[]>(); // 원가값 → 주문 상품 id (처음 계산할 때 원가 고정)
    for (const o of orders) {
      const orderRate = o.sellerFeeRateSnap != null ? n(o.sellerFeeRateSnap) : o.seller?.commissionRate != null ? n(o.seller.commissionRate) : fees.sellerFeeRate;
      const calcs = calcOrderItems({ sellerId: o.sellerId, totalAmount: o.totalAmount, discountAmount: o.discountAmount, finalAmount: o.finalAmount, shippingFee: o.shippingFee, partialCancelAmount: o.partialCancelAmount, items: o.items }, (id) => pmap.get(id) as any, orderRate, book, izRateOf);
      const keep = keepRatio(o);
      const part = emptyMarginPart();
      let agBase = 0;
      let any = false;
      o.items.forEach((it: any, idx: number) => {
        const c = calcs[idx];
        if (!c || !c.izbeau) return;
        any = true;
        const p = pmap.get(it.productId);
        const snap = it.izbeauCostSnap != null ? n(it.izbeauCostSnap) : null;
        const live = p?.izbeauCostPrice != null ? n(p.izbeauCostPrice) : null;
        const unit = snap ?? live;
        let cost: number;
        if (unit !== null) cost = unit * it.quantity * keep;
        else {
          cost = (c.supply * rate) / 100;
          missing.add(`p:${it.productId}`);
          if (rate > 0) costEstimated = true; else costZeroed = true;
        }
        if (snapReady && snap === null && live !== null) {
          const k = String(live);
          snapWrites.set(k, [...(snapWrites.get(k) ?? []), it.id]);
        }
        part.sales += c.payBase;
        part.sellerPartner += Math.max(0, c.payBase - c.supply);
        part.cost += cost;
        part.izbeauFee += c.izbeauFee;
        part.bonus += c.bonus;
        if (o.agencyIdSnap) agBase += agencyBaseOfItem(c, o.agencyBaseSnap === "SUPPLY" ? "SUPPLY" : "SALE");
        const row = prodRow(`p:${it.productId}`, "product", it.productId, p?.name ?? it.productName ?? "-");
        row.sales += c.payBase;
        row.supply += c.supply;
        izRev.set(row.key, (izRev.get(row.key) ?? 0) + c.supply);
        row.cost += cost;
        row.qty += it.quantity * keep;
        if (unit === null) row.costKnown = false;
      });
      if (!any) continue;
      part.agencyFee += r0((agBase * n(o.agencyRateSnap)) / 100);
      part.orderCount = 1;
      part.shipping = ctx.settings.shipCostMain;
      const k: ChannelKey = isBankOrder(o) ? "bank" : "card";
      byPay[k] = addMarginPart(byPay[k], part);
    }
    // 원가 고정(스냅샷) — 실패해도 계산 결과에는 영향 없음
    for (const [v, ids] of snapWrites) {
      for (let i = 0; i < ids.length; i += 500) {
        await db.orderItem.updateMany({ where: { id: { in: ids.slice(i, i + 500) }, izbeauCostSnap: null }, data: { izbeauCostSnap: v } }).catch((e: any) => console.error("[adminKpi] 원가 고정 실패:", e?.message));
      }
    }
  }

  // ② K 브랜드몰 — 돈 나누기 합계는 관리자 수익 화면과 같은 계산(lib/mall/brandSplit)
  {
    const sp = await brandMallSplit(db, { gte: from, lt: to });
    const part = emptyMarginPart();
    part.sales = sp.sales;
    part.orderCount = sp.orderCount;
    part.sellerPartner = sp.reward - sp.rewardBySellerda; // 본사가 낸 셀러 적립금(크루 포인트 포함)
    part.izbeauFee = sp.izbeauFee;
    part.agencyFee = sp.agencyFee;
    part.partnerFee = sp.partnerFee + sp.partnerAgencyFee;
    part.cardFee = sp.cardFeeItem;
    part.shipping = ctx.settings.shipCostMall * sp.orderCount;
    // 원가: 몰 주문 상품별
    const orders = await mallOrders(from, to);
    const ids = orders.map((o: any) => o.id);
    let items: any[] = [];
    let snapReady = true;
    const sel = { id: true, productId: true, productName: true, quantity: true, unitSupply: true, lineAmount: true };
    for (let i = 0; i < ids.length; i += 1000) {
      const chunk = ids.slice(i, i + 1000);
      try { items.push(...(await db.mallOrderItem.findMany({ where: { orderId: { in: chunk } }, select: { ...sel, izbeauCostSnap: true } }))); }
      catch { snapReady = false; items.push(...(await db.mallOrderItem.findMany({ where: { orderId: { in: chunk } }, select: sel }))); }
    }
    const mpids = [...new Set(items.map((x) => x.productId))];
    let mps: any[] = [];
    if (mpids.length) {
      try { mps = await db.mallProduct.findMany({ where: { id: { in: mpids } }, select: { id: true, name: true, linkedProductId: true, izbeauCostPrice: true } }); }
      catch { mps = await db.mallProduct.findMany({ where: { id: { in: mpids } }, select: { id: true, name: true, linkedProductId: true } }); }
    }
    const mpm = new Map(mps.map((p) => [p.id, p]));
    const linkedIds = [...new Set(mps.map((p) => p.linkedProductId).filter(Boolean))];
    let linked: any[] = [];
    if (linkedIds.length) {
      try { linked = await db.product.findMany({ where: { id: { in: linkedIds } }, select: { id: true, izbeauCostPrice: true } }); } catch {}
    }
    const lm = new Map(linked.map((p) => [p.id, p]));
    const snapWrites = new Map<string, string[]>();
    for (const it of items) {
      const mp = mpm.get(it.productId);
      const own = mp?.izbeauCostPrice != null ? n(mp.izbeauCostPrice) : null;
      const viaLink = mp?.linkedProductId ? lm.get(mp.linkedProductId) : null;
      const linkedCost = viaLink?.izbeauCostPrice != null ? n(viaLink.izbeauCostPrice) : null;
      const snap = it.izbeauCostSnap != null ? n(it.izbeauCostSnap) : null;
      const liveCost = own ?? linkedCost;
      const unit = snap ?? liveCost;
      const supply = n(it.unitSupply) * it.quantity;
      let cost: number;
      // 연결된 몰 상품은 상품관리 쪽 상품으로 묶어 보여 준다(원가도 그쪽)
      const key = mp?.linkedProductId && own == null ? `p:${mp.linkedProductId}` : `m:${it.productId}`;
      if (unit !== null) cost = unit * it.quantity;
      else {
        cost = (supply * rate) / 100;
        missing.add(key);
        if (rate > 0) costEstimated = true; else costZeroed = true;
      }
      if (snapReady && snap === null && liveCost !== null) {
        const k = String(liveCost);
        snapWrites.set(k, [...(snapWrites.get(k) ?? []), it.id]);
      }
      part.cost += cost;
      const row = prodRow(key, key.startsWith("p:") ? "product" : "mall", key.slice(2), mp?.name ?? it.productName ?? "-");
      row.sales += n(it.lineAmount);
      row.supply += supply;
      izRev.set(row.key, (izRev.get(row.key) ?? 0) + n(it.lineAmount));
      row.cost += cost;
      row.qty += it.quantity;
      if (unit === null) row.costKnown = false;
    }
    for (const [v, idsW] of snapWrites) {
      for (let i = 0; i < idsW.length; i += 500) {
        await db.mallOrderItem.updateMany({ where: { id: { in: idsW.slice(i, i + 500) }, izbeauCostSnap: null }, data: { izbeauCostSnap: v } }).catch((e: any) => console.error("[adminKpi] 몰 원가 고정 실패:", e?.message));
      }
    }
    byPay.mall = part;
  }

  const main = addMarginPart(byPay.card, byPay.bank);
  const total = addMarginPart(main, byPay.mall);
  const products = [...prod.values()]
    .map((r) => {
      // 상품별 마진(물류비·수수료 배분 전): 본사가 받는 돈(일반 주문 공급가 + 몰 판매금액) − 원가
      const margin = (izRev.get(r.key) ?? 0) - r.cost;
      return { ...r, sales: r0(r.sales), supply: r0(r.supply), cost: r0(r.cost), qty: Math.round(r.qty * 100) / 100, margin: r0(margin), rate: pct(margin, r.sales) };
    })
    .sort((a, b) => b.sales - a.sales);
  const round = (p: MarginPart): MarginPart => { const o = { ...p }; for (const k of Object.keys(o) as (keyof MarginPart)[]) o[k] = r0(o[k]); return o; };
  const T = round(total);
  return {
    main: round(main),
    mall: round(byPay.mall),
    total: T,
    margin: marginOf(T),
    rate: pct(marginOf(T), T.sales),
    realMargin: realMarginOf(T),
    realRate: pct(realMarginOf(T), T.sales),
    byPay: { card: round(byPay.card), bank: round(byPay.bank), mall: round(byPay.mall) },
    missingCostProducts: missing.size,
    costEstimated,
    costZeroed,
    products,
  };
}

// ── 묶어서 계산 + 1시간 캐시 ──
type Cache = { at: number; value: KpiResult };
const g = globalThis as any;

async function computeAll(): Promise<KpiResult> {
  const t0 = Date.now();
  const now = new Date();
  const [tests, settings] = await Promise.all([testUserIds(), getKpiSettings()]);
  const sellerUser = new Map<string, string>();
  try {
    const sps: any[] = await db.sellerProfile.findMany({ select: { id: true, userId: true } });
    for (const s of sps) sellerUser.set(s.id, s.userId);
  } catch {}
  const ctx: Ctx = { now, tests, settings, sellerUser };
  const errors: KpiResult["errors"] = [];
  const safe = async <T>(section: string, fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (e) {
      console.error(`[adminKpi] ${section} 계산 실패:`, e);
      errors.push({ section, message: (e as Error)?.message?.split("\n").slice(-1)[0]?.slice(0, 200) ?? String(e) });
      return null;
    }
  };
  // 무거운 계산이 DB 연결을 한꺼번에 잡지 않도록 순서대로
  const activeSellers = await safe("활동 셀러 수", () => computeActiveSellers(ctx));
  const newSellers = await safe("신규 셀러 유입", () => computeNewSellers(ctx));
  const revenue = await safe("매출", () => computeRevenue(ctx));
  const conversion = await safe("라방 구매 전환율", () => computeConversion(ctx));
  const repeat = await safe("재구매율", () => computeRepeat(ctx));
  const products = await safe("판매 상품 수", () => computeProducts());
  const margin = await safe("본사 마진율", () => computeMargin(ctx));
  const per = (v: number) => (activeSellers && activeSellers.value > 0 ? r0(v / activeSellers.value) : null);
  const avg = (m: Money) => (m.count > 0 ? r0(m.amount / m.count) : null);
  return {
    computedAt: now.toISOString(),
    ms: Date.now() - t0,
    settings,
    errors,
    activeSellers,
    newSellers,
    revenue,
    revenuePerSeller: revenue ? { card: per(revenue.card.amount), bank: per(revenue.bank.amount), mall: per(revenue.mall.amount), total: per(revenue.total.amount) } : null,
    aov: revenue ? { card: avg(revenue.card), bank: avg(revenue.bank), mall: avg(revenue.mall), total: avg(revenue.total) } : null,
    conversion,
    repeat,
    products,
    margin,
  };
}

/** 핵심 지표(1시간 캐시). force=true 면 새로 계산 */
export async function getAdminKpi(opts: { force?: boolean } = {}): Promise<KpiResult> {
  const c: Cache | undefined = g.__sdAdminKpi;
  if (!opts.force && c && Date.now() - c.at < TTL_MS) return c.value;
  if (g.__sdAdminKpiInflight) return g.__sdAdminKpiInflight;
  const p = computeAll()
    .then((value) => {
      g.__sdAdminKpi = { at: Date.now(), value } as Cache;
      return value;
    })
    .finally(() => {
      g.__sdAdminKpiInflight = null;
    });
  g.__sdAdminKpiInflight = p;
  return p;
}

/** 설정·원가를 바꾼 뒤 다음 화면에서 새로 계산되게 */
export function invalidateAdminKpi() {
  g.__sdAdminKpi = undefined;
}
