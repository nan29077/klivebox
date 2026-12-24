import { channelSlotMap, ensureSlots, HOST_LABEL } from "@/lib/liveChannel";
import { withdrawnSellerApplication } from "@/lib/buyerWithdrawal";
import { listDebts, remindDebt } from "@/lib/live/pointDebt";
import { cancelChargeRequest, listCharges } from "@/lib/live/pointCharge";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { setSettings } from "@/lib/settings";
import { isIvsConfigured } from "@/lib/ivs";
import { collectLiveUsage, getIvsRates, recollectRecentIvsUsages, syncSellerAwsCosts } from "@/lib/ivsUsage";
import { adjustLivePoints, meterAllLivePoints } from "@/lib/livePoints";
import { checkLivePointsHealth } from "@/lib/livePointsWatchdog";
import { IVS_PLATFORM, IVS_RATE_KEYS, IVS_RATE_RANGE, LIVE_POINT_TYPES, effectiveMarginPct, type IvsRateKey } from "@/lib/ivsRatesShared";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

async function requireSuperAdmin() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") return { denied: NextResponse.json({ error: "권한이 없습니다" }, { status: 403 }), adminId: null };
  return { denied: null, adminId: session.user!.id as string };
}

// 월 범위(KST 기준 1일 00:00 ~ 다음달 1일 00:00)
function monthRange(month: string): { start: Date; end: Date; label: string } {
  const m = /^(20\d{2})-(0[1-9]|1[0-2])$/.exec(month);
  const now = new Date(Date.now() + 9 * 3600 * 1000);
  const y = m ? parseInt(m[1], 10) : now.getUTCFullYear();
  const mo = m ? parseInt(m[2], 10) : now.getUTCMonth() + 1;
  const start = new Date(`${y}-${String(mo).padStart(2, "0")}-01T00:00:00+09:00`);
  const ny = mo === 12 ? y + 1 : y;
  const nm = mo === 12 ? 1 : mo + 1;
  const end = new Date(`${ny}-${String(nm).padStart(2, "0")}-01T00:00:00+09:00`);
  return { start, end, label: `${y}-${String(mo).padStart(2, "0")}` };
}

const num = (d: unknown) => (d == null ? 0 : Number(d));

// 월 원장 범위: 사용 차감은 계량 구간 시작 시각, 지급·조정은 기록 시각 기준 (차감 기록은 구간보다 10~15분 늦게 쓰이므로)
function monthLedgerWhere(start: Date, end: Date) {
  return {
    OR: [
      { type: LIVE_POINT_TYPES.USAGE, periodStart: { gte: start, lt: end } },
      { type: { not: LIVE_POINT_TYPES.USAGE }, createdAt: { gte: start, lt: end } },
    ],
  };
}
const r2 = (n: number) => Math.round(n * 100) / 100;

// GET ?month=YYYY-MM : 셀러별 잔액·마진·월 차감 포인트/원가·AWS 실제 비용 + 단가
// GET ?ledger=<sellerId>&month=YYYY-MM : 그 셀러의 월 포인트 원장

async function availableHosts() {
  const [partners, accounts] = await Promise.all([
    prisma.middleAdminProfile.findMany({where:{isActive:true,isApproved:true,user:{isActive:true}},select:{id:true, name:true,companyName:true}}),
    prisma.kliveboxAgencyAccount.findMany({where:{status:"APPROVED"},select:{agencyId:true,userId:true}})
  ]);
  const active = await prisma.user.findMany({where:{id:{in:accounts.map(a=>a.userId)},isActive:true},select:{id:true}});
  const users = new Set(active.map(u=>u.id));
  const agencies = await prisma.mallAgency.findMany({where:{isActive:true,id:{in:accounts.filter(a=>users.has(a.userId)).map(a=>a.agencyId)}},select:{id:true,name:true}});
  return [
    ...partners.map(p=>({hostType:"PARTNER" as const,hostId:p.id,name:p.companyName || p.name})),
    ...agencies.map(a=>({hostType:"AGENCY" as const,hostId:a.id,name:a.name}))
  ];
}

export async function GET(req: NextRequest) {
  const { denied } = await requireSuperAdmin();
  if (denied) return denied;
  const sp = new URL(req.url).searchParams;
  const { start, end, label } = monthRange(sp.get("month") || "");

  // 2026-12-20 충전 요청·카드 결제·본사 지급 — 모든 셀러를 한 목록으로
  if (sp.get("charges")) {
    return NextResponse.json({ month: label, ...(await listCharges(start, end)) });
  }

  const ledgerSellerId = sp.get("ledger");
  if (ledgerSellerId) {
    const rows = await prisma.livePointLedger.findMany({
      where: { sellerId: ledgerSellerId, ...monthLedgerWhere(start, end) },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    const liveIds = Array.from(new Set(rows.map((r) => r.liveStreamId).filter(Boolean))) as string[];
    const lives = liveIds.length ? await prisma.liveStream.findMany({ where: { id: { in: liveIds } }, select: { id: true, title: true } }) : [];
    const titleOf = new Map(lives.map((l) => [l.id, l.title]));
    return NextResponse.json({
      rows: rows.map((r) => ({
        id: r.id, type: r.type, amount: num(r.amount), balanceAfter: num(r.balanceAfter),
        periodStart: r.periodStart, periodEnd: r.periodEnd, liveStreamId: r.liveStreamId, liveTitle: r.liveStreamId ? titleOf.get(r.liveStreamId) ?? null : null,
        inputSeconds: r.inputSeconds, deliveredSeconds: r.deliveredSeconds, costUsd: num(r.costUsd),
        marginPct: r.marginPct == null ? null : num(r.marginPct), usdKrw: r.usdKrw == null ? null : num(r.usdKrw),
        memo: r.memo, createdAt: r.createdAt,
      })),
    });
  }

  const [slotMap,hosts] = await Promise.all([channelSlotMap(), availableHosts()]);
  const roots = [...slotMap.values()].filter(slot => slot.slotNo === 1);
  const unprepared = hosts.filter(h=>!roots.some(r=>r.hostType===h.hostType && r.hostId===h.hostId));
  const slotIds = [...slotMap.keys()];
  const [sellers, rates] = await Promise.all([
    prisma.sellerProfile.findMany({
      // 2026-12-15 본사 스위치를 없애 모든 라이브 셀러가 대상이다(포인트를 지급해야 방송 가능).
      // 대표 방송실은 첫 충전 전에도 표시한다. 나머지 채널 방송실은 송출 채널을 만든 적이 있을 때만 보인다.
      where: { OR: [
        { ivsChannelArn: { not: null } },
        { id: { in: roots.map(r=>r.sellerId) } },
        { groupStore: { is: null }, NOT: withdrawnSellerApplication, ...(slotIds.length ? { id: { notIn: slotIds } } : {}) },
      ] },
      select: {
        id: true, shopName: true, shopLogo: true, selfStreamEnabled: true, selfStreamEnabledAt: true, ivsChannelArn: true, ivsStreamKey: true,
        livePointBalance: true, livePointMarginPct: true, ivsMeteredUntil: true,
        user: { select: { name: true, email: true } },
        liveStreams: {
          where: { platform: IVS_PLATFORM, OR: [{ startedAt: { gte: start, lt: end } }, { startedAt: null, createdAt: { gte: start, lt: end } }] },
          orderBy: { createdAt: "desc" },
          select: {
            id: true, title: true, status: true, startedAt: true, endedAt: true, vodUrl: true, ivsStreamId: true, ivsSignalAt: true, peakViewerCount: true,
            usage: true,
          },
        },
        awsCostDailies: {
          where: { date: { gte: new Date(start.getTime() - 24 * 3600 * 1000), lt: end } },
          select: { date: true, service: true, costUsd: true, syncedAt: true },
        },
        livePointLedgers: {
          where: monthLedgerWhere(start, end),
          select: { type: true, amount: true, costUsd: true, usdKrw: true, inputSeconds: true, deliveredSeconds: true, liveStreamId: true, periodStart: true },
        },
      },
      orderBy: { shopName: "asc" },
    }),
    getIvsRates(),
  ]);

  let lastSyncedAt: Date | null = null;
  // 2026-12-08 K 라이브 박스: 파트너·에이전시 채널 방송실 — 포인트는 방송실 1(채널 지갑)에 지급하고 함께 쓴다.
  //   채널이 아직 없는 방송실 2~ 는 목록에서 빼고, 이름 뒤에 방송실 번호를 붙인다.

  const rows = sellers.filter((s) => {
    const sl = slotMap.get(s.id);
    return !sl || sl.slotNo === 1 || Boolean(s.ivsChannelArn);
  }).map((s) => {
    const sl = slotMap.get(s.id);
    if (sl) s.shopName = `[${HOST_LABEL[sl.hostType]}] ${s.shopName} · 방송실 ${sl.slotNo}${sl.slotNo === 1 ? " (채널 포인트 지갑)" : " (포인트는 방송실 1 지갑에서 차감)"}`;
    // 포인트 원장 집계
    const usage = { points: 0, costUsd: 0, costKrw: 0, inputSeconds: 0, deliveredSeconds: 0, outsideLivePoints: 0 };
    let granted = 0;
    let adjusted = 0;
    const pointsByLive = new Map<string, { points: number; costUsd: number; inputSeconds: number; deliveredSeconds: number }>();
    for (const l of s.livePointLedgers) {
      const amt = num(l.amount);
      if (l.type === LIVE_POINT_TYPES.USAGE) {
        const pts = -amt;
        usage.points += pts;
        usage.costUsd += num(l.costUsd);
        usage.costKrw += num(l.costUsd) * num(l.usdKrw ?? rates.usdKrw);
        usage.inputSeconds += l.inputSeconds;
        usage.deliveredSeconds += l.deliveredSeconds;
        if (l.liveStreamId) {
          const cur = pointsByLive.get(l.liveStreamId) ?? { points: 0, costUsd: 0, inputSeconds: 0, deliveredSeconds: 0 };
          cur.points += pts; cur.costUsd += num(l.costUsd); cur.inputSeconds += l.inputSeconds; cur.deliveredSeconds += l.deliveredSeconds;
          pointsByLive.set(l.liveStreamId, cur);
        } else usage.outsideLivePoints += pts;
      } else if (l.type === LIVE_POINT_TYPES.GRANT) granted += amt;
      else adjusted += amt;
    }

    const lives = s.liveStreams.map((l) => {
      const p = pointsByLive.get(l.id);
      return {
        id: l.id, title: l.title, status: l.status, startedAt: l.startedAt, endedAt: l.endedAt, vodUrl: l.vodUrl,
        ivsStreamId: l.ivsStreamId, ivsSignalAt: l.ivsSignalAt, peakViewerCount: l.peakViewerCount,
        points: p ? { points: r2(p.points), costUsd: p.costUsd, inputSeconds: p.inputSeconds, deliveredSeconds: p.deliveredSeconds } : null,
        usage: l.usage ? {
          inputSeconds: l.usage.inputSeconds, deliveredSeconds: l.usage.deliveredSeconds, recordedSeconds: l.usage.recordedSeconds,
          peakConcurrent: l.usage.peakConcurrent, storageMb: num(l.usage.storageMb), totalCostUsd: num(l.usage.totalCostUsd), collectedAt: l.usage.collectedAt,
        } : null,
      };
    });

    // 실제 비용: Cost Explorer 일자(UTC)가 이번 달에 속하는 것만
    const actualByService: Record<string, number> = {};
    let actualTotalUsd = 0;
    for (const c of s.awsCostDailies) {
      if (c.date.toISOString().slice(0, 7) !== label) continue;
      actualByService[c.service] = (actualByService[c.service] || 0) + num(c.costUsd);
      actualTotalUsd += num(c.costUsd);
      if (!lastSyncedAt || c.syncedAt > lastSyncedAt) lastSyncedAt = c.syncedAt;
    }
    const sellerMargin = s.livePointMarginPct == null ? null : num(s.livePointMarginPct);
    return {
      roomNo: sl?.slotNo ?? 0, sellerId: s.id, shopName: s.shopName, shopLogo: s.shopLogo, userName: s.user.name, userEmail: s.user.email,
      selfStreamEnabled: s.selfStreamEnabled, selfStreamEnabledAt: s.selfStreamEnabledAt, hasChannel: Boolean(s.ivsChannelArn), hasKey: Boolean(s.ivsStreamKey),
      balance: num(s.livePointBalance), sellerMarginPct: sellerMargin, marginPct: effectiveMarginPct(sellerMargin, rates), meteredUntil: s.ivsMeteredUntil,
      month: {
        points: r2(usage.points), costUsd: Math.round(usage.costUsd * 10000) / 10000, costKrw: Math.round(usage.costKrw),
        profitKrw: Math.round(usage.points - usage.costKrw), inputSeconds: usage.inputSeconds, deliveredSeconds: usage.deliveredSeconds,
        outsideLivePoints: r2(usage.outsideLivePoints), granted: r2(granted), adjusted: r2(adjusted),
      },
      liveCount: lives.length, actualTotalUsd: Math.round(actualTotalUsd * 10000) / 10000, actualByService, lives,
    };
  });

  const health = await checkLivePointsHealth().catch(() => null);
  const debts = await listDebts().catch(() => []);
  return NextResponse.json({ month: label, configured: isIvsConfigured(), rates, lastSyncedAt, sellers: rows, health, unprepared, debts });
}

// POST:
//  { action: "rates", rates }                       단가·환율·기본 마진·시작 최소 잔액
//  { action: "grant", sellerId, amount, memo }      포인트 지급(+) / 차감 조정(-)
//  { action: "seller_margin", sellerId, marginPct } 셀러별 마진(%) — null/"" 이면 기본 마진
//  { action: "meter_now" }                          지금 계량(크론과 같은 동작)
//  { action: "sync_aws", days? }                    Cost Explorer 동기화 (기본 이번 달 전체)
//  { action: "recollect", liveId } | { action: "recollect_recent" }  라이브별 참고 사용량 재집계
export async function POST(req: NextRequest) {
  const { denied, adminId } = await requireSuperAdmin();
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const action = body?.action;

  // 2026-12-19 미납 관리 — 독촉 알림 / 수동 차감(입금 확인분만큼 미납 줄이기) / 면제(사유 필수, 회사 손실로 기록)
  if (action === "debt_remind" || action === "debt_settle" || action === "debt_waive") {
    const walletId = String(body?.sellerId || "");
    const row = (await listDebts()).find((d) => d.walletId === walletId);
    if (!row) return NextResponse.json({ error: "미납이 없거나 이미 정리됐어요. 목록을 새로고침해 주세요." }, { status: 409 });
    if (action === "debt_remind") {
      await remindDebt(walletId);
      return NextResponse.json({ ok: true, message: "셀러와 채널 대표에게 결제 안내를 보냈어요." });
    }
    const memoIn = typeof body?.memo === "string" ? body.memo.trim().slice(0, 300) : "";
    if (action === "debt_settle") {
      const amount = parseFloat(String(body?.amount ?? ""));
      if (!Number.isFinite(amount) || amount <= 0 || amount > row.debt) {
        return NextResponse.json({ error: `차감할 금액은 1~${row.debt.toLocaleString()}P 사이로 입력해 주세요.` }, { status: 400 });
      }
      const r = await adjustLivePoints({ sellerId: walletId, amount, memo: `[미납 입금 확인] ${memoIn || "입금 확인"}`, adminId });
      return NextResponse.json({ ok: true, ...r });
    }
    if (!memoIn) return NextResponse.json({ error: "면제 사유를 입력해 주세요." }, { status: 400 });
    const r = await adjustLivePoints({ sellerId: walletId, amount: Math.abs(row.balance), memo: `[미납 면제] ${memoIn}`, adminId, waive: true });
    return NextResponse.json({ ok: true, ...r });
  }
  if (action === "close_request") {
    const id = String(body?.id || "");
    const memoIn = typeof body?.memo === "string" ? body.memo.trim() : "";
    if (!id) return NextResponse.json({ error: "요청을 골라 주세요." }, { status: 400 });
    if (!memoIn) return NextResponse.json({ error: "닫는 이유를 입력해 주세요." }, { status: 400 });
    const ok = await cancelChargeRequest(id, adminId!, memoIn);
    return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "이미 처리된 요청이에요." }, { status: 409 });
  }
  if (action === "prepare_wallet") {
    const host = (await availableHosts()).find(h=>h.hostType===body.hostType && h.hostId===body.hostId);
    if(!host) return NextResponse.json({error:"방송 가능한 채널을 확인해 주세요."},{status:400});
    const rooms = await ensureSlots(host.hostType,host.hostId);
    return NextResponse.json({sellerId: rooms.find(r=>r.slotNo===1)?.sellerId});
  }
  if (action === "rates") {
    const entries: Record<string, string> = {};
    for (const k of Object.keys(IVS_RATE_KEYS) as IvsRateKey[]) {
      const raw = body?.rates?.[k];
      if (raw === undefined || raw === null || raw === "") continue;
      const n = parseFloat(String(raw));
      const [min, max] = IVS_RATE_RANGE[k];
      if (!Number.isFinite(n) || n < min || n > max) {
        return NextResponse.json({ error: `${k} 값은 ${min}~${max} 사이로 입력해 주세요` }, { status: 400 });
      }
      entries[IVS_RATE_KEYS[k]] = String(n);
    }
    if (Object.keys(entries).length) await setSettings(entries);
    return NextResponse.json({ ok: true, rates: await getIvsRates() });
  }

  if (action === "grant") {
    const sellerId = String(body?.sellerId || "");
    const amount = parseFloat(String(body?.amount ?? ""));
    if (!sellerId) return NextResponse.json({ error: "sellerId 필요" }, { status: 400 });
    if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 100_000_000) {
      return NextResponse.json({ error: "포인트는 0이 아닌 숫자(±1억 이내)로 입력해 주세요" }, { status: 400 });
    }
    const memo = typeof body?.memo === "string" ? body.memo.trim() : "";
    if (!memo) return NextResponse.json({ error: "지급·조정 사유(메모)를 입력해 주세요" }, { status: 400 });
    try {
      const r = await adjustLivePoints({ sellerId, amount, memo, adminId });
      return NextResponse.json({ ok: true, ...r });
    } catch (e: any) {
      return NextResponse.json({ error: String(e?.message || e) }, { status: 400 });
    }
  }

  if (action === "seller_margin") {
    const sellerId = String(body?.sellerId || "");
    if (!sellerId) return NextResponse.json({ error: "sellerId 필요" }, { status: 400 });
    const raw = body?.marginPct;
    let marginPct: number | null = null;
    if (raw !== null && raw !== undefined && raw !== "") {
      marginPct = parseFloat(String(raw));
      const [min, max] = IVS_RATE_RANGE.marginPct;
      if (!Number.isFinite(marginPct) || marginPct < min || marginPct > max) {
        return NextResponse.json({ error: `마진은 ${min}~${max}% 사이로 입력해 주세요` }, { status: 400 });
      }
    }
    await prisma.sellerProfile.update({ where: { id: sellerId }, data: { livePointMarginPct: marginPct } });
    return NextResponse.json({ ok: true, marginPct });
  }

  if (!isIvsConfigured()) return NextResponse.json({ error: "서버에 AWS 자격증명이 없습니다." }, { status: 503 });

  try {
    if (action === "meter_now") {
      return NextResponse.json({ ok: true, ...(await meterAllLivePoints()) });
    }
    if (action === "sync_aws") {
      const d = parseInt(String(body?.days ?? ""), 10);
      const r = await syncSellerAwsCosts(Number.isFinite(d) && d > 0 ? Math.min(62, d) : undefined);
      return NextResponse.json({ ok: true, ...r });
    }
    if (action === "recollect") {
      if (!body?.liveId) return NextResponse.json({ error: "liveId 필요" }, { status: 400 });
      const r = await collectLiveUsage(String(body.liveId));
      return r.ok ? NextResponse.json({ ok: true, usage: r.usage }) : NextResponse.json({ error: r.reason || "집계 실패" }, { status: 400 });
    }
    if (action === "recollect_recent") {
      const r = await recollectRecentIvsUsages(parseInt(String(body?.hours ?? 48), 10) || 48);
      return NextResponse.json({ ok: true, ...r });
    }
  } catch (e: any) {
    return NextResponse.json({ error: String(e?.message || e) }, { status: 500 });
  }
  return NextResponse.json({ error: "알 수 없는 action" }, { status: 400 });
}
