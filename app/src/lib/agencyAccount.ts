import { writeAdminNotifications, writeNotifications } from "@/lib/notifications";
import { withSellerSlug } from "@/lib/sellerSlug";
// 에이전시 로그인 계정 · 직접 가입 · 승인 · 에이전시가 등록한 셀러 (2026-11-28, K 라이브 박스)
//  - 에이전시는 K 라이브 박스 회원가입에서 직접 가입 신청 → 최고관리자 승인 후 활동한다(코드는 신청 때 미리 만들어 두고, 승인 전에는 '쉬는 중'이라 쓸 수 없음).
//  - 최고관리자가 대리 등록한 에이전시(기존 방식)는 로그인 없이 그대로 쓰고, 필요하면 '로그인 계정 연결'로 로그인을 켠다.
//  - 로그인 계정의 역할(role)은 바꾸지 않는다(BUYER). 운영 DB 를 K 라이브 박스와 같이 쓰는 동안 역할 값을 늘리면
//    K 라이브 박스 코드가 모르는 값을 만나 깨질 수 있어서, 연결 표(klivebox_agency_accounts)로 에이전시 계정을 구분한다.
// 직접 등록한 셀러도 승인 대기 상태에서 시작한다.
//  - 새 표가 없으면(SQL 실행 전) 화면이 깨지지 않도록 '준비 중'으로 동작한다.
// 서버 전용.
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { isReadonlyPreview } from "@/lib/hq/readonly";
import { normalizeOrgOccupation } from "@/lib/orgOccupation";
import { checkBizNumber } from "@/lib/bizNumber";
import { AgencyError, agencyReport, agencyTablesReady, kstMonth, newAgencyCode, normalizeAgencyCode, setSellerTag, toAgency, isOccupation, type Agency } from "@/lib/agency";
import { randomAvatar, randomSellerAvatar } from "@/lib/defaults";
import { agencyLinks, createSignupPartnerLink, resolveAgencyJoinCode } from "@/lib/partnerAgency";

type Db = any;
const s = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^01[016789][0-9]{7,8}$/;

export type AgencyAccountStatus = "PENDING" | "APPROVED" | "REJECTED";

/**
 * DB·미리보기 때문에 저장이 안 될 때 사람이 알아볼 수 있는 이유로 바꾼다(그 밖의 오류는 null).
 * - 개발 미리보기(운영 DB 읽기 전용): 저장·원시 SQL 이 막혀 있음
 * - P2021/P2022: 표·칸이 DB 에 없음(추가 SQL 미실행)
 * - PrismaClientValidationError: prisma generate 전 옛 클라이언트(개발 서버 재시작 필요)
 */
export function explainDbError(e: unknown): { message: string; status: number } | null {
  const err = e as { code?: string; name?: string; message?: string } | null;
  const msg = String(err?.message ?? "");
  if (msg.includes("개발 미리보기에서는 운영 DB 변경")) {
    return { message: "지금은 '읽기 전용 미리보기'(운영 DB 보호 모드)라 저장되지 않아요. 저장은 실서버 또는 개발 DB 에 연결된 서버에서 해 주세요.", status: 409 };
  }
  if (err?.code === "P2021" || err?.code === "P2022") {
    return { message: "DB 에 필요한 표가 아직 없어요. 배포 안내의 추가 SQL 을 먼저 실행해 주세요.", status: 503 };
  }
  if (err?.name === "PrismaClientValidationError") {
    return { message: "서버가 새 DB 구조를 아직 모르고 있어요. 'npx prisma generate' 후 서버를 다시 켜 주세요.", status: 503 };
  }
  return null;
}

/** 에이전시 로그인 표(klivebox_agency_accounts·klivebox_agency_seller_regs)가 있는지 — 1분 캐시 */
let readyCache: { at: number; ok: boolean } | null = null;
export async function agencyLoginReady(): Promise<boolean> {
  const now = Date.now();
  if (readyCache && now - readyCache.at < 60_000) return readyCache.ok;
  let ok = false;
  const db = prisma as Db;
  if (db.kliveboxAgencyAccount && db.kliveboxAgencySellerReg && (await agencyTablesReady())) {
    try {
      await Promise.all([db.kliveboxAgencyAccount.findFirst({ select: { agencyId: true } }), db.kliveboxAgencySellerReg.findFirst({ select: { userId: true } })]);
      ok = true;
    } catch {
      ok = false;
    }
  }
  readyCache = { at: now, ok };
  return ok;
}
export function resetAgencyLoginReadyCache() {
  readyCache = null;
}

export type AgencyLink = {
  agencyId: string;
  userId: string;
  status: AgencyAccountStatus;
  rejectReason: string | null;
  appliedAt: Date;
  decidedAt: Date | null;
  linkVisits: number;
  /** 2026-11-28 에이전시가 가입할 때 고른 '하는 일'(없으면 null) */
  occupation: string | null;
  /** 2026-11-28 사업자번호(000-00-00000, 없으면 null) */
  bizNumber: string | null;
  agency: Agency;
};
const toStatus = (v: unknown): AgencyAccountStatus => (v === "APPROVED" || v === "REJECTED" ? v : "PENDING");

/** 이 로그인 계정이 연결된 에이전시(없으면 null). 표가 없으면 null */
export async function getAgencyLinkForUser(userId: string, db: Db = prisma): Promise<AgencyLink | null> {
  if (!userId || !(await agencyLoginReady())) return null;
  try {
    const row = await db.kliveboxAgencyAccount.findUnique({ where: { userId } });
    if (!row) return null;
    const ag = await db.mallAgency.findUnique({ where: { id: row.agencyId } });
    if (!ag) return null;
    return { agencyId: row.agencyId, userId: row.userId, status: toStatus(row.status), rejectReason: row.rejectReason ?? null, appliedAt: row.appliedAt, decidedAt: row.decidedAt ?? null, linkVisits: Number(row.linkVisits ?? 0), occupation: row.occupation ?? null, bizNumber: row.bizNumber ?? null, agency: toAgency(ag) };
  } catch {
    return null;
  }
}

/** 이 계정이 에이전시 계정인지(승인 대기·반려 포함) — 구매 회원 전용 기능(셀러 구독 등)에서 뺄 때 쓴다 */
export async function isAgencyAccount(userId: string, db: Db = prisma): Promise<boolean> {
  return !!(await getAgencyLinkForUser(userId, db));
}

// ── 직접 가입 신청 ─────────────────────────────
export type AgencyApplyInput = {
  agencyName?: unknown;
  managerName?: unknown;
  phone?: unknown;
  email?: unknown;
  password?: unknown;
  bizNumber?: unknown;
  settleMethod?: unknown;
  intro?: unknown;
  occupation?: unknown;
  /** 2026-12-08 소속 파트너 코드(선택) — 넣으면 그 파트너가 가입을 승인한다(없으면 최고관리자 승인) */
  partnerCode?: unknown;
};

/** 에이전시 가입 신청 — 로그인 계정 + 에이전시(쉬는 중) + 승인 대기 연결을 한 번에 만든다 */
export async function applyAgency(raw: AgencyApplyInput, db: Db = prisma) {
  if (!(await agencyLoginReady())) throw new AgencyError("에이전시 가입을 준비 중이에요. 잠시 후 다시 시도해 주세요.", 503);
  const agencyName = s(raw.agencyName, 80);
  const managerName = s(raw.managerName, 40);
  const phone = s(raw.phone, 20).replace(/[^0-9]/g, "");
  const email = s(raw.email, 120).toLowerCase();
  const password = typeof raw.password === "string" ? raw.password : "";
  if (!agencyName) throw new AgencyError("에이전시 이름을 입력해 주세요.");
  if (!managerName) throw new AgencyError("담당자 이름을 입력해 주세요.");
  if (!PHONE_RE.test(phone)) throw new AgencyError("휴대폰 번호를 정확히 입력해 주세요. (예: 01012345678)");
  if (!EMAIL_RE.test(email)) throw new AgencyError("이메일 형식을 확인해 주세요.");
  if (password.length < 8) throw new AgencyError("비밀번호는 8자 이상으로 입력해 주세요.");
  // 2026-11-28 '하는 일'은 셀러가 아니라 에이전시가 가입할 때 고른다
  const occupation = normalizeOrgOccupation(raw.occupation);
  if (!occupation) throw new AgencyError(typeof raw.occupation === "string" && raw.occupation.trim().startsWith("기타") ? "기타를 골랐으면 하는 일을 직접 적어 주세요." : "하는 일을 골라 주세요.");
  const exists = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (exists) throw new AgencyError("이미 가입된 이메일이에요. 다른 이메일을 쓰거나, 이미 계정이 있으면 고객센터로 연락해 주세요.");
  const settle = raw.settleMethod === "DONATION" || raw.settleMethod === "OTHER" ? raw.settleMethod : "INVOICE";
  // 사업자번호: 파트너 가입과 같은 규칙(lib/bizNumber) — 따로 저장(메모에 섞지 않음)
  const biz = checkBizNumber(raw.bizNumber);
  if (!biz.ok) throw new AgencyError(biz.error);
  const bizNumber = biz.value;
  const intro = s(raw.intro, 500);
  // 2026-12-08 파트너 코드(선택): 있는 코드인지 먼저 확인(없는 코드면 가입하지 않음)
  let partner: { middleAdminId: string; name: string } | null = null;
  if (typeof raw.partnerCode === "string" && raw.partnerCode.trim()) {
    const { partnerAgencyReady } = await import("@/lib/partnerAgency");
    if (!(await partnerAgencyReady())) throw new AgencyError("파트너 코드 가입을 준비 중이에요. 코드를 비우고 가입하거나 잠시 후 다시 시도해 주세요.", 503);
    const { partnerByCode } = await import("@/lib/partnerLink");
    const pt = await partnerByCode(db, raw.partnerCode);
    if (!pt) throw new AgencyError("파트너 코드를 찾을 수 없어요. 코드를 확인하거나 비워 두세요.");
    partner = { middleAdminId: pt.middleAdminId, name: pt.name };
  }
  const memo = ["직접 가입 신청", partner ? `파트너 코드: ${partner.name}` : "", intro ? `소개: ${intro}` : ""].filter(Boolean).join(" · ");
  const hashed = await bcrypt.hash(password, 12);
  const code = await newAgencyCode(db);
  try {
    return await db.$transaction(async (tx: Db) => {
      const user = await tx.user.create({
        data: { name: managerName, email, password: hashed, phone, role: "BUYER", isActive: true, avatar: randomAvatar(Math.random() < 0.5 ? "male" : "female") },
        select: { id: true },
      });
      const ag = await tx.mallAgency.create({
        data: { name: agencyName, code, managerName, phone, email, settleMethod: settle, isActive: false, memo },
      });
      await tx.kliveboxAgencyAccount.create({ data: { agencyId: ag.id, userId: user.id, status: "PENDING", occupation, bizNumber } });
      if (partner) await createSignupPartnerLink(tx, ag.id, partner.middleAdminId, user.id);
      await writeAdminNotifications(tx, {
        title: "에이전시 가입 신청", message: `${agencyName} 가입 신청이 접수됐어요.`, type: "system", linkUrl: "/admin/accounts?tab=agency",
      });
      return { ok: true, agencyId: ag.id, userId: user.id, partnerName: partner?.name ?? null };
    });
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") throw new AgencyError("이미 가입된 이메일이에요.");
    throw e;
  }
}

/** 반려된 신청을 고쳐서 다시 신청(본인) */
export async function reapplyAgency(userId: string, raw: AgencyApplyInput, db: Db = prisma) {
  const link = await getAgencyLinkForUser(userId, db);
  if (!link) throw new AgencyError("에이전시 가입 신청 내역을 찾을 수 없어요.", 404);
  if (link.status !== "REJECTED") throw new AgencyError("반려된 신청만 다시 신청할 수 있어요.");
  const agencyName = s(raw.agencyName, 80) || link.agency.name;
  const managerName = s(raw.managerName, 40) || link.agency.managerName || "";
  const phone = s(raw.phone, 20).replace(/[^0-9]/g, "") || link.agency.phone || "";
  if (phone && !PHONE_RE.test(phone)) throw new AgencyError("휴대폰 번호를 정확히 입력해 주세요.");
  const intro = s(raw.intro, 500);
  await db.$transaction([
    db.mallAgency.update({ where: { id: link.agencyId }, data: { name: agencyName, managerName: managerName || null, phone: phone || null, ...(intro ? { memo: `직접 가입 재신청 · 소개: ${intro}` } : {}) } }),
    db.kliveboxAgencyAccount.update({ where: { agencyId: link.agencyId }, data: { status: "PENDING", rejectReason: null, appliedAt: new Date(), decidedAt: null, decidedBy: null, ...(normalizeOrgOccupation(raw.occupation) ? { occupation: normalizeOrgOccupation(raw.occupation) } : {}) } }),
  ]);
  // 2026-12-08 가입 때 파트너 코드를 넣었다가 파트너가 반려한 경우: 다시 그 파트너 승인 대기로
  if ((prisma as Db).kliveboxAgencyPartner)
    await db.kliveboxAgencyPartner.updateMany({ where: { agencyId: link.agencyId, origin: "SIGNUP", status: "REJECTED" }, data: { status: "PENDING", rejectReason: null, decidedAt: null, decidedBy: null } }).catch(() => null);
  return { ok: true };
}

// ── 최고관리자: 신청 목록·승인·반려·로그인 연결 ─────────────
export type AgencyApplication = {
  agencyId: string;
  userId: string;
  status: AgencyAccountStatus;
  rejectReason: string | null;
  appliedAt: Date;
  decidedAt: Date | null;
  loginEmail: string | null;
  loginName: string | null;
  occupation: string | null;
  bizNumber: string | null;
  agency: Agency;
  /** 2026-12-08 가입 때 파트너 코드를 넣어 그 파트너 승인을 기다리는 신청이면 그 파트너 이름 */
  partnerApprover?: string | null;
};

/** 가입 때 넣은 파트너 코드로 파트너 승인을 기다리는 에이전시 id → 파트너 이름 */
async function signupPartnerWaits(db: Db, agencyIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!agencyIds.length || !(prisma as Db).kliveboxAgencyPartner) return out;
  try {
    const links = await db.kliveboxAgencyPartner.findMany({ where: { agencyId: { in: agencyIds }, origin: "SIGNUP", status: "PENDING" }, select: { agencyId: true, middleAdminId: true } });
    if (!links.length) return out;
    const mps = await db.middleAdminProfile.findMany({ where: { id: { in: links.map((l: any) => l.middleAdminId) } }, select: { id: true, name: true } });
    const nm = new Map<string, string>(mps.map((m: any) => [m.id, m.name]));
    for (const l of links) out.set(l.agencyId, nm.get(l.middleAdminId) ?? "파트너");
  } catch {
    /* 표 없음 */
  }
  return out;
}

/** 로그인 계정이 연결된 에이전시 전체(승인 대기·활동·반려) */
export async function listAgencyAccounts(db: Db = prisma): Promise<AgencyApplication[]> {
  if (!(await agencyLoginReady())) return [];
  const rows = await db.kliveboxAgencyAccount.findMany({ orderBy: { appliedAt: "desc" } });
  if (!rows.length) return [];
  const [ags, users] = await Promise.all([
    db.mallAgency.findMany({ where: { id: { in: rows.map((r: any) => r.agencyId) } } }),
    db.user.findMany({ where: { id: { in: rows.map((r: any) => r.userId) } }, select: { id: true, email: true, name: true } }),
  ]);
  const am = new Map<string, any>(ags.map((a: any) => [a.id, a]));
  const um = new Map<string, any>(users.map((u: any) => [u.id, u]));
  const waits = await signupPartnerWaits(db, rows.filter((r: any) => r.status === "PENDING").map((r: any) => r.agencyId));
  return rows
    .filter((r: any) => am.has(r.agencyId))
    .map((r: any) => ({
      partnerApprover: waits.get(r.agencyId) ?? null,
      agencyId: r.agencyId,
      userId: r.userId,
      status: toStatus(r.status),
      rejectReason: r.rejectReason ?? null,
      appliedAt: r.appliedAt,
      decidedAt: r.decidedAt ?? null,
      loginEmail: um.get(r.userId)?.email ?? null,
      loginName: um.get(r.userId)?.name ?? null,
      occupation: r.occupation ?? null,
      bizNumber: r.bizNumber ?? null,
      agency: toAgency(am.get(r.agencyId)),
    }));
}

export async function pendingAgencyApplicationCount(db: Db = prisma): Promise<number> {
  if (!(await agencyLoginReady())) return 0;
  try {
    // 2026-12-08 파트너 코드로 가입해 그 파트너 승인을 기다리는 신청은 최고관리자 승인 대기 숫자에서 뺀다
    const pend = await db.kliveboxAgencyAccount.findMany({ where: { status: "PENDING" }, select: { agencyId: true } });
    const waits = await signupPartnerWaits(db, pend.map((r: any) => r.agencyId));
    return pend.length - waits.size;
  } catch {
    return 0;
  }
}

export async function approveAgency(db: Db, adminId: string, agencyId: string) {
  const row = await db.kliveboxAgencyAccount.findUnique({ where: { agencyId } });
  if (!row) throw new AgencyError("가입 신청을 찾을 수 없어요.", 404);
  await db.$transaction(async (tx: Db) => {
    const changed = await tx.kliveboxAgencyAccount.updateMany({
      where: { agencyId, status: { not: "APPROVED" } },
      data: { status: "APPROVED", rejectReason: null, decidedAt: new Date(), decidedBy: adminId },
    });
    if (changed.count !== 1) return;
    await tx.mallAgency.update({ where: { id: agencyId }, data: { isActive: true } });
    await tx.user.update({ where: { id: row.userId }, data: { isActive: true } });
    await writeNotifications(tx, [{
      userId: row.userId, type: "system", title: "에이전시 가입 승인",
      message: "에이전시 활동을 시작할 수 있어요.", linkUrl: "/agency",
    }]);
  });
  return { ok: true };
}

export async function rejectAgency(db: Db, adminId: string, agencyId: string, reason: unknown) {
  const why = s(reason, 500);
  if (!why) throw new AgencyError("반려 사유를 입력해 주세요. 신청한 분이 사유를 보고 고쳐서 다시 신청해요.");
  const row = await db.kliveboxAgencyAccount.findUnique({ where: { agencyId } });
  if (!row) throw new AgencyError("가입 신청을 찾을 수 없어요.", 404);
  await db.$transaction(async (tx: Db) => {
    const changed = await tx.kliveboxAgencyAccount.updateMany({
      where: { agencyId, OR: [{ status: { not: "REJECTED" } }, { rejectReason: null }, { rejectReason: { not: why } }] },
      data: { status: "REJECTED", rejectReason: why, decidedAt: new Date(), decidedBy: adminId },
    });
    if (changed.count !== 1) return;
    await tx.mallAgency.update({ where: { id: agencyId }, data: { isActive: false } });
    await writeNotifications(tx, [{
      userId: row.userId, type: "system", title: "에이전시 가입 신청 반려", message: `사유: ${why}`, linkUrl: "/agency",
    }]);
  });
  return { ok: true };
}

/**
 * 최고관리자가 대리 등록한 에이전시에 로그인 계정 연결.
 * 이메일이 없으면 새 계정을 만들고 임시 비밀번호(첫 로그인 때 바꾸기)를 돌려준다.
 * 이미 있는 이메일이면 구매 회원 계정(다른 에이전시와 연결 안 됨)만 연결할 수 있다.
 */
export async function linkAgencyLogin(db: Db, adminId: string, agencyId: string, rawEmail: unknown) {
  if (!(await agencyLoginReady())) throw new AgencyError("에이전시 로그인 표가 아직 DB 에 없어요. 배포 안내의 추가 SQL 을 먼저 실행해 주세요.", 503);
  const email = s(rawEmail, 120).toLowerCase();
  if (!EMAIL_RE.test(email)) throw new AgencyError("이메일 형식을 확인해 주세요.");
  const ag = await db.mallAgency.findUnique({ where: { id: agencyId } });
  if (!ag) throw new AgencyError("에이전시를 찾을 수 없어요.", 404);
  if (await db.kliveboxAgencyAccount.findUnique({ where: { agencyId } })) throw new AgencyError("이미 로그인 계정이 연결된 에이전시예요.");
  const existing = await db.user.findUnique({ where: { email }, select: { id: true, role: true } });
  let tempPassword: string | null = null;
  let userId: string;
  if (existing) {
    if (existing.role !== "BUYER") throw new AgencyError("셀러·관리자 계정은 에이전시 로그인으로 쓸 수 없어요. 다른 이메일을 넣어 주세요.");
    if (await db.kliveboxAgencyAccount.findUnique({ where: { userId: existing.id } })) throw new AgencyError("이 이메일은 이미 다른 에이전시에 연결돼 있어요.");
    userId = existing.id;
  } else {
    tempPassword = tempPw();
    const u = await db.user.create({
      data: { name: ag.managerName || ag.name, email, phone: ag.phone ?? null, password: await bcrypt.hash(tempPassword, 12), role: "BUYER", isActive: true, mustResetPassword: true, avatar: randomAvatar("female") },
      select: { id: true },
    });
    userId = u.id;
  }
  await db.kliveboxAgencyAccount.create({ data: { agencyId, userId, status: ag.isActive ? "APPROVED" : "PENDING", decidedAt: ag.isActive ? new Date() : null, decidedBy: ag.isActive ? adminId : null } });
  return { ok: true, email, tempPassword };
}

function tempPw(len = 10) {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < len; i++) out += chars[bytes[i] % chars.length];
  return out;
}

// ── 에이전시 화면 ─────────────────────────────
/** 승인된 에이전시 계정만 통과(아니면 오류) */
export async function requireApprovedAgency(userId: string | undefined | null, db: Db = prisma): Promise<AgencyLink> {
  if (!userId) throw new AgencyError("로그인이 필요해요.", 401);
  const link = await getAgencyLinkForUser(userId, db);
  if (!link) throw new AgencyError("에이전시 계정이 아니에요.", 403);
  if (link.status !== "APPROVED" || !link.agency.isActive) throw new AgencyError(link.status === "REJECTED" ? "가입 신청이 반려됐어요." : "최고관리자 승인 후 이용할 수 있어요.", 403);
  return link;
}

const shiftMonth = (month: string, diff: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + diff, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

export type AgencySellerCard = {
  userId: string;
  sellerId: string | null;
  name: string;
  shopName: string | null;
  slug: string | null;
  email: string | null;
  phone: string | null;
  status: "ACTIVE" | "PENDING" | "INACTIVE";
  registeredByAgency: boolean;
  isLive: boolean;
  liveCode: string | null;
  liveCount: number;
  lastLiveAt: Date | null;
  subscribers: number;
  joinedAt: Date;
  mainSales: number;
  mallSales: number;
};

/** 에이전시 대시보드 묶음 — 이번 달·지난 6개월·소속 셀러·정산 내역 */
export async function agencyDashboard(link: AgencyLink, db: Db = prisma, month = kstMonth()) {
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(month, i - 5));
  const reports = await Promise.all(months.map((m) => agencyReport(db, m, { agencyId: link.agencyId, withSellers: m === month || m === shiftMonth(month, -1) })));
  const trend = reports.map((r, i) => {
    const row = r.rows[0];
    return { month: months[i], mainSales: row?.mainSales ?? 0, mallSales: row?.mallSales ?? 0, fee: row?.totalFee ?? 0 };
  });
  const cur = reports[5].rows[0];
  const prev = reports[4].rows[0];
  const sellers = await agencySellers(link, db, cur?.sellers ?? []);
  const payouts = await db.mallAgencyPayout
    .findMany({ where: { agencyId: link.agencyId }, orderBy: [{ month: "desc" }, { channel: "asc" }], take: 48 })
    .catch(() => []);
  const regs = await db.kliveboxAgencySellerReg.count({ where: { agencyId: link.agencyId } }).catch(() => 0);
  // 2026-12-04 파트너 소속 에이전시: 수수료는 파트너 몫에서(판매가 × 파트너가 정한 %) — 주문별 기록으로 보여 준다
  // 2026-12-08 여러 파트너 소속 + 독립 활동 + 에이전시 채널 방송: 본사 월 수수료(독립 활동)에 파트너별·채널 주문별 금액을 더한다
  const links = await agencyLinks(link.agencyId, db, ["APPROVED", "PAUSED"]);
  const partnerNames = links.length
    ? new Map<string, string>(
        (await db.middleAdminProfile.findMany({ where: { id: { in: links.map((l) => l.middleAdminId) } }, select: { id: true, name: true } }).catch(() => [])).map((m: any) => [m.id, m.name]),
      )
    : new Map<string, string>();
  const partners = links.map((l) => ({ middleAdminId: l.middleAdminId, partnerName: partnerNames.get(l.middleAdminId) ?? null, rate: l.rate, status: l.status }));
  const partnerAgency: { partnerName: string | null; rate: number } | null = partners.length === 1 ? { partnerName: partners[0].partnerName, rate: partners[0].rate } : null;
  let current = { mainSales: cur?.mainSales ?? 0, mallSales: cur?.mallSales ?? 0, mainFee: cur?.mainFee ?? 0, mallFee: cur?.mallFee ?? 0, totalFee: cur?.totalFee ?? 0, mainClawback: cur?.mainClawback ?? 0, mallClawback: cur?.mallClawback ?? 0 };
  let previous = { mainSales: prev?.mainSales ?? 0, mallSales: prev?.mallSales ?? 0, totalFee: prev?.totalFee ?? 0 };
  let trendOut = trend;
  let sellersOut = sellers;
  const pm = await partnerAgencyMonths(link.agencyId, db);
  if (pm.any) {
    const of = (m: string) => pm.month(m);
    trendOut = trend.map((t) => ({ ...t, mainSales: t.mainSales + of(t.month).mainSales, mallSales: t.mallSales + of(t.month).mallSales, fee: t.fee + of(t.month).totalFee }));
    const c = of(month);
    current = { ...current, mainSales: current.mainSales + c.mainSales, mallSales: current.mallSales + c.mallSales, mainFee: current.mainFee + c.mainFee, mallFee: current.mallFee + c.mallFee, totalFee: current.totalFee + c.totalFee };
    const p0 = of(shiftMonth(month, -1));
    previous = { mainSales: previous.mainSales + p0.mainSales, mallSales: previous.mallSales + p0.mallSales, totalFee: previous.totalFee + p0.totalFee };
    sellersOut = await agencySellers(link, db, mergeSalesRows(cur?.sellers ?? [], await pm.sellerRows(month)));
  }
  return {
    month,
    mainChannel: reports[5].mainChannel,
    defaults: reports[5].defaults,
    agency: link.agency,
    partnerAgency,
    partners,
    rates: { main: cur?.mainRateApplied ?? reports[5].defaults.kliveboxRate, mall: cur?.mallRateApplied ?? reports[5].defaults.mallRate },
    current,
    previous,
    trend: trendOut,
    sellers: sellersOut,
    payouts: payouts.map((p: any) => ({ month: p.month, channel: p.channel, sales: Number(p.sales), rate: Number(p.rate), amount: Number(p.amount), paidAt: p.paidAt, memo: p.memo ?? null })),
    invite: { linkVisits: link.linkVisits, registered: regs, signedUp: sellersOut.length, approved: sellersOut.filter((x) => x.status === "ACTIVE").length },
  };
}

/** 소속 셀러 카드(개인정보는 이름·샵·연락처까지, 구매자 정보는 없음) */
export async function agencySellers(link: AgencyLink, db: Db = prisma, salesRows: { userId: string; mainSales: number; mallSales: number }[] = []): Promise<AgencySellerCard[]> {
  const tags = await db.mallSellerTag.findMany({ where: { agencyId: link.agencyId }, select: { userId: true, createdAt: true } });
  const ids = tags.map((t: any) => t.userId);
  if (!ids.length) return [];
  const [users, regs, held] = await Promise.all([
    db.user.findMany({
      where: { id: { in: ids }, role: "SELLER" },
      select: {
        id: true, name: true, email: true, phone: true, isActive: true, createdAt: true,
        sellerProfile: {
          select: {
            id: true, shopName: true, slug: true, isApproved: true, isManualLive: true,
            liveStreams: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, shareCode: true, createdAt: true } },
            _count: { select: { liveStreams: true } },
          },
        },
      },
    }),
    db.kliveboxAgencySellerReg.findMany({ where: { agencyId: link.agencyId }, select: { userId: true } }).catch(() => []),
    db.sellerReview.findMany({ where: { userId: { in: ids }, heldSellerId: { not: null } }, select: { heldSellerId: true } }),
  ]);
  const regSet = new Set<string>(regs.map((r: any) => r.userId));
  const sm = new Map(salesRows.map((r) => [r.userId, r]));
  let subs = new Map<string, number>();
  try {
    const { countSubscribers } = await import("@/lib/subscription");
    subs = await countSubscribers(db, users.map((u: any) => u.sellerProfile?.id).filter(Boolean));
  } catch {
    /* 구독 표 없음 */
  }
  const blocked = new Set(held.map((h: { heldSellerId: string }) => h.heldSellerId));
  return users.filter((u: any) => !blocked.has(u.sellerProfile?.id))
    .map((u: any): AgencySellerCard => {
      const sp = u.sellerProfile;
      const last = sp?.liveStreams?.[0];
      const live = !!sp && (sp.isManualLive || last?.status === "LIVE");
      return {
        userId: u.id,
        sellerId: sp?.id ?? null,
        name: u.name,
        shopName: sp?.shopName ?? null,
        slug: sp?.slug ?? null,
        email: u.email ?? null,
        phone: u.phone ?? null,
        status: !u.isActive ? "INACTIVE" : sp?.isApproved ? "ACTIVE" : "PENDING",
        registeredByAgency: regSet.has(u.id),
        isLive: live,
        liveCode: live && last?.shareCode ? last.shareCode : null,
        liveCount: sp?._count?.liveStreams ?? 0,
        lastLiveAt: last?.createdAt ?? null,
        subscribers: sp ? subs.get(sp.id) ?? 0 : 0,
        joinedAt: u.createdAt,
        mainSales: sm.get(u.id)?.mainSales ?? 0,
        mallSales: sm.get(u.id)?.mallSales ?? 0,
      };
    })
    .sort((a: AgencySellerCard, b: AgencySellerCard) => Number(b.isLive) - Number(a.isLive) || b.mainSales + b.mallSales - (a.mainSales + a.mallSales) || +b.joinedAt - +a.joinedAt);
}

/**
 * 파트너 소속 에이전시의 달별 매출·수수료 (2026-12-04) — 주문별 기록(lib/agencyLedger)을 판매한 달로 묶는다.
 *  취소·환불 주문은 줄에서 빠지고, 부분취소는 남은 금액 기준이라 '취소 차감'은 따로 없다(0).
 */
async function partnerAgencyMonths(agencyId: string, db: Db) {
  const { partnerAgencyAllLines, agencyChannelAllLines } = await import("@/lib/agencyLedger");
  const lines = [...((await partnerAgencyAllLines(agencyId, db)) ?? []), ...(await agencyChannelAllLines(agencyId, db))];
  const any = lines.length > 0;
  const inMonth = (m: string) => lines.filter((l) => l.saleAt && kstMonth(new Date(l.saleAt)) === m);
  const month = (m: string) => {
    const out = { mainSales: 0, mallSales: 0, mainFee: 0, mallFee: 0, totalFee: 0 };
    for (const l of inMonth(m)) {
      if (l.channel === "MALL") {
        out.mallSales += l.base;
        out.mallFee += l.amount;
      } else {
        out.mainSales += l.base;
        out.mainFee += l.amount;
      }
      out.totalFee += l.amount;
    }
    return out;
  };
  /** 셀러별 매출(그달) — userId 기준 */
  const sellerRows = async (m: string) => {
    const by = new Map<string, { mainSales: number; mallSales: number }>();
    for (const l of inMonth(m)) {
      if (!l.sellerId) continue;
      const cur = by.get(l.sellerId) ?? { mainSales: 0, mallSales: 0 };
      if (l.channel === "MALL") cur.mallSales += l.base;
      else cur.mainSales += l.base;
      by.set(l.sellerId, cur);
    }
    if (!by.size) return [] as { userId: string; name: string; shopName: string | null; mainSales: number; mallSales: number }[];
    const sps = await db.sellerProfile.findMany({ where: { id: { in: [...by.keys()] } }, select: { id: true, userId: true, shopName: true } });
    const us = await db.user.findMany({ where: { id: { in: sps.map((x: any) => x.userId) } }, select: { id: true, name: true } });
    const un = new Map<string, string>(us.map((u: any) => [u.id, u.name ?? ""]));
    return sps
      .map((x: any) => ({ userId: x.userId as string, name: un.get(x.userId) ?? "", shopName: (x.shopName ?? null) as string | null, ...by.get(x.id)! }))
      .sort((a: any, b: any) => b.mainSales + b.mallSales - (a.mainSales + a.mallSales));
  };
  return { month, sellerRows, any };
}

/** 셀러별 매출 행 합치기(userId 기준) — 독립 활동(본사 월 수수료) + 파트너 몫·채널 주문별 */
function mergeSalesRows<T extends { userId: string; mainSales: number; mallSales: number }>(a: T[], b: T[]): T[] {
  const by = new Map<string, T>();
  for (const r of [...a, ...b]) {
    const cur = by.get(r.userId);
    by.set(r.userId, cur ? { ...cur, mainSales: cur.mainSales + r.mainSales, mallSales: cur.mallSales + r.mallSales } : { ...r });
  }
  return [...by.values()];
}

/** 에이전시 월 매출·수수료(셀러별) — 에이전시 화면용 */
export async function agencyMonth(link: AgencyLink, month: string, db: Db = prisma) {
  // 2026-12-08 독립 활동(본사 월 수수료) + 파트너 몫·에이전시 채널 방송(주문별 기록)을 더해 보여 준다
  const rep = await agencyReport(db, month, { agencyId: link.agencyId, withSellers: true });
  const row0 = rep.rows[0];
  const pm = await partnerAgencyMonths(link.agencyId, db);
  const pmo = pm.month(month);
  const extraSellers = pm.any ? await pm.sellerRows(month) : [];
  const row = row0
    ? {
        ...row0,
        mainSales: row0.mainSales + pmo.mainSales,
        mallSales: row0.mallSales + pmo.mallSales,
        mainFee: row0.mainFee + pmo.mainFee,
        mallFee: row0.mallFee + pmo.mallFee,
        totalFee: row0.totalFee + pmo.totalFee,
        sellers: mergeSalesRows(
          (row0.sellers ?? []).filter((x) => !x.isTest).map((x) => ({ userId: x.userId, name: x.name, mainSales: x.mainSales, mallSales: x.mallSales, mainClawback: x.mainClawback ?? 0, mallClawback: x.mallClawback ?? 0 })),
          extraSellers.map((x: any) => ({ userId: x.userId, name: x.name, mainSales: x.mainSales, mallSales: x.mallSales, mainClawback: 0, mallClawback: 0 })),
        ),
      }
    : null;
  const users = row?.sellers?.length
    ? await db.user.findMany({ where: { id: { in: row.sellers.map((x) => x.userId) } }, select: { id: true, sellerProfile: { select: { shopName: true } } } })
    : [];
  const shop = new Map<string, string | null>(users.map((u: any) => [u.id, u.sellerProfile?.shopName ?? null]));
  return {
    month,
    mainChannel: rep.mainChannel,
    row: row
      ? {
          mainSales: row.mainSales, mallSales: row.mallSales, mainClawback: row.mainClawback, mallClawback: row.mallClawback,
          mainRecovered: row.mainRecovered, mallRecovered: row.mallRecovered, mainRemaining: row.mainRemaining, mallRemaining: row.mallRemaining,
          mainRate: row.mainRateApplied, mallRate: row.mallRateApplied, mainFee: row.mainFee, mallFee: row.mallFee, totalFee: row.totalFee,
          payouts: row.payouts,
          sellers: row.sellers.map((x) => ({ userId: x.userId, name: x.name, shopName: shop.get(x.userId) ?? null, mainSales: x.mainSales, mallSales: x.mallSales, mainClawback: x.mainClawback ?? 0, mallClawback: x.mallClawback ?? 0 })),
        }
      : null,
  };
}

// ── 에이전시가 셀러 직접 등록 ───────────────────────
export type AgencySellerInput = { name?: unknown; email?: unknown; phone?: unknown; shopName?: unknown; channelUrl?: unknown; occupation?: unknown; tempPassword?: unknown; partnerId?: unknown };

/**
 * 에이전시가 셀러를 직접 등록 — 승인 대기 셀러로 만들고 에이전시 소속을 붙인다.
 * 셀러는 에이전시가 알려 준 임시 비밀번호로 로그인하면 바로 새 비밀번호로 바꾸게 된다(첫 로그인 강제 변경).
 * 활동은 최고관리자 승인 후.
 */
export async function registerSellerByAgency(link: AgencyLink, raw: AgencySellerInput, db: Db = prisma) {
  const name = s(raw.name, 40);
  const email = s(raw.email, 120).toLowerCase();
  const phone = s(raw.phone, 20).replace(/[^0-9]/g, "");
  const shopName = s(raw.shopName, 60) || `${name}의 샵`;
  const channelUrl = s(raw.channelUrl, 300);
  const occupation = isOccupation(raw.occupation) ? (raw.occupation as string) : "라이브 커머스 셀러";
  const password = typeof raw.tempPassword === "string" && raw.tempPassword.trim() ? raw.tempPassword.trim() : tempPw();
  if (!name) throw new AgencyError("셀러 이름을 입력해 주세요.");
  if (!EMAIL_RE.test(email)) throw new AgencyError("셀러 이메일(로그인 아이디)을 확인해 주세요.");
  if (!PHONE_RE.test(phone)) throw new AgencyError("셀러 휴대폰 번호를 정확히 입력해 주세요. (예: 01012345678)");
  if (password.length < 8) throw new AgencyError("임시 비밀번호는 8자 이상이어야 해요.");
  if (channelUrl && !/^https?:\/\//i.test(channelUrl)) throw new AgencyError("채널 주소는 https:// 로 시작하게 입력해 주세요.");
  if (await db.user.findUnique({ where: { email }, select: { id: true } })) throw new AgencyError("이미 가입된 이메일이에요. 그 셀러에게 K 라이브 박스 가입 링크를 보내 에이전시 코드로 가입하게 해 주세요.");
  // 2026-12-04 파트너 소속 에이전시가 등록한 셀러는 그 파트너 소속으로 같이 붙는다
  // 2026-12-08 여러 파트너 소속: 등록할 때 고른 파트너(승인된 연결만). 고르지 않으면 직접 등록한 파트너(있으면), 없으면 독립 활동
  const links = await agencyLinks(link.agencyId, db);
  const wanted = typeof raw.partnerId === "string" ? raw.partnerId : "";
  if (wanted && wanted !== "NONE" && !links.some((l) => l.middleAdminId === wanted)) throw new AgencyError("고른 파트너와의 연결이 승인돼 있지 않아요. 파트너 지정 메뉴를 확인해 주세요.");
  const partnerId = wanted === "NONE" ? null : wanted || links.find((l) => l.isHome)?.middleAdminId || null;
  const user = await withSellerSlug<{ id: string; sellerProfile: { id: string; slug: string; shopName: string } }>(email, (slug) => db.$transaction(async (tx: Db) => {
    const u = await tx.user.create({
      data: {
        name, email, phone, password: await bcrypt.hash(password, 12), role: "SELLER", isActive: true, mustResetPassword: true, avatar: randomSellerAvatar(),
        ...(partnerId ? { managedByMiddleAdminId: partnerId } : {}),
        sellerProfile: { create: { slug, shopName, isApproved: false, ...(channelUrl ? { youtubeUrl: channelUrl } : {}), ...(partnerId ? { middleAdminId: partnerId } : {}) } },
      },
      select: { id: true, sellerProfile: { select: { id: true, slug: true, shopName: true } } },
    });
    await tx.kliveboxAgencySellerReg.create({ data: { userId: u.id, agencyId: link.agencyId, createdBy: link.userId } });
    await writeAdminNotifications(tx, {type:"system", title:"셀러 가입 신청", message:"에이전시가 소속 셀러를 등록했습니다.", linkUrl:"/admin/seller-approvals"});
    await setSellerTag(tx, u.id, { occupation, agencyId: link.agencyId, middleAdminId: partnerId });
    return u;
  }));
  return { ok: true, userId: user.id, seller: user.sellerProfile, tempPassword: password };
}

/** 에이전시 셀러 가입 링크 방문 수 +1 (가입 화면에서 ?agency= 로 들어올 때) */
export async function countAgencyLinkVisit(code: unknown, db: Db = prisma) {
  const c = normalizeAgencyCode(code);
  if (!c || isReadonlyPreview() || !(await agencyLoginReady())) return false;
  const match = await resolveAgencyJoinCode(db, c);
  if (!match) return false;
  const updated = await db.kliveboxAgencyAccount.updateMany({ where: { agencyId: match.agency.id }, data: { linkVisits: { increment: 1 } } });
  return updated.count === 1;
}

/** 에이전시 본인 설정 저장(담당자·연락처·정산 방식·계좌). 수수료율·코드·소속은 못 바꾼다 */
export async function saveAgencySettings(link: AgencyLink, raw: any, db: Db = prisma) {
  const data: Record<string, unknown> = {};
  if (raw.managerName !== undefined) data.managerName = s(raw.managerName, 40) || null;
  if (raw.phone !== undefined) {
    const p = s(raw.phone, 20).replace(/[^0-9]/g, "");
    if (p && !PHONE_RE.test(p)) throw new AgencyError("연락처를 정확히 입력해 주세요.");
    data.phone = p || null;
  }
  if (raw.email !== undefined) {
    const e = s(raw.email, 120);
    if (e && !EMAIL_RE.test(e)) throw new AgencyError("이메일 형식을 확인해 주세요.");
    data.email = e || null;
  }
  if (raw.settleMethod !== undefined) data.settleMethod = raw.settleMethod === "DONATION" || raw.settleMethod === "OTHER" ? raw.settleMethod : "INVOICE";
  if (raw.bankName !== undefined) data.bankName = s(raw.bankName, 30) || null;
  if (raw.accountHolder !== undefined) data.accountHolder = s(raw.accountHolder, 40) || null;
  const acct = s(raw.accountNumber, 40).replace(/[^0-9]/g, "");
  if (acct) {
    if (acct.length < 8 || acct.length > 20) throw new AgencyError("계좌번호를 확인해 주세요.");
    data.accountNumber = acct;
  }
  // 2026-11-28 하는 일(에이전시 본인이 바꿀 수 있음)
  if (raw.occupation !== undefined) {
    const occ = normalizeOrgOccupation(raw.occupation);
    if (!occ) throw new AgencyError("하는 일을 골라 주세요. 기타를 골랐으면 직접 적어 주세요.");
    if (occ !== link.occupation) await db.kliveboxAgencyAccount.update({ where: { agencyId: link.agencyId }, data: { occupation: occ } });
  }
  if (!Object.keys(data).length) return toAgency(await db.mallAgency.findUnique({ where: { id: link.agencyId } }));
  return toAgency(await db.mallAgency.update({ where: { id: link.agencyId }, data }));
}
