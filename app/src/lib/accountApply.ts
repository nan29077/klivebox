// 인플루언서·바이어(브랜드사) 가입 신청 → 승인/반려 (2026-11-22 회의 결정, 2026-11-23 소속 구조 개정)
// 승인되면 계정이 만들어진다:
//  - 인플루언서: 셀러 계정(SELLER)을 몰 전용으로 만든다(셀러 승인 전). 쿠폰·고객·적립은 기존 폐쇄몰 셀러 기능 그대로.
//  - 바이어(K 라이브 박스: 브랜드사): 브랜드 계정(BRAND_ADMIN) + 브랜드 정보(승인 완료)
// 소속 코드(총판·파트너)를 넣고 신청하면 그 아래로 들어간다. 승인은 최고관리자, 또는 그 소속의 총판(·승인 권한 있는 파트너).
// 총판·파트너 계정은 최고관리자가 직접 만든다(가입 신청 없음).
import { notifyAdmins, writeNotifications } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { accountTablesReady, isApplyType, isUplineType, type ApplyType } from "@/lib/mall/accounts";
import { AGENCY_LABEL, AGENCY_MODE, BRAND_ACCOUNTS_ENABLED, BRAND_LABEL, OCCUPATIONS, SELLER_NO_APPROVAL, SELLER_UNIFIED } from "@/lib/accountLabels";
import { agencyByCode, normalizeAgencyCode, setSellerTag } from "@/lib/agency";
import { resolveAgencyJoinCode } from "@/lib/partnerAgency";
import { markSellerApproved, markKliveboxEnabled } from "@/lib/sellerApproval";

type Db = any;

export class ApplyError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const TYPE_LABEL: Record<ApplyType, string> = {
  INFLUENCER: SELLER_UNIFIED ? "셀러" : "인플루언서", // 2026-11-24 인플루언서도 셀러로 통합
  BUYER: BRAND_LABEL,
};

const s = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const digits = (v: unknown) => s(v, 40).replace(/[^0-9]/g, "");

export type ApplicationInput = {
  type: ApplyType;
  name: string;
  phone: string;
  email: string | null;
  partnerCode: string | null;
  data: Record<string, string>;
};

/** 유형별 입력 검증. 문제 있으면 ApplyError */
export function validateApplication(body: any): ApplicationInput {
  const type = body?.type;
  if (!isApplyType(type)) throw new ApplyError("가입 유형을 선택해 주세요.");
  if (type === "BUYER" && !BRAND_ACCOUNTS_ENABLED) throw new ApplyError(`${BRAND_LABEL} 가입은 받지 않아요. 셀러로 신청해 주세요.`);
  const name = s(body.name, 40);
  const phone = digits(body.phone);
  const email = s(body.email, 120) || null;
  if (!name) throw new ApplyError("이름을 입력해 주세요.");
  if (!/^01[016789][0-9]{7,8}$/.test(phone)) throw new ApplyError("휴대폰 번호를 확인해 주세요.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApplyError("이메일 형식을 확인해 주세요.");
  if (body.agree !== true) throw new ApplyError("약관과 개인정보 수집·이용에 동의해 주세요.");
  const d = body.data ?? {};
  const data: Record<string, string> = {};
  const need = (key: string, label: string, max = 200) => {
    const v = s(d[key], max);
    if (!v) throw new ApplyError(`${label}을(를) 입력해 주세요.`);
    data[key] = v;
  };
  const opt = (key: string, max = 200) => {
    const v = s(d[key], max);
    if (v) data[key] = v;
  };
  if (type === "INFLUENCER") {
    // 2026-11-24 셀러 통합: 채널 주소·구독자 수는 직업군이 '인플루언서'일 때만 꼭 받는다(유통사·방판 대표 등은 선택)
    const occ = s(d.occupation, 40);
    const channelRequired = !SELLER_UNIFIED || !occ || occ === "인플루언서";
    if (channelRequired) need("channelUrl", "활동 채널 주소", 300);
    else opt("channelUrl", 300);
    if (data.channelUrl && !/^https?:\/\/\S+$/i.test(data.channelUrl)) throw new ApplyError("활동 채널 주소는 https:// 로 시작하는 주소로 입력해 주세요.");
    const subs = digits(d.subscribers);
    if (!subs && channelRequired) throw new ApplyError("구독자(팔로워) 수를 입력해 주세요.");
    if (subs) data.subscribers = String(Math.min(Number(subs), 1_000_000_000));
    opt("channelName", 100);
    opt("companyName", 100);
  } else {
    // 바이어(브랜드사)
    need("brandName", "브랜드명", 100);
    need("companyName", "상호(회사명)", 100);
    need("managerName", "담당자 이름", 40);
    opt("businessNo", 20);
    opt("mainProducts", 200);
  }
  // 정산 정보는 가입 때 받지 않는다(2026-11-23) — 승인 후 관리자가 '가입 승인·소속 구조'에서 등록. 예전 형식으로 보내오면 그대로 보관만 한다.
  opt("bankName", 30);
  opt("accountHolder", 40);
  const acct = digits(d.accountNumber);
  if (acct) data.accountNumber = acct.slice(0, 20);
  if (data.businessNo) data.businessNo = data.businessNo.replace(/[^0-9]/g, "").slice(0, 10);
  // 2026-11-24 에이전시 방식: 소속 코드 대신 에이전시 코드(선택) + 직업군(관리자만 봄)
  if (AGENCY_MODE) {
    const agencyCode = normalizeAgencyCode(body.agencyCode ?? d.agencyCode);
    if (agencyCode) data.agencyCode = agencyCode;
    if (type === "INFLUENCER") {
      const occ = s(d.occupation, 40);
      data.occupation = (OCCUPATIONS as readonly string[]).includes(occ) ? occ : "인플루언서";
    }
    return { type, name, phone, email, partnerCode: null, data };
  }
  const partnerCode = s(body.partnerCode ?? d.partnerCode, 20).toUpperCase().replace(/[^A-Z0-9]/g, "") || null;
  return { type, name, phone, email, partnerCode, data };
}

/** 지금 이 사람이 신청할 수 있는지 / 이미 계정이 있는지 */
export async function applyState(db: Db, userId: string) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, phone: true, role: true, isActive: true, sellerProfile: { select: { id: true } } },
  });
  if (!user) throw new ApplyError("회원 정보를 찾을 수 없습니다.", 404);
  const ready = await accountTablesReady();
  const app = ready ? await db.accountApplication.findUnique({ where: { userId } }) : null;
  const acc = ready ? await db.mallAccountProfile.findUnique({ where: { userId } }) : null;
  // 이미 계정이 있는 사람(기존 파트너·바이어·셀러·관리자) — 신청할 필요 없음
  let existingRole: string | null = null;
  if (["NODE", "MIDDLE_ADMIN", "SUPER_ADMIN", "BRAND_ADMIN"].includes(user.role)) existingRole = user.role;
  else if (user.role === "SELLER") existingRole = acc?.type === "INFLUENCER" ? "INFLUENCER" : "SELLER";
  return { user, ready, app, acc, existingRole };
}

/** 신청(또는 반려 후 다시 신청) */
export async function submitApplication(db: Db, userId: string, input: ApplicationInput) {
  const st = await applyState(db, userId);
  if (!st.ready) throw new ApplyError("가입 신청 기능이 아직 준비 중이에요. 잠시 후 다시 시도해 주세요.", 503);
  if (st.existingRole) throw new ApplyError("이미 계정이 있어요. 해당 계정 화면에서 이용해 주세요.", 409);
  if (st.app?.status === "PENDING") throw new ApplyError("이미 가입 신청이 접수되어 승인을 기다리고 있어요.", 409);
  if (st.app?.status === "APPROVED") throw new ApplyError("이미 승인된 신청이에요.", 409);
  // K 라이브 박스·K 브랜드몰은 브랜드사(바이어) 가입을 받지 않는다(2026-11-23)
  if (input.type === "BUYER" && !BRAND_ACCOUNTS_ENABLED) throw new ApplyError(`${BRAND_LABEL} 가입은 받지 않아요. 셀러로 신청해 주세요.`);
  if (input.data.agencyCode && !(await agencyByCode(db, input.data.agencyCode)) && !(await resolveAgencyJoinCode(db, input.data.agencyCode)))
    throw new ApplyError(`${AGENCY_LABEL} 코드를 찾을 수 없어요. 코드를 확인하거나 비워 두세요.`);
  if (input.partnerCode && !(await parentByCode(db, input.partnerCode)))
    throw new ApplyError("소속 코드를 찾을 수 없어요. 코드를 확인하거나 비워 두세요.");
  const row = {
    type: input.type,
    status: "PENDING",
    name: input.name,
    phone: input.phone,
    email: input.email,
    data: JSON.stringify(input.data),
    partnerCode: input.partnerCode,
    rejectReason: null,
    submittedAt: new Date(),
    reviewedAt: null,
    reviewedBy: null,
  };
  await db.accountApplication.upsert({ where: { userId }, create: { userId, ...row }, update: row });
  // 최고관리자 오른쪽 위 알림(2026-11-24 — 왼쪽 메뉴 빨간 숫자 대신)
  if (!(input.email ?? "").endsWith("@mall-test.local")) await notifyAdmins({ title: "새 가입 신청", message: `${input.name}님이 ${TYPE_LABEL[input.type]} 가입을 신청했어요. 확인 후 승인해 주세요.`, type: "system", linkUrl: "/admin/accounts" });
  return db.accountApplication.findUnique({ where: { userId } });
}

async function uniqueSlug(tx: Db, base: string) {
  const clean = base.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 20) || "mall";
  for (let i = 0; i < 20; i++) {
    const slug = `${clean}-${Math.random().toString(36).slice(2, 7)}`;
    if (!(await tx.sellerProfile.findUnique({ where: { slug }, select: { id: true } }))) return slug;
  }
  throw new ApplyError("주소를 만들지 못했어요. 다시 시도해 주세요.", 500);
}

/** 소속 코드 → 총판·파트너 User.id (활성 계정만) */
export async function parentByCode(db: Db, code: string | null | undefined): Promise<string | null> {
  if (!code) return null;
  const p = await db.mallAccountProfile.findUnique({ where: { partnerCode: code } });
  if (!p || !isUplineType(p.type)) return null;
  const u = await db.user.findUnique({ where: { id: p.userId }, select: { role: true, isActive: true } });
  const role = p.type === "DISTRIBUTOR" ? "NODE" : "MIDDLE_ADMIN";
  return u && u.isActive && u.role === role ? p.userId : null;
}

/**
 * 이 사람이 이 신청을 승인·반려할 수 있는지.
 * - 최고관리자: 전부
 * - 총판: 신청한 소속 코드가 본인이거나 본인 아래(여러 단계) 파트너일 때(승인 권한이 켜져 있어야 함)
 * - 파트너: 최고관리자가 승인 권한을 켜 준 경우, 소속 코드가 본인이거나 본인 아래 파트너일 때
 */
export async function canReview(db: Db, reviewer: { id: string; role: string }, app: { partnerCode: string | null }) {
  if (reviewer.role === "SUPER_ADMIN") return true;
  if (reviewer.role !== "NODE" && reviewer.role !== "MIDDLE_ADMIN") return false;
  const me = await db.mallAccountProfile.findUnique({ where: { userId: reviewer.id } });
  const canApprove = reviewer.role === "NODE" ? me?.canApprove !== false : Boolean(me?.canApprove);
  if (!me || !canApprove) return false;
  const parentId = await parentByCode(db, app.partnerCode);
  if (!parentId) return false;
  // 소속 코드의 주인이 본인이거나, 본인 아래(여러 단계 포함) 파트너면 승인 가능
  let cur: string | null = parentId;
  for (let i = 0; cur && i < 6; i++) {
    if (cur === reviewer.id) return true;
    const par: { parentUserId: string | null } | null = await db.mallAccountProfile.findUnique({ where: { userId: cur }, select: { parentUserId: true } });
    cur = par?.parentUserId ?? null;
  }
  return false;
}

/** 승인 — 계정을 만든다. opts.parentUserId: 관리자가 바꾼 소속(없으면 신청한 소속 코드) */
export async function approveApplication(reviewerId: string, userId: string, opts: { parentUserId?: string | null } = {}) {
  if (!(await accountTablesReady())) throw new ApplyError("가입 승인 표가 아직 DB 에 없습니다.", 503);
  const result = await prisma.$transaction(async (tx: Db) => {
    const app = await tx.accountApplication.findUnique({ where: { userId } });
    if (!app) throw new ApplyError("신청을 찾을 수 없어요.", 404);
    if (app.status !== "PENDING") throw new ApplyError("승인 대기 중인 신청만 승인할 수 있어요.", 409);
    const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true, isActive: true, sellerProfile: { select: { id: true } }, brandProfile: { select: { id: true } } } });
    if (!user) throw new ApplyError("회원을 찾을 수 없어요.", 404);
    if (user.role !== "BUYER") throw new ApplyError("구매자 계정만 승인할 수 있어요. (이미 다른 계정 유형)", 409);
    const data = JSON.parse(app.data || "{}");
    const type = app.type as ApplyType;
    if (!isApplyType(type)) throw new ApplyError("지금은 받지 않는 가입 유형이에요.", 409);
    const approved = await tx.accountApplication.updateMany({
      where: { userId, status: "PENDING" },
      data: { status: "APPROVED", reviewedAt: new Date(), reviewedBy: reviewerId, rejectReason: null },
    });
    if (approved.count !== 1) throw new ApplyError("신청 상태가 바뀌었어요.", 409);
    // 에이전시 방식: 위 계정(총판·파트너) 없이 셀러만 만든다. 에이전시는 꼬리표로 따로 붙인다
    let parentUserId: string | null = AGENCY_MODE ? null : opts.parentUserId === undefined ? await parentByCode(tx, app.partnerCode) : opts.parentUserId;
    if (parentUserId) {
      const par = await tx.mallAccountProfile.findUnique({ where: { userId: parentUserId } });
      if (!par || !isUplineType(par.type)) throw new ApplyError("소속(위 계정)은 총판·파트너만 될 수 있어요.");
    }

    if (type === "INFLUENCER") {
      if (!user.sellerProfile)
        await tx.sellerProfile.create({ data: { userId, slug: await uniqueSlug(tx, "inf"), shopName: data.channelName || app.name, isApproved: true } });
      else await tx.sellerProfile.update({ where: { userId }, data: { isApproved: true } });
      await tx.user.update({
        where: { id: userId },
        data: { role: "SELLER", name: app.name, phone: app.phone, ...(data.bankName && data.accountNumber ? { bankName: data.bankName, bankAccount: data.accountNumber, bankHolder: data.accountHolder ?? null } : {}) },
      });
      // 셀러 통합(2026-11-24): 승인되면 같은 아이디로 K 라이브 박스 셀러 기능도 바로 쓴다
      await tx.mallAccountProfile.upsert({
        where: { userId },
        create: { userId, type, parentUserId, kliveboxEnabled: SELLER_NO_APPROVAL },
        update: { type, parentUserId, ...(SELLER_NO_APPROVAL ? { kliveboxEnabled: true, sellerRequestedAt: null } : {}) },
      });
      if (AGENCY_MODE) {
        // 2026-12-08 파트너별 에이전시 코드면 그 파트너 소속까지 함께
        const ag = data.agencyCode ? await resolveAgencyJoinCode(tx, data.agencyCode) : null;
        await setSellerTag(tx, userId, { occupation: typeof data.occupation === "string" && (OCCUPATIONS as readonly string[]).includes(data.occupation) ? data.occupation : "인플루언서", ...(ag ? { agencyId: ag.agency.id, middleAdminId: ag.middleAdminId } : {}) });
      }
    } else {
      // 바이어(브랜드사) — 브랜드 계정
      const brand = {
        brandName: data.brandName || data.companyName || app.name,
        isApproved: true,
        businessRegistrationNo: data.businessNo ?? null,
        representativeName: data.managerName ?? null,
        contactPhone: app.phone,
        contactEmail: app.email ?? null,
        description: data.mainProducts ?? null,
        bankName: data.bankName ?? null,
        accountNumber: data.accountNumber ?? null,
        accountHolder: data.accountHolder ?? null,
      };
      if (!user.brandProfile) await tx.brandProfile.create({ data: { userId, ...brand } });
      else await tx.brandProfile.update({ where: { userId }, data: brand });
      await tx.user.update({ where: { id: userId }, data: { role: "BRAND_ADMIN", name: app.name, phone: app.phone } });
      await tx.mallAccountProfile.upsert({
        where: { userId },
        create: { userId, type, parentUserId, brandBasis: "SUPPLY" },
        update: { type, parentUserId },
      });
    }
    await writeNotifications(tx, [{
      userId, title: "가입 신청 승인", message: `${TYPE_LABEL[type]} 가입 신청이 승인됐어요.`,
      type: "system", linkUrl: type === "INFLUENCER" ? "/seller/mall" : "/brand",
    }]);
    return { ok: true, type };
  });
  // 2026-12-06 셀러(인플루언서) 승인이면 승인 시각 기록(핵심 지표 — 신규 셀러 유입). 실패해도 승인은 그대로
  if (result.type === "INFLUENCER") await markSellerApproved({ userId });
  return result;
}

export async function rejectApplication(adminId: string, userId: string, reason: string) {
  if (!(await accountTablesReady())) throw new ApplyError("가입 승인 표가 아직 DB 에 없습니다.", 503);
  const r = s(reason, 500);
  if (!r) throw new ApplyError("반려 사유를 적어 주세요.");
  await prisma.$transaction(async (tx) => {
    const res = await tx.accountApplication.updateMany({
      where: { userId, status: "PENDING" },
      data: { status: "REJECTED", rejectReason: r, reviewedAt: new Date(), reviewedBy: adminId },
    });
    if (res.count !== 1) throw new ApplyError("승인 대기 중인 신청만 반려할 수 있어요.", 409);
    await writeNotifications(tx, [{
      userId, title: "가입 신청 반려", message: `사유: ${r}`, type: "system", linkUrl: "/mall/apply",
    }]);
  });
  return { ok: true };
}

/** 사이드바 배지용: 승인 대기 건수(가입 신청 + 인플루언서 셀러 신청) */
export async function pendingApplicationCount(): Promise<number> {
  if (!(await accountTablesReady())) return 0;
  try {
    const [a, b] = await Promise.all([
      (prisma as Db).accountApplication.count({ where: { status: "PENDING" } }),
      SELLER_NO_APPROVAL ? Promise.resolve(0) : (prisma as Db).mallAccountProfile.count({ where: { type: "INFLUENCER", sellerRequestedAt: { not: null }, kliveboxEnabled: false } }),
    ]);
    return a + b;
  } catch {
    return 0;
  }
}

/** 인플루언서 → 셀러 신청 */
export async function requestSeller(userId: string) {
  if (!(await accountTablesReady())) throw new ApplyError("가입 승인 표가 아직 DB 에 없습니다.", 503);
  const p = await (prisma as Db).mallAccountProfile.findUnique({ where: { userId } });
  if (!p || p.type !== "INFLUENCER") throw new ApplyError("인플루언서 계정만 셀러 신청을 할 수 있어요.", 403);
  if (p.kliveboxEnabled) throw new ApplyError("이미 셀러로 승인된 계정이에요.", 409);
  if (p.sellerRequestedAt) throw new ApplyError("이미 셀러 신청을 했어요. 승인을 기다려 주세요.", 409);
  await (prisma as Db).mallAccountProfile.update({ where: { userId }, data: { sellerRequestedAt: new Date() } });
  const u = await (prisma as Db).user.findUnique({ where: { id: userId }, select: { name: true } }).catch(() => null);
  await notifyAdmins({ title: "셀러 승인 신청", message: `${u?.name ?? "셀러"}님이 셀러 승인을 신청했어요(몰에서 가입한 셀러).`, type: "system", linkUrl: "/admin/accounts" });
  return { ok: true };
}

/** 셀러 신청 승인·반려 (승인 = 셀러 기능 열림, 같은 아이디) */
export async function reviewSellerRequest(userId: string, approve: boolean) {
  const p = await (prisma as Db).mallAccountProfile.findUnique({ where: { userId } });
  if (!p || p.type !== "INFLUENCER" || !p.sellerRequestedAt) throw new ApplyError("셀러 신청을 찾을 수 없어요.", 404);
  await prisma.$transaction(async (tx) => {
    const changed = await tx.mallAccountProfile.updateMany({
      where: { userId, sellerRequestedAt: p.sellerRequestedAt },
      data: { sellerRequestedAt: null, ...(approve ? { kliveboxEnabled: true } : {}) },
    });
    if (changed.count !== 1) throw new ApplyError("셀러 신청 상태가 바뀌었어요.", 409);
    await writeNotifications(tx, [{
      userId, type: "system", title: approve ? "셀러 활동 승인" : "셀러 활동 신청 반려",
      message: approve ? "K 라이브 박스에서 셀러 기능을 사용할 수 있어요." : "K 라이브 박스 활동 신청이 반려됐어요. 신청 정보를 확인해 주세요.",
      linkUrl: approve ? "/seller" : "/seller/mall",
    }]);
  });
  // 2026-12-06 셀러 기능을 연 시각 = K 라이브 박스 셀러 승인 시각(핵심 지표 — 신규 셀러 유입)
  if (approve) await markKliveboxEnabled(userId);
  return { ok: true };
}
