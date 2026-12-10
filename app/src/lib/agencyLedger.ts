// 에이전시 정산 예정 → 정산 확정 → 출금 (2026-12-04, K 라이브 박스)
//  2026-12-08 에이전시가 여러 파트너에 소속될 수 있다 → 한 장부에 '독립 활동(본사 수수료, 달별)' + '파트너별(주문별)' + '에이전시 채널 방송(주문별)'을 함께 담고,
//  화면에는 파트너별·독립 활동별로 나누어 보여 준다. 출금은 합계에서 한 번에 신청한다.
//  - 일반 에이전시(본사가 수수료를 줌): 기존 월 수수료(lib/agency.agencyReport)를 달마다 묶어서 본다.
//    그달 수수료의 확정일 = 정산 확정일 규칙(매월 N일 → 다음 달 N일 / N영업일 → 그달 말일 + N영업일).
//    예전 방식으로 '입금 완료'를 누른 달(mall_agency_payouts)은 확정·지급된 것으로 본다(두 번 지급되지 않게).
//  - 파트너 소속 에이전시(파트너 몫에서 줌): 주문마다 — K 라이브 박스 주문은 lib/settlement.partnerOrderShares 의 에이전시 몫(파트너 몫까지만),
//    K 브랜드몰 주문은 주문 때 정한 금액(fixedFee). 주문마다 결제일 기준 확정일.
//  - 출금 가능 = 확정 합계 − 예전 입금 완료 − 출금 지급 완료 − 출금 신청 중. 신청은 한 번에 1건.
//  - 표가 없으면(SQL 실행 전) 출금은 막고 금액만 보여 준다. K 라이브 박스 코드는 이 파일을 쓰지 않는다.
// 서버 전용.
import { prisma } from "@/lib/prisma";
import { isReadonlyPreview } from "@/lib/izbeau/readonly";
import { isSettlementReleased, toYmd } from "@/lib/businessDays";
import { AgencyError, MALL_SALES, agencyMonthlyFees, kstMonth, testOrderIds } from "@/lib/agency";
import { agencyLinks } from "@/lib/partnerAgency";
import { mallCardAmounts } from "@/lib/cardFee";
import { resolveSettleRule } from "@/lib/settleRule";
import { monthSettleDate, ruleLabel, settleDateOf, type SettleRule } from "@/lib/settleRuleShared";
import { writeAdminNotifications, writeNotifications } from "@/lib/notifications";
import { payoutRequestNotice, payoutResultNotice } from "@/lib/payoutNotifications";

type Db = any;
const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const r0 = (v: number) => Math.round(v);
export const AGENCY_PAYOUT_MIN = 1000;

export type AgencyLedgerLine = {
  key: string; // 주문번호 또는 YYYY-MM
  label: string;
  channel: "SELLERDA" | "MALL" | "MONTH";
  saleAt: string | null;
  settleYmd: string;
  amount: number;
  /** 수수료 기준 매출(판매가) */
  base: number;
  /** 판 셀러(SellerProfile.id) — 파트너 소속 에이전시 주문 줄만 */
  sellerId?: string | null;
  confirmed: boolean;
  /** 2026-12-08 어느 몫인지: IZBEAU(독립 활동 — 본사 수수료) | PARTNER(파트너 몫에서) | CHANNEL(에이전시 채널 방송 매출) */
  source?: "IZBEAU" | "PARTNER" | "CHANNEL";
  partnerId?: string | null;
  partnerName?: string | null;
};
export type AgencyLedgerGroup = {
  key: string; // IZBEAU | CHANNEL | 파트너 id
  source: "IZBEAU" | "PARTNER" | "CHANNEL";
  label: string;
  rate: number | null; // 파트너 몫: 연결 수수료 %, 독립 활동: null(달별 요율은 줄마다)
  status: string | null; // 파트너 연결 상태
  scheduled: number;
  confirmed: number;
  count: number;
};
export type AgencyPayoutRow = { id: string; amount: number; status: "REQUESTED" | "PAID" | "REJECTED"; requestedAt: string; processedAt: string | null; rejectReason: string | null; bankName: string | null; accountMasked: string | null };
export type AgencyLedger = {
  kind: "IZBEAU" | "PARTNER" | "MIXED";
  /** 2026-12-08 파트너별·독립 활동별·채널 방송 합계 */
  groups: AgencyLedgerGroup[];
  partnerName: string | null;
  partnerRate: number | null;
  ruleText: string;
  ruleOwn: boolean;
  scheduled: number; // 정산 예정(확정 전)
  confirmed: number; // 정산 확정 누적
  paidLegacy: number; // 예전 '월 입금 완료' 누적
  paid: number; // 출금 지급 완료 누적
  requested: number; // 출금 신청 중
  withdrawable: number;
  deficit: number; // 취소 등으로 지급액이 확정액보다 많아진 금액(다음 정산에서 차감)
  lines: AgencyLedgerLine[];
  payouts: AgencyPayoutRow[];
  ready: boolean; // 출금 표가 있는지
};

const maskAcct = (a: string | null | undefined) => (a ? (a.length <= 4 ? a : "*".repeat(Math.max(0, a.length - 4)) + a.slice(-4)) : null);
const monthsBetween = (from: string, to: string) => {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
};

async function payoutTotals(agencyId: string, db: Db) {
  const totals = await db.sellerdaAgencyPayoutRequest.groupBy({
    by: ["status"], where: { agencyId, status: { in: ["PAID", "REQUESTED"] } }, _sum: { amount: true },
  });
  const total = (status: string) => n(totals.find((row: { status: string }) => row.status === status)?._sum.amount);
  return { paid: total("PAID"), requested: total("REQUESTED") };
}

async function payoutRows(agencyId: string, db: Db): Promise<{ rows: AgencyPayoutRow[]; ready: boolean; paid: number; requested: number }> {
  if (!db.sellerdaAgencyPayoutRequest) return { rows: [], ready: false, paid: 0, requested: 0 };
  try {
    const [rows, totals] = await Promise.all([
      db.sellerdaAgencyPayoutRequest.findMany({ where: { agencyId }, orderBy: { requestedAt: "desc" }, take: 200 }),
      payoutTotals(agencyId, db),
    ]);
    return {
      ready: true,
      ...totals,
      rows: rows.map((r: any) => ({
        id: r.id,
        amount: n(r.amount),
        status: r.status === "PAID" || r.status === "REJECTED" ? r.status : "REQUESTED",
        requestedAt: new Date(r.requestedAt).toISOString(),
        processedAt: r.processedAt ? new Date(r.processedAt).toISOString() : null,
        rejectReason: r.rejectReason ?? null,
        bankName: r.bankName ?? null,
        accountMasked: maskAcct(r.accountNumber),
      })),
    };
  } catch (error) {
    if ((error as { code?: string }).code !== "P2021") throw error;
    return { rows: [], ready: false, paid: 0, requested: 0 };
  }
}

/** 파트너 소속 에이전시 — 파트너 1곳의 주문별 수수료 줄(주문 때 남긴 기록 기준) */
async function partnerAgencyLines(agencyId: string, middleAdminId: string, rule: SettleRule, now: Date, db: Db): Promise<AgencyLedgerLine[]> {
  const snaps = await db.sellerdaPartnerAgencyOrder.findMany({ where: { agencyId, middleAdminId } });
  if (!snaps.length) return [];
  const lines: AgencyLedgerLine[] = [];
  // K 라이브 박스 주문: 파트너 정산 계산과 같은 숫자(파트너 몫까지만)를 쓴다
  const mainSnaps = snaps.filter((x: any) => x.channel === "SELLERDA");
  if (mainSnaps.length) {
    const { partnerOrderShares, getPlatformFees } = await import("@/lib/settlement");
    const shares = await partnerOrderShares(middleAdminId, await getPlatformFees());
    for (const sh of shares) {
      if (sh.agencyId !== agencyId || sh.agencyFee <= 0) continue;
      const at = sh.order.paidAt ?? sh.order.createdAt;
      const d = settleDateOf(at, rule);
      lines.push({ key: sh.order.orderNumber, label: sh.names.slice(0, 2).join(", ") || "상품 주문", channel: "SELLERDA", saleAt: at.toISOString(), settleYmd: toYmd(d), amount: sh.agencyFee, base: sh.agencyBase, sellerId: sh.sellerId, confirmed: isSettlementReleased(d, now), source: "PARTNER", partnerId: middleAdminId });
    }
  }
  // K 브랜드몰 주문: 주문 때 파트너 수수료에서 뗀 금액(취소·반품 주문 제외, 테스트 주문 제외)
  const mallSnaps = snaps.filter((x: any) => x.channel === "MALL" && n(x.fixedFee) > 0);
  if (mallSnaps.length) {
    const orders = await db.mallOrder.findMany({ where: { id: { in: mallSnaps.map((x: any) => x.orderId) } }, select: { id: true, orderNumber: true, status: true, paidAt: true, createdAt: true, itemAmount: true, shippingFee: true, finalAmount: true, cardRateSnap: true, captainSellerId: true } });
    const tests = await testOrderIds(db, orders.map((o: any) => o.id));
    const om = new Map<string, any>(orders.map((o: any) => [o.id, o]));
    for (const x of mallSnaps) {
      const o = om.get(x.orderId);
      if (!o || tests.has(o.id) || !MALL_SALES.includes(o.status)) continue;
      const at: Date = o.paidAt ?? o.createdAt;
      const d = settleDateOf(at, rule);
      lines.push({ key: o.orderNumber, label: "K 브랜드몰 주문", channel: "MALL", saleAt: at.toISOString(), settleYmd: toYmd(d), amount: r0(n(x.fixedFee)), base: r0(mallCardAmounts(o).base), sellerId: o.captainSellerId ?? null, confirmed: isSettlementReleased(d, now), source: "PARTNER", partnerId: middleAdminId });
    }
  }
  return lines;
}

/** 이 에이전시 주문 기록이 있거나 연결된 파트너 id 전체(승인 대기·반려 제외) */
async function agencyPartnerIds(agencyId: string, db: Db): Promise<string[]> {
  const [links, snapRows] = await Promise.all([
    agencyLinks(agencyId, db, ["APPROVED", "PAUSED"]),
    db.sellerdaPartnerAgencyOrder ? db.sellerdaPartnerAgencyOrder.findMany({ where: { agencyId }, select: { middleAdminId: true }, distinct: ["middleAdminId"] }) : [],
  ]);
  return [...new Set<string>([...links.map((l) => l.middleAdminId), ...snapRows.map((r: any) => r.middleAdminId as string)])];
}

/** 에이전시 채널 방송 매출 줄(2026-12-08) — lib/liveChannel 이 계산(채널 순이익 − 진행 셀러 출연 수수료) */
async function agencyChannelLines(agencyId: string, rule: SettleRule, now: Date): Promise<AgencyLedgerLine[]> {
  const { channelOrderEarnings } = await import("@/lib/liveChannel");
  const rows = await channelOrderEarnings("AGENCY", agencyId);
  return rows.map((r) => {
    const d = settleDateOf(r.saleAt, rule);
    return { key: r.orderNumber, label: `채널 방송 · ${r.names.slice(0, 2).join(", ") || "상품 주문"}`, channel: "SELLERDA" as const, saleAt: r.saleAt.toISOString(), settleYmd: toYmd(d), amount: r.amount, base: r.base, sellerId: r.appearSellerId, confirmed: isSettlementReleased(d, now), source: "CHANNEL" as const, partnerId: null };
  });
}

/** 일반 에이전시 — 달별 수수료 줄 */
async function izbeauAgencyLines(agencyId: string, rule: SettleRule, now: Date, db: Db): Promise<{ lines: AgencyLedgerLine[]; paidLegacy: number }> {
  const ag = await db.mallAgency.findUnique({ where: { id: agencyId }, select: { createdAt: true } });
  const legacy = await db.mallAgencyPayout.findMany({ where: { agencyId }, orderBy: { month: "asc" } });
  const paidLegacy = legacy.reduce((sum: number, p: any) => sum + n(p.amount), 0);
  const paidMonths = new Set<string>(legacy.map((p: any) => p.month));
  const first = [ag?.createdAt ? kstMonth(new Date(ag.createdAt)) : kstMonth(), ...legacy.map((p: any) => p.month)].sort()[0];
  const months = monthsBetween(first, kstMonth(now));
  const fees = await agencyMonthlyFees(db, agencyId, months, legacy);
  const lines: AgencyLedgerLine[] = [];
  months.forEach((m) => {
    const fee = r0(fees.get(m) ?? 0);
    if (fee === 0 && !paidMonths.has(m)) return;
    const d = monthSettleDate(m, rule);
    lines.push({ key: m, label: `${Number(m.slice(5))}월 수수료`, channel: "MONTH", saleAt: null, settleYmd: toYmd(d), amount: fee, base: 0, confirmed: paidMonths.has(m) || (m < kstMonth(now) && isSettlementReleased(d, now)), source: "IZBEAU", partnerId: null });
  });
  return { lines: lines.reverse(), paidLegacy };
}

/** 파트너 몫 주문별 수수료 줄 전체(모든 소속 파트너, 화면용 300줄 제한 없음). 파트너 연결·기록이 없으면 null */
export async function partnerAgencyAllLines(agencyId: string, db: Db = prisma, now: Date = new Date()): Promise<AgencyLedgerLine[] | null> {
  const mids = await agencyPartnerIds(agencyId, db);
  if (!mids.length) return null;
  const { rule } = await resolveSettleRule("AGENCY", agencyId, db);
  return (await Promise.all(mids.map((mid) => partnerAgencyLines(agencyId, mid, rule, now, db)))).flat();
}

/** 에이전시 채널 방송 매출 줄 전체(화면용) */
export async function agencyChannelAllLines(agencyId: string, db: Db = prisma, now: Date = new Date()): Promise<AgencyLedgerLine[]> {
  const { rule } = await resolveSettleRule("AGENCY", agencyId, db);
  return agencyChannelLines(agencyId, rule, now);
}

export async function agencyLedger(agencyId: string, db: Db = prisma, now: Date = new Date()): Promise<AgencyLedger> {
  const { rule, own } = await resolveSettleRule("AGENCY", agencyId, db);
  const { rows: payouts, ready, paid, requested } = await payoutRows(agencyId, db);
  const [allLinks, mids] = await Promise.all([agencyLinks(agencyId, db, ["APPROVED", "PAUSED"]), agencyPartnerIds(agencyId, db)]);
  const [{ lines: izLines, paidLegacy }, partnerLineSets, channelLines] = await Promise.all([
    izbeauAgencyLines(agencyId, rule, now, db),
    Promise.all(mids.map((mid) => partnerAgencyLines(agencyId, mid, rule, now, db))),
    agencyChannelLines(agencyId, rule, now),
  ]);
  const mps = mids.length ? await db.middleAdminProfile.findMany({ where: { id: { in: mids } }, select: { id: true, name: true } }).catch(() => []) : [];
  const pn = new Map<string, string>(mps.map((m: any) => [m.id, m.name]));
  const partnerLines = partnerLineSets.flat().map((l) => ({ ...l, partnerName: pn.get(l.partnerId ?? "") ?? "파트너" }));
  const lines: AgencyLedgerLine[] = [...izLines, ...partnerLines, ...channelLines].sort((a, b) => (b.saleAt ?? `${b.key}-99`).localeCompare(a.saleAt ?? `${a.key}-99`));
  const sum = (ls: AgencyLedgerLine[], confirmed: boolean) => r0(ls.filter((l) => l.confirmed === confirmed).reduce((acc, l) => acc + (confirmed ? l.amount : Math.max(0, l.amount)), 0));
  const groups: AgencyLedgerGroup[] = [];
  if (izLines.length || !mids.length) groups.push({ key: "IZBEAU", source: "IZBEAU", label: "독립 활동 (본사 에이전시 수수료)", rate: null, status: null, scheduled: sum(izLines, false), confirmed: sum(izLines, true), count: izLines.length });
  for (const mid of mids) {
    const ls = partnerLines.filter((l) => l.partnerId === mid);
    const link = allLinks.find((l) => l.middleAdminId === mid);
    groups.push({ key: mid, source: "PARTNER", label: `${pn.get(mid) ?? "파트너"} 소속 (파트너 몫에서)`, rate: link ? link.rate : null, status: link ? link.status : "ENDED", scheduled: sum(ls, false), confirmed: sum(ls, true), count: ls.length });
  }
  if (channelLines.length) groups.push({ key: "CHANNEL", source: "CHANNEL", label: "에이전시 채널 방송", rate: null, status: null, scheduled: sum(channelLines, false), confirmed: sum(channelLines, true), count: channelLines.length });
  const confirmed = lines.filter((l) => l.confirmed).reduce((acc, l) => acc + l.amount, 0);
  const scheduled = lines.filter((l) => !l.confirmed).reduce((acc, l) => acc + Math.max(0, l.amount), 0);
  const balance = confirmed - paidLegacy - paid - requested;
  const firstLink = allLinks[0] ?? null;
  const hasPartner = mids.length > 0;
  return {
    kind: hasPartner ? (izLines.length || channelLines.length ? "MIXED" : "PARTNER") : "IZBEAU",
    groups,
    partnerName: hasPartner ? mids.map((m) => pn.get(m) ?? "파트너").join(", ") : null,
    partnerRate: allLinks.length === 1 && firstLink ? firstLink.rate : null,
    ruleText: ruleLabel(rule),
    ruleOwn: own,
    scheduled: r0(scheduled),
    confirmed: r0(confirmed),
    paidLegacy: r0(paidLegacy),
    paid: r0(paid),
    requested: r0(requested),
    withdrawable: ready ? Math.max(0, r0(balance)) : 0,
    deficit: Math.max(0, r0(-balance)),
    lines: lines.slice(0, 300),
    payouts,
    ready,
  };
}

/** 에이전시 출금 신청 — 출금 가능 금액 안에서, 신청 중인 건이 없을 때 1건 */
export async function requestAgencyPayout(agencyId: string, userId: string, raw: { amount?: unknown }, db: Db = prisma) {
  if (isReadonlyPreview()) throw new AgencyError("지금은 '읽기 전용 미리보기'라 저장되지 않아요.", 409);
  if (!db.sellerdaAgencyPayoutRequest) throw new AgencyError("출금 신청을 준비 중이에요(서버 새 DB 구조 반영 전).", 503);
  const ledger = await agencyLedger(agencyId, db);
  if (!ledger.ready) throw new AgencyError("DB 에 출금 표가 아직 없어요. 배포 안내의 추가 SQL 을 먼저 실행해 주세요.", 503);
  try {
    return await db.$transaction(async (tx: Db) => {
      await tx.$queryRaw`SELECT id FROM mall_agencies WHERE id = ${agencyId} FOR UPDATE`;
      const pending = await tx.sellerdaAgencyPayoutRequest.findFirst({ where: { agencyId, status: "REQUESTED" }, select: { id: true } });
      if (pending) throw new AgencyError("처리 중인 출금 신청이 있어요. 지급된 뒤 다시 신청해 주세요.", 409);
      // 월 입금 처리와 출금 신청은 같은 에이전시 행을 잠근다.
      const [totals, legacy] = await Promise.all([
        payoutTotals(agencyId, tx),
        tx.mallAgencyPayout.aggregate({ where: { agencyId }, _sum: { amount: true } }),
      ]);
      if (n(legacy._sum.amount) !== ledger.paidLegacy)
        throw new AgencyError("월 지급 내역이 변경됐어요. 금액을 다시 확인해 주세요.", 409);
      const withdrawable = Math.max(0, r0(ledger.confirmed - ledger.paidLegacy - totals.paid - totals.requested));
      const ag = await tx.mallAgency.findUnique({ where: { id: agencyId } });
      if (!ag) throw new AgencyError("에이전시를 찾을 수 없어요.", 404);
      if (!ag.bankName || !ag.accountNumber || !ag.accountHolder) throw new AgencyError("설정에서 정산 받을 계좌(은행·계좌번호·예금주)를 먼저 넣어 주세요.");
      const want = raw.amount === undefined || raw.amount === null || raw.amount === "" ? withdrawable : Math.floor(Number(raw.amount));
      if (!Number.isFinite(want) || want <= 0) throw new AgencyError("출금할 금액을 확인해 주세요.");
      if (want < AGENCY_PAYOUT_MIN) throw new AgencyError(`${AGENCY_PAYOUT_MIN.toLocaleString("ko-KR")}원 이상부터 출금할 수 있어요.`);
      if (want > withdrawable) throw new AgencyError(`출금 가능 금액(${withdrawable.toLocaleString("ko-KR")}원)을 넘었어요.`);
      const row = await tx.sellerdaAgencyPayoutRequest.create({
        data: { agencyId, amount: want, status: "REQUESTED", bankName: ag.bankName, accountNumber: ag.accountNumber, accountHolder: ag.accountHolder, requestedBy: userId },
      });
      await writeAdminNotifications(tx, payoutRequestNotice("agency", row.id, ag.name, want));
      return { ok: true, id: row.id, amount: want };
    });
  } catch (e) {
    const c = (e as { code?: string })?.code;
    if (c === "P2021") throw new AgencyError("DB 에 출금 표가 아직 없어요. 배포 안내의 추가 SQL 을 먼저 실행해 주세요.", 503);
    throw e;
  }
}

/** 최고관리자: 에이전시 출금 신청 목록 */
export async function listAgencyPayoutRequests(status: "REQUESTED" | "ALL" = "ALL", db: Db = prisma) {
  if (!db.sellerdaAgencyPayoutRequest) return { ready: false, rows: [] as any[] };
  try {
    const rows = await db.sellerdaAgencyPayoutRequest.findMany({ where: status === "ALL" ? {} : { status }, orderBy: { requestedAt: "desc" }, take: 300 });
    const ags = rows.length ? await db.mallAgency.findMany({ where: { id: { in: [...new Set(rows.map((r: any) => r.agencyId))] } }, select: { id: true, name: true, code: true } }) : [];
    const am = new Map<string, any>(ags.map((a: any) => [a.id, a]));
    // 2026-12-08 여러 파트너 소속이면 이름을 이어서 보여 준다
    const { partnerAgencyNames } = await import("@/lib/agency");
    const pa = await partnerAgencyNames(db, ags.map((a: any) => a.id));
    return {
      ready: true,
      rows: rows.map((r: any) => ({
        id: r.id,
        agencyId: r.agencyId,
        agencyName: am.get(r.agencyId)?.name ?? "(삭제된 에이전시)",
        agencyCode: am.get(r.agencyId)?.code ?? "",
        partnerName: pa.get(r.agencyId) ?? null,
        amount: n(r.amount),
        status: r.status,
        bankName: r.bankName ?? null,
        accountNumber: r.accountNumber ?? null,
        accountHolder: r.accountHolder ?? null,
        requestedAt: new Date(r.requestedAt).toISOString(),
        processedAt: r.processedAt ? new Date(r.processedAt).toISOString() : null,
        rejectReason: r.rejectReason ?? null,
      })),
    };
  } catch (error) {
    if ((error as { code?: string }).code !== "P2021") throw error;
    return { ready: false, rows: [] as any[] };
  }
}

/** 최고관리자: 지급 완료 / 반려 */
export async function decideAgencyPayout(adminId: string, raw: { id?: unknown; action?: unknown; reason?: unknown }, db: Db = prisma) {
  if (isReadonlyPreview()) throw new AgencyError("지금은 '읽기 전용 미리보기'라 저장되지 않아요.", 409);
  const id = typeof raw.id === "string" ? raw.id : "";
  const action = raw.action === "PAID" ? "PAID" : raw.action === "REJECTED" ? "REJECTED" : null;
  if (!id || !action) throw new AgencyError("요청이 올바르지 않아요.");
  const reason = typeof raw.reason === "string" ? raw.reason.trim().slice(0, 500) : "";
  if (action === "REJECTED" && !reason) throw new AgencyError("반려 사유를 입력해 주세요.");
  return db.$transaction(async (tx: Db) => {
    const r = await tx.sellerdaAgencyPayoutRequest.updateMany({
      where: { id, status: "REQUESTED" },
      data: { status: action, processedAt: new Date(), processedBy: adminId, ...(action === "REJECTED" ? { rejectReason: reason } : {}) },
    });
    if (r.count !== 1) throw new AgencyError("이미 처리된 신청이에요.", 409);
    const row = await tx.sellerdaAgencyPayoutRequest.findUnique({ where: { id } });
    const legacyOwner = row && !row.requestedBy
      ? await tx.sellerdaAgencyAccount.findUnique({ where: { agencyId: row.agencyId }, select: { userId: true } })
      : null;
    const userId = row?.requestedBy ?? legacyOwner?.userId;
    if (userId && await tx.user.findUnique({ where: { id: userId }, select: { id: true } })) {
      await writeNotifications(tx, [payoutResultNotice("agency", row, userId, action, { reason })]);
    }
    return { ok: true };
  });
}
