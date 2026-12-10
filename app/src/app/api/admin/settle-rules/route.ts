// 최고관리자 › 정산·출금 › 정산 확정일
// GET → 종류별 기본값(일괄) + 셀러·파트너·에이전시 목록(개별 값 포함)
// POST { kind: "default", target, rule } → 일괄 적용(종류별 기본값. 개별 값은 그대로 우선)
// POST { kind: "own", target, targetId, rule | null } → 개별 값 저장 / 지우기(null)
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnRules, getSettleDefaults, saveOwnRules, saveSettleDefault, MAX_SETTLE_RULE_SELECTION, SETTLE_TARGETS, type SettleTarget } from "@/lib/settleRule";
import { adminFail, AdminApiError, requireSuperAdmin } from "../_super";

export const dynamic = "force-dynamic";
const db = prisma as any;

export async function GET() {
  try {
    await requireSuperAdmin();
    const [defaults, sellers, partners, agencies] = await Promise.all([
      getSettleDefaults(),
      db.sellerProfile.findMany({
        where: { user: { role: "SELLER" } },
        select: { id: true, shopName: true, isApproved: true, middleAdminId: true, user: { select: { name: true, email: true, isActive: true } } },
        orderBy: { createdAt: "desc" },
        take: 3000,
      }),
      db.middleAdminProfile.findMany({ select: { id: true, name: true, isActive: true, isApproved: true, user: { select: { email: true } } }, orderBy: { createdAt: "desc" }, take: 1000 }),
      db.mallAgency ? db.mallAgency.findMany({ select: { id: true, name: true, code: true, isActive: true }, orderBy: { createdAt: "desc" }, take: 1000 }).catch(() => []) : [],
    ]);
    // 2026-12-08 여러 파트너 소속 에이전시는 파트너 이름을 이어서
    const pname = new Map<string, string>(partners.map((p: any) => [p.id, p.name]));
    const { partnerAgencyNames } = await import("@/lib/agency");
    const paOf = await partnerAgencyNames(db, agencies.map((a: any) => a.id));
    const [sr, pr, ar] = await Promise.all([
      getOwnRules("SELLER", sellers.map((x: any) => x.id)),
      getOwnRules("PARTNER", partners.map((x: any) => x.id)),
      getOwnRules("AGENCY", agencies.map((x: any) => x.id)),
    ]);
    const tableReady = !!db.kliveboxSettleRule && (await db.kliveboxSettleRule.findFirst({ select: { targetId: true } }).then(() => true).catch(() => false));
    return NextResponse.json({
      tableReady,
      defaults,
      members: {
        SELLER: sellers.map((x: any) => ({ id: x.id, name: x.shopName || x.user?.name || "-", sub: [x.user?.name, x.user?.email].filter(Boolean).join(" · "), active: !!x.isApproved && x.user?.isActive !== false, group: x.middleAdminId ? `파트너 ${pname.get(x.middleAdminId) ?? ""}`.trim() : "K 라이브 박스 직속", rule: sr.get(x.id) ?? null })),
        PARTNER: partners.map((x: any) => ({ id: x.id, name: x.name, sub: x.user?.email ?? "", active: !!x.isActive && !!x.isApproved, group: "", rule: pr.get(x.id) ?? null })),
        AGENCY: agencies.map((x: any) => ({ id: x.id, name: x.name, sub: x.code, active: !!x.isActive, group: paOf.has(x.id) ? `파트너 소속 · ${paOf.get(x.id)}` : "일반 에이전시", rule: ar.get(x.id) ?? null })),
      },
    });
  } catch (e) {
    return adminFail(e, "settle-rules");
  }
}

export async function POST(req: NextRequest) {
  try {
    const adminId = await requireSuperAdmin();
    const body = await req.json().catch(() => ({}));
    const target = body?.target as SettleTarget;
    if (!SETTLE_TARGETS.includes(target)) throw new AdminApiError("정산 대상을 확인해 주세요.");
    if (body?.kind === "default") {
      const rule = await saveSettleDefault(target, body.rule);
      return NextResponse.json({ ok: true, rule });
    }
    if (body?.kind === "own") {
      const submittedIds: unknown[] = Array.isArray(body.targetIds) ? body.targetIds : [body.targetId];
      const ids = [...new Set(submittedIds.filter((id): id is string => typeof id === "string" && !!id.trim()))];
      if (!ids.length) throw new AdminApiError("회원을 골라 주세요.");
      if (ids.length > MAX_SETTLE_RULE_SELECTION) throw new AdminApiError(`한 번에 최대 ${MAX_SETTLE_RULE_SELECTION}명까지 적용할 수 있어요.`);
      await saveOwnRules(target, ids, body.rule, adminId);
      return NextResponse.json({ ok: true, count: ids.length });
    }
    throw new AdminApiError("요청이 올바르지 않아요.");
  } catch (e) {
    return adminFail(e, "settle-rules");
  }
}
