// 소속 구조·가입 승인·수수료 API (2026-11-23)
//  - 최고관리자: 전체 구조·승인·소속 변경·수수료·바이어 정산 기준·총판/파트너 만들기·테스트 계정
//  - 총판(NODE)·파트너(MIDDLE_ADMIN): 자기 아래만 보고, 하위 승인(권한 있을 때)·바로 아래 수수료 배정
// GET  ?from=YYYY-MM-DD&to=YYYY-MM-DD
// POST { action, ... }
import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApplyError, approveApplication, canReview, parentByCode, rejectApplication, reviewSellerRequest } from "@/lib/accountApply";
import { accountTablesReady, isUplineType, TYPE_ROLE } from "@/lib/mall/accounts";
import { loadMallRates } from "@/lib/mall/core";
import { DISTRIBUTOR_MAX_RATE, descendants, ensureProfile, isAncestor, loadNetwork, payoutMap, setBrandBasis, setParent, setPayout, setRate } from "@/lib/mall/network";
import { TEST_LOGIN_SETTING, testLoginAllowed, testLoginSettingOn } from "@/lib/testLogin";
import { AGENCY_MODE, HIDE_MAIN_DISTRIBUTOR, PARTNER_ENABLED, SELLER_NO_APPROVAL } from "@/lib/accountLabels";
import { markKliveboxEnabled } from "@/lib/sellerApproval";
import { AgencyError, agencyTablesReady, isOccupation, listAgencies, normalizeAgencyCode, sellerTagMap, setSellerTag } from "@/lib/agency";

export const dynamic = "force-dynamic";
const db = prisma as any;

type Viewer = { id: string; role: string };

async function viewer(): Promise<Viewer> {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user?.id || !role || !["SUPER_ADMIN", "NODE", "MIDDLE_ADMIN"].includes(role)) throw new ApplyError("권한이 없습니다.", 403);
  return { id: session.user.id, role };
}
function fail(e: unknown) {
  if (e instanceof ApplyError || e instanceof AgencyError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error("[network]", e);
  return NextResponse.json({ error: "처리 중 오류가 발생했습니다." }, { status: 500 });
}
const NOT_READY = () =>
  NextResponse.json({ error: "가입 승인·소속 구조 표가 아직 DB 에 없습니다. 배포 안내의 추가 SQL 을 먼저 실행해 주세요.", notReady: true }, { status: 503 });
const adminOnly = (v: Viewer) => {
  if (v.role !== "SUPER_ADMIN") throw new ApplyError("최고관리자만 할 수 있어요.", 403);
};
const parseDay = (s: string | null) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00+09:00`);
  return Number.isNaN(d.getTime()) ? null : d;
};

export async function GET(req: NextRequest) {
  try {
    const v = await viewer();
    if (!(await accountTablesReady())) return NOT_READY();
    const from = parseDay(req.nextUrl.searchParams.get("from"));
    const toDay = parseDay(req.nextUrl.searchParams.get("to"));
    const to = toDay ? new Date(toDay.getTime() + 24 * 60 * 60 * 1000) : null;
    if (v.role !== "SUPER_ADMIN") await ensureProfile(db, v.id);
    const net = await loadNetwork(db, { from, to, withProducts: true });
    const isAdmin = v.role === "SUPER_ADMIN";
    const scope = isAdmin ? new Set(net.nodes.keys()) : new Set([v.id, ...descendants(net.children, v.id)]);
    const nodes = [...net.nodes.values()].filter((x) => scope.has(x.userId));
    const me = net.nodes.get(v.id) ?? null;

    // 승인 대기(가입 신청)
    const apps = await db.accountApplication.findMany({
      where: isAdmin ? { status: { in: ["PENDING", "REJECTED"] } } : { status: "PENDING" },
      orderBy: [{ status: "asc" }, { submittedAt: "asc" }],
      take: 300,
    });
    const pending = [];
    for (const a of apps) {
      const parentId = await parentByCode(db, a.partnerCode);
      if (!isAdmin && !(parentId && scope.has(parentId))) continue;
      let data: Record<string, string> = {};
      try {
        data = JSON.parse(a.data || "{}");
      } catch {
        /* ignore */
      }
      pending.push({
        userId: a.userId,
        type: a.type,
        status: a.status,
        name: a.name,
        phone: a.phone,
        email: a.email,
        partnerCode: a.partnerCode,
        parentUserId: parentId,
        parentName: parentId ? net.nodes.get(parentId)?.name ?? "" : null,
        rejectReason: a.rejectReason,
        submittedAt: a.submittedAt,
        data,
        canReview: a.status === "PENDING" && (await canReview(db, v, a)),
      });
    }
    // 셀러 신청(인플루언서)
    // 2026-11-24 셀러 통합: 인플루언서도 셀러라 '셀러 신청' 단계가 없다
    const sellerRequests = nodes
      .filter((x) => !SELLER_NO_APPROVAL && x.type === "INFLUENCER" && x.sellerRequested && !x.kliveboxEnabled)
      .map((x) => ({
        userId: x.userId,
        name: x.name,
        parentName: x.parentUserId ? net.nodes.get(x.parentUserId)?.name ?? "" : null,
        canReview: isAdmin || (Boolean(me?.canApprove) && isAncestor(net.nodes, v.id, x.userId)),
      }));

    const rates = await loadMallRates(db);
    const body: any = {
      viewer: { id: v.id, role: v.role, node: me },
      defaults: { influencer: rates.influencerCommissionRate, seller: rates.captainCommissionRate, distributorMax: DISTRIBUTOR_MAX_RATE },
      nodes,
      pending,
      sellerRequests,
      period: { from: req.nextUrl.searchParams.get("from") ?? "", to: req.nextUrl.searchParams.get("to") ?? "" },
    };
    if (isAdmin) {
      // 정산 정보(계좌 일부만) — 최고관리자 화면에만
      const pays = await payoutMap(db, nodes.map((x) => x.userId));
      // 셀러 직업군·에이전시(2026-11-24, 관리자만 봄)
      const tags = AGENCY_MODE ? await sellerTagMap(db, nodes.filter((x) => x.type === "SELLER" || x.type === "INFLUENCER").map((x) => x.userId)) : new Map();
      body.nodes = nodes.map((x) => ({ ...x, payout: pays.get(x.userId) ?? null, occupation: tags.get(x.userId)?.occupation ?? null, agencyId: tags.get(x.userId)?.agencyId ?? null }));
      if (AGENCY_MODE) {
        const ags = (await agencyTablesReady()) ? await listAgencies(db) : [];
        body.agencies = ags.map((a) => ({ id: a.id, name: a.name, code: a.code, isActive: a.isActive }));
        body.agencyReady = await agencyTablesReady();
        const byCode = new Map(ags.map((a) => [a.code, a]));
        body.pending = pending.map((p) => {
          const code = normalizeAgencyCode(p.data?.agencyCode);
          const ag = code ? byCode.get(code) : null;
          return { ...p, agencyCode: code || null, agencyName: ag ? ag.name : null };
        });
      }
      const rows = await db.testAccount.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
      const users = await prisma.user.findMany({ where: { id: { in: rows.map((r: any) => r.userId) } }, select: { id: true, name: true, email: true, role: true, isActive: true } });
      const um = new Map(users.map((u) => [u.id, u]));
      body.test = {
        enabled: await testLoginSettingOn(),
        allowed: testLoginAllowed(),
        rows: rows.map((r: any) => ({ userId: r.userId, label: r.label, sortOrder: r.sortOrder, name: um.get(r.userId)?.name ?? "", email: um.get(r.userId)?.email ?? "", role: um.get(r.userId)?.role ?? "", isActive: um.get(r.userId)?.isActive ?? false })),
      };
    }
    return NextResponse.json(body);
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const v = await viewer();
    if (!(await accountTablesReady())) return NOT_READY();
    const b = await req.json().catch(() => ({}));
    const action = String(b.action ?? "");
    const userId = String(b.userId ?? "");

    if (action === "approve" || action === "reject") {
      const app = await db.accountApplication.findUnique({ where: { userId } });
      if (!app) throw new ApplyError("신청을 찾을 수 없어요.", 404);
      if (!(await canReview(db, v, app))) throw new ApplyError("이 신청을 승인·반려할 권한이 없어요.", 403);
      if (action === "reject") return NextResponse.json(await rejectApplication(v.id, userId, String(b.reason ?? "")));
      const opts = v.role === "SUPER_ADMIN" && b.parentUserId !== undefined ? { parentUserId: b.parentUserId ? String(b.parentUserId) : null } : {};
      return NextResponse.json(await approveApplication(v.id, userId, opts));
    }
    if (action === "sellerReview") {
      if (v.role !== "SUPER_ADMIN") {
        const net = await loadNetwork(db, { skipStats: true });
        if (!net.nodes.get(v.id)?.canApprove || !isAncestor(net.nodes, v.id, userId)) throw new ApplyError("이 셀러 신청을 처리할 권한이 없어요.", 403);
      }
      return NextResponse.json(await reviewSellerRequest(userId, Boolean(b.approve)));
    }
    if (action === "setRate") return NextResponse.json(await setRate(db, v, userId, b.rate));

    // ── 여기부터 최고관리자 ──
    adminOnly(v);
    if (action === "setParent") return NextResponse.json(await setParent(db, userId, b.parentUserId ? String(b.parentUserId) : null));
    if (action === "setBrandBasis") return NextResponse.json(await setBrandBasis(db, userId, b.basis, b.rate));
    if (action === "setPayout") return NextResponse.json(await setPayout(db, userId, b));
    // 2026-11-24 셀러 직업군·에이전시(최고관리자)
    if (action === "setOccupation" || action === "setAgency") {
      const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
      if (u?.role !== "SELLER") throw new ApplyError("셀러 계정만 바꿀 수 있어요.");
      if (!(await agencyTablesReady())) throw new ApplyError("에이전시 표가 아직 DB 에 없어요. 배포 안내의 추가 SQL 을 먼저 실행해 주세요.", 503);
      if (action === "setOccupation") {
        const occ = b.occupation ? String(b.occupation) : null;
        if (occ && !isOccupation(occ)) throw new ApplyError("직업군을 목록에서 골라 주세요.");
        return NextResponse.json({ ok: true, tag: await setSellerTag(db, userId, { occupation: occ }) });
      }
      return NextResponse.json({ ok: true, tag: await setSellerTag(db, userId, { agencyId: b.agencyId ? String(b.agencyId) : null }) });
    }
    if (action === "setCanApprove") {
      const p = await ensureProfile(db, userId);
      if (!isUplineType(p.type)) throw new ApplyError("총판·파트너만 승인 권한을 가질 수 있어요.");
      await db.mallAccountProfile.update({ where: { userId }, data: { canApprove: Boolean(b.enabled) } });
      return NextResponse.json({ ok: true });
    }
    if (action === "klivebox") {
      const p = await db.mallAccountProfile.findUnique({ where: { userId } });
      if (p?.type !== "INFLUENCER") throw new ApplyError("인플루언서만 셀러 승인을 바꿀 수 있어요.");
      await db.mallAccountProfile.update({ where: { userId }, data: { kliveboxEnabled: Boolean(b.enabled), sellerRequestedAt: null } });
      // 2026-12-06 셀러 기능을 연 시각 = K 라이브 박스 셀러 승인 시각(핵심 지표 — 신규 셀러 유입). 실패해도 승인은 그대로
      if (b.enabled && !p.kliveboxEnabled) await markKliveboxEnabled(userId);
      return NextResponse.json({ ok: true });
    }
    if (action === "newCode") {
      const p = await ensureProfile(db, userId);
      if (!isUplineType(p.type)) throw new ApplyError("총판·파트너만 소속 코드가 있어요.");
      const { newPartnerCode } = await import("@/lib/mall/accounts");
      let code = "";
      for (let i = 0; i < 30 && !code; i++) {
        const c = newPartnerCode();
        if (!(await db.mallAccountProfile.findUnique({ where: { partnerCode: c }, select: { userId: true } }))) code = c;
      }
      await db.mallAccountProfile.update({ where: { userId }, data: { partnerCode: code } });
      return NextResponse.json({ ok: true, code });
    }
    if (action === "createAccount") {
      if (HIDE_MAIN_DISTRIBUTOR && (b.type !== "PARTNER" || !PARTNER_ENABLED)) throw new ApplyError(PARTNER_ENABLED ? "이 서비스는 총판 계정을 쓰지 않아요. 파트너 계정만 만들 수 있어요." : "이 서비스는 총판·파트너 계정을 쓰지 않아요. 셀러는 에이전시로 관리해요.");
      const type = b.type === "DISTRIBUTOR" ? "DISTRIBUTOR" : b.type === "PARTNER" ? "PARTNER" : null;
      if (!type) throw new ApplyError("만들 계정 유형을 골라 주세요.");
      const name = String(b.name ?? "").trim().slice(0, 40);
      const email = String(b.email ?? "").trim().toLowerCase().slice(0, 120);
      const password = String(b.password ?? "");
      const phone = String(b.phone ?? "").replace(/[^0-9]/g, "");
      if (!name) throw new ApplyError("이름(상호)을 입력해 주세요.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApplyError("이메일 형식을 확인해 주세요.");
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) throw new ApplyError("비밀번호는 영문과 숫자를 섞어 8자 이상으로 정해 주세요.");
      if (phone && !/^01[016789][0-9]{7,8}$/.test(phone)) throw new ApplyError("휴대폰 번호를 확인해 주세요.");
      if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) throw new ApplyError("이미 가입된 이메일이에요.", 409);
      const rate = b.rate === "" || b.rate == null ? 0 : Number(b.rate);
      if (!Number.isFinite(rate) || rate < 0 || rate > DISTRIBUTOR_MAX_RATE) throw new ApplyError(`수수료는 0~${DISTRIBUTOR_MAX_RATE}% 사이로 입력해 주세요.`);
      let parentUserId: string | null = null;
      if (type === "PARTNER" && b.parentUserId) {
        const par = await db.mallAccountProfile.findUnique({ where: { userId: String(b.parentUserId) } });
        if (par?.type !== "DISTRIBUTOR" && par?.type !== "PARTNER") throw new ApplyError("파트너는 총판·파트너 아래에만 붙일 수 있어요.");
        if (rate > Number(par.commissionRate ?? 0)) throw new ApplyError(`위 계정 수수료(${Number(par.commissionRate ?? 0)}%)보다 높게 줄 수 없어요.`);
        parentUserId = par.userId;
      }
      const hash = await bcrypt.hash(password, 12);
      const created = await prisma.$transaction(async (tx: any) => {
        const u = await tx.user.create({ data: { email, name, password: hash, role: TYPE_ROLE[type], phone: phone || null, isActive: true }, select: { id: true } });
        if (type === "PARTNER") await tx.middleAdminProfile.create({ data: { userId: u.id, name, contactPhone: phone || null, isApproved: true } });
        await tx.mallAccountProfile.create({ data: { userId: u.id, type, parentUserId, commissionRate: rate, canApprove: type === "DISTRIBUTOR" } });
        return u;
      });
      await ensureProfile(db, created.id); // 소속 코드
      return NextResponse.json({ ok: true, userId: created.id });
    }
    if (action === "testToggle") {
      await prisma.setting.upsert({ where: { key: TEST_LOGIN_SETTING }, create: { key: TEST_LOGIN_SETTING, value: b.enabled ? "1" : "0" }, update: { value: b.enabled ? "1" : "0" } });
      return NextResponse.json({ ok: true, enabled: Boolean(b.enabled) });
    }
    if (action === "testAdd") {
      const key = String(b.userIdOrEmail ?? "").trim();
      if (!key) throw new ApplyError("회원 이메일(또는 ID)을 입력해 주세요.");
      const u = await prisma.user.findFirst({ where: { OR: [{ id: key }, { email: key }] }, select: { id: true, role: true, name: true } });
      if (!u) throw new ApplyError("회원을 찾을 수 없어요.", 404);
      if (u.role === "SUPER_ADMIN") throw new ApplyError("최고관리자 계정은 테스트 계정으로 등록할 수 없어요.");
      const label = String(b.label ?? "").trim().slice(0, 40) || u.name || "테스트";
      await db.testAccount.upsert({ where: { userId: u.id }, create: { userId: u.id, label, sortOrder: Number(b.sortOrder) || 0 }, update: { label } });
      await db.mallAccountProfile.updateMany({ where: { userId: u.id }, data: { isTest: true } });
      return NextResponse.json({ ok: true });
    }
    if (action === "testRemove") {
      await db.testAccount.deleteMany({ where: { userId } });
      await db.mallAccountProfile.updateMany({ where: { userId }, data: { isTest: false } });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "알 수 없는 요청입니다." }, { status: 400 });
  } catch (e) {
    return fail(e);
  }
}
