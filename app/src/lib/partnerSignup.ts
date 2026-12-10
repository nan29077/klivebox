// K 라이브 박스 파트너 직접 가입 신청 · 승인 대기 (2026-11-28)
// - 회원가입 화면에서 "파트너"를 골라 신청 → 최고관리자 승인 → 활동. (최고관리자가 직접 등록하는 기존 방식도 그대로)
// - 신청 때 받는 것: 회사명·담당자·연락처·사업자번호(선택)·이메일·비밀번호. 정산 계좌는 가입 뒤 파트너 › 설정에서.
// - 승인 여부는 기존 칸 middle_admin_profiles.isApproved 를 쓴다(새 DB 칸 없음). 직접 가입은 false 로 시작.
// - 승인 전: 로그인은 되고, 파트너 화면은 '승인 대기' 안내만(설정은 열림). 파트너 코드·상품 등록·셀러 등록·정산 비율 저장은 막는다.
// 서버 전용.
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PARTNER_ENABLED, PARTNER_LABEL } from "@/lib/accountLabels";
import { randomAccountAvatar } from "@/lib/defaults";
import { normalizeOrgOccupation } from "@/lib/orgOccupation";
import { checkBizNumber } from "@/lib/bizNumber";

type Db = any;
const PHONE_RE = /^01[016789][0-9]{7,8}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export class PartnerSignupError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export type PartnerApplyInput = { companyName?: unknown; managerName?: unknown; phone?: unknown; email?: unknown; password?: unknown; bizNumber?: unknown; occupation?: unknown };

/** 파트너 가입 신청 — 승인 전 상태(isApproved=false)로 계정을 만든다 */
export async function applyPartner(raw: PartnerApplyInput, db: Db = prisma) {
  if (!PARTNER_ENABLED) throw new PartnerSignupError("이 사이트에서는 파트너 가입을 받지 않아요.", 404);
  const companyName = s(raw.companyName, 80);
  const managerName = s(raw.managerName, 40);
  const phone = s(raw.phone, 20).replace(/[^0-9]/g, "");
  const email = s(raw.email, 120).toLowerCase();
  const password = typeof raw.password === "string" ? raw.password : "";
  if (!companyName) throw new PartnerSignupError("회사명을 입력해 주세요.");
  if (!managerName) throw new PartnerSignupError("담당자 이름을 입력해 주세요.");
  if (!PHONE_RE.test(phone)) throw new PartnerSignupError("연락처(휴대폰)를 정확히 입력해 주세요. (예: 01012345678)");
  if (!EMAIL_RE.test(email)) throw new PartnerSignupError("이메일 형식을 확인해 주세요.");
  if (password.length < 8) throw new PartnerSignupError("비밀번호는 8자 이상으로 입력해 주세요.");
  // 사업자번호: 에이전시 가입과 같은 규칙(lib/bizNumber)
  const biz = checkBizNumber(raw.bizNumber);
  if (!biz.ok) throw new PartnerSignupError(biz.error);
  const bizNumber = biz.value;
  // 2026-11-28 하는 일(아카데미·MCN·쇼룸·기타 직접 입력) — 필수
  const occupation = normalizeOrgOccupation(raw.occupation);
  if (!occupation) throw new PartnerSignupError(typeof raw.occupation === "string" && raw.occupation.trim().startsWith("기타") ? "기타를 골랐으면 하는 일을 직접 적어 주세요." : "하는 일을 골라 주세요.");
  const exists = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (exists) throw new PartnerSignupError("이미 가입된 이메일이에요. 다른 이메일을 쓰거나 로그인해 주세요.");
  const hashed = await bcrypt.hash(password, 12);
  try {
    return await db.$transaction(async (tx: Db) => {
      const user = await tx.user.create({
        data: {
          name: managerName,
          email,
          password: hashed,
          phone,
          role: "MIDDLE_ADMIN",
          isActive: true,
          avatar: randomAccountAvatar(),
          middleAdminProfile: { create: { name: managerName, contactPhone: phone, companyName, bizNumber, isApproved: false } },
        },
        select: { id: true, middleAdminProfile: { select: { id: true } } },
      });
      const middleAdminId = user.middleAdminProfile?.id ?? null;
      if (middleAdminId) await tx.kliveboxPartnerInfo.create({ data: { middleAdminId, occupation } });
      return { ok: true, userId: user.id, middleAdminId };
    });
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") throw new PartnerSignupError("이미 가입된 이메일이에요.");
    throw e;
  }
}

/** 최고관리자 메뉴 배지용: 승인 대기 파트너 수(쉬는 계정 제외) */
export async function pendingPartnerCount(db: Db = prisma): Promise<number> {
  if (!PARTNER_ENABLED) return 0;
  try {
    return await db.middleAdminProfile.count({ where: { isApproved: false, isActive: true, user: { isActive: true } } });
  } catch {
    return 0;
  }
}

export type PartnerApprovalState = { middleAdminId: string; isApproved: boolean; isActive: boolean; companyName: string | null; name: string; createdAt: Date } | null;

/** 파트너 승인 상태 */
export async function partnerApprovalState(middleAdminId: string | null | undefined, db: Db = prisma): Promise<PartnerApprovalState> {
  if (!middleAdminId) return null;
  const p = await db.middleAdminProfile.findUnique({ where: { id: middleAdminId }, select: { id: true, isApproved: true, isActive: true, companyName: true, name: true, createdAt: true } });
  return p ? { middleAdminId: p.id, isApproved: p.isApproved !== false, isActive: p.isActive !== false, companyName: p.companyName ?? null, name: p.name, createdAt: p.createdAt } : null;
}

/**
 * 승인 전 파트너의 쓰기 요청을 막는다(K 라이브 박스만). 막아야 하면 응답, 괜찮으면 null.
 * 파트너가 아닌 계정·K 라이브 박스에서는 항상 null.
 */
export async function partnerPendingResponse(session: { user?: { role?: string | null; middleAdminId?: string | null } } | null): Promise<NextResponse | null> {
  if (!PARTNER_ENABLED || session?.user?.role !== "MIDDLE_ADMIN") return null;
  const st = await partnerApprovalState(session.user.middleAdminId ?? null);
  if (st && !st.isApproved) {
    return NextResponse.json({ error: `아직 ${PARTNER_LABEL} 승인 전이에요. 최고관리자가 승인하면 쓸 수 있어요. (정산 계좌는 설정에서 미리 넣어 둘 수 있어요)` }, { status: 403 });
  }
  return null;
}

// ── 파트너 '하는 일' (2026-11-28, 표: klivebox_partner_info) ─────────
/** 파트너들의 하는 일(없거나 표가 없으면 빈 값) */
export async function partnerOccupations(middleAdminIds: string[], db: Db = prisma): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  if (!PARTNER_ENABLED || !middleAdminIds.length) return m;
  try {
    const rows = await db.kliveboxPartnerInfo.findMany({ where: { middleAdminId: { in: middleAdminIds } }, select: { middleAdminId: true, occupation: true } });
    for (const r of rows) if (r.occupation) m.set(r.middleAdminId, r.occupation);
  } catch {
    /* 표가 아직 없으면 비워 둔다 */
  }
  return m;
}

/** 파트너 본인이 하는 일 바꾸기 — 올바르지 않으면 오류 */
export async function savePartnerOccupation(middleAdminId: string, raw: unknown, db: Db = prisma): Promise<string> {
  if (!PARTNER_ENABLED) return "";
  const occupation = normalizeOrgOccupation(raw);
  if (!occupation) throw new PartnerSignupError("하는 일을 골라 주세요. 기타를 골랐으면 직접 적어 주세요.");
  await db.kliveboxPartnerInfo.upsert({ where: { middleAdminId }, create: { middleAdminId, occupation }, update: { occupation } });
  return occupation;
}
