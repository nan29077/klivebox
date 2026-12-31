// 파트너 출금 신청 (2026-12-04, K 라이브 박스)
//  - 파트너 정산 = 배분 몫 − 파트너 소속 에이전시 몫 + 파트너가 받는 배송비 (lib/settlement.getRecipientSettlementSummary · partnerOrderShares)
//  - 정산 확정일은 회원별 규칙(lib/settleRule) — 확정 전은 '정산 예정', 확정 후 '출금 가능'.
//  - 출금 신청은 기존 지급 기록 표(middle_manager_settlements)에 '처리 대기(PENDING)'로 남긴다.
//    이 표는 이미 파트너 출금 가능 금액에서 빠지는 지급 기록이라(지급 완료·대기 모두 차감) 새 표가 필요 없다.
//    출금 신청 줄은 memo 앞에 [출금신청] 표시. 최고관리자가 '파트너·에이전시 출금 요청'에서 지급 완료/반려.
//  - 신청 중인 건이 있으면 새로 신청할 수 없다(한 번에 1건).
// 서버 전용.
import { transactionWithRetry } from "@/lib/txRetry";
import { prisma } from "@/lib/prisma";
import { isReadonlyPreview } from "@/lib/hq/readonly";
import { getMiddleSettleDays } from "@/lib/settings";
import { getPlatformFees, getRecipientSettlementSummary, getSupplierPaidAmounts } from "@/lib/settlement";
import { writeAdminNotifications, writeNotifications } from "@/lib/notifications";
import { payoutRequestNotice, payoutResultNotice } from "@/lib/payoutNotifications";

type Db = any;
export const PARTNER_PAYOUT_MARK = "[출금신청]";
export const PARTNER_PAYOUT_MIN = 1000;
const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const maskAcct = (a: string | null | undefined) => (a ? (a.length <= 4 ? a : "*".repeat(Math.max(0, a.length - 4)) + a.slice(-4)) : null);

export class PartnerPayoutError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function partnerPayoutState(middleAdminId: string, db: Db = prisma) {
  const [fees, settleDays] = await Promise.all([getPlatformFees(), getMiddleSettleDays()]);
  const summary = await getRecipientSettlementSummary({ role: "MIDDLE_ADMIN", recipientId: middleAdminId, fees, settleDays });
  const rows = await db.middleManagerSettlement.findMany({ where: { middleAdminId }, orderBy: { createdAt: "desc" }, take: 100 });
  const profile = await db.middleAdminProfile.findUnique({ where: { id: middleAdminId }, select: { bankName: true, accountNumber: true, accountHolder: true } });
  return {
    ruleText: summary.settleRuleText ?? `결제 후 ${summary.businessDays}영업일`,
    ruleOwn: !!summary.settleRuleOwn,
    scheduled: Math.round(summary.scheduledTotal),
    confirmed: Math.round(summary.availableTotal),
    paid: Math.round(summary.reservedAmount),
    inProgress: Math.round(summary.inProgressAmount),
    withdrawable: Math.round(summary.withdrawableAmount),
    deficit: Math.round(summary.carryOverDeficit),
    bank: { bankName: profile?.bankName ?? null, accountMasked: maskAcct(profile?.accountNumber), accountHolder: profile?.accountHolder ?? null },
    history: rows.map((r: any) => ({
      id: r.id,
      label: r.periodLabel,
      amount: n(r.totalAmount),
      status: r.status,
      isRequest: String(r.memo ?? "").startsWith(PARTNER_PAYOUT_MARK),
      memo: String(r.memo ?? "").replace(PARTNER_PAYOUT_MARK, "").trim() || null,
      createdAt: new Date(r.createdAt).toISOString(),
      paidAt: r.paidAt ? new Date(r.paidAt).toISOString() : null,
    })),
  };
}

/** 직접 정산과 파트너 신청이 같은 금액을 예약하지 않도록 지급 이력은 잠금 후 다시 읽는다. */
export async function withPartnerPayoutBalance<T>(middleAdminId: string, db: Db, reserve: (tx: Db, available: number) => Promise<T>): Promise<T> {
  const [fees, settleDays] = await Promise.all([getPlatformFees(), getMiddleSettleDays()]);
  const summary = await getRecipientSettlementSummary({ role: "MIDDLE_ADMIN", recipientId: middleAdminId, fees, settleDays });
  return transactionWithRetry(db, async (tx: Db) => {
    await tx.$queryRaw`SELECT id FROM middle_admin_profiles WHERE id = ${middleAdminId} FOR UPDATE`;
    const paid = await getSupplierPaidAmounts("MIDDLE_ADMIN", middleAdminId, tx);
    return reserve(tx, Math.max(0, summary.availableTotal - paid.reserved - paid.inProgress));
  });
}

export async function requestPartnerPayout(middleAdminId: string, raw: { amount?: unknown }, db: Db = prisma) {
  if (isReadonlyPreview()) throw new PartnerPayoutError("지금은 '읽기 전용 미리보기'라 저장되지 않아요.", 409);
  return withPartnerPayoutBalance(middleAdminId, db, async (tx, available) => {
    const profile = await tx.middleAdminProfile.findUnique({ where: { id: middleAdminId }, select: { name: true, bankName: true, accountNumber: true, accountHolder: true, isActive: true } });
    if (!profile || !profile.isActive) throw new PartnerPayoutError("파트너 계정을 확인해 주세요.", 403);
    if (!profile.bankName || !profile.accountNumber || !profile.accountHolder) throw new PartnerPayoutError("설정에서 정산 받을 계좌(은행·계좌번호·예금주)를 먼저 넣어 주세요.");
    const want = raw.amount === undefined || raw.amount === null || raw.amount === "" ? available : Math.floor(Number(raw.amount));
    if (!Number.isFinite(want) || want <= 0) throw new PartnerPayoutError("출금할 금액을 확인해 주세요.");
    if (want < PARTNER_PAYOUT_MIN) throw new PartnerPayoutError(`${PARTNER_PAYOUT_MIN.toLocaleString("ko-KR")}원 이상부터 출금할 수 있어요.`);
    if (want > available) throw new PartnerPayoutError(`출금 가능 금액(${available.toLocaleString("ko-KR")}원)을 넘었어요.`);
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const pending = await tx.middleManagerSettlement.findFirst({ where: { middleAdminId, status: { in: ["PENDING", "APPROVED", "CALCULATED"] }, memo: { startsWith: PARTNER_PAYOUT_MARK } }, select: { id: true } });
    if (pending) throw new PartnerPayoutError("처리 중인 출금 신청이 있어요. 지급된 뒤 다시 신청해 주세요.", 409);
    const row = await tx.middleManagerSettlement.create({
      data: {
        middleAdminId,
        periodLabel: `출금 신청 ${today}`,
        totalAmount: want,
        status: "PENDING",
        payoutBank: { bankName: profile.bankName, accountNumber: profile.accountNumber, accountHolder: profile.accountHolder },
        memo: `${PARTNER_PAYOUT_MARK} ${profile.bankName} ${maskAcct(profile.accountNumber)} ${profile.accountHolder}`,
      },
    });
    await writeAdminNotifications(tx, payoutRequestNotice("partner", row.id, profile.name, want));
    return { ok: true, id: row.id, amount: want };
  });
}

/** 최고관리자: 파트너 출금 신청 목록 */
export async function listPartnerPayoutRequests(status: "REQUESTED" | "ALL" = "ALL", db: Db = prisma) {
  const rows = await db.middleManagerSettlement.findMany({
    where: { memo: { startsWith: PARTNER_PAYOUT_MARK }, ...(status === "REQUESTED" ? { status: { in: ["PENDING", "APPROVED", "CALCULATED"] } } : {}) },
    orderBy: { createdAt: "desc" },
    take: 300,
    include: { middleAdmin: { select: { name: true } } },
  });
  return rows.map((r: any) => ({
    id: r.id,
    middleAdminId: r.middleAdminId,
    partnerName: r.middleAdmin?.name ?? "",
    amount: n(r.totalAmount),
    status: r.status === "PAID" ? "PAID" : r.status === "REJECTED" ? "REJECTED" : "REQUESTED",
    bankName: r.payoutBank?.bankName ?? null,
    accountNumber: r.payoutBank?.accountNumber ?? null,
    accountHolder: r.payoutBank?.accountHolder ?? null,
    legacyBank: r.payoutBank ? null : String(r.memo ?? "").slice(PARTNER_PAYOUT_MARK.length).split(" | 반려: ")[0].trim(),
    requestedAt: new Date(r.createdAt).toISOString(),
    processedAt: r.paidAt ? new Date(r.paidAt).toISOString() : r.status === "REJECTED" ? new Date(r.updatedAt).toISOString() : null,
    rejectReason: r.status === "REJECTED" ? String(r.memo ?? "").split(" | 반려: ")[1] ?? null : null,
  }));
}

/** 최고관리자: 지급 완료 / 반려 (반려하면 출금 가능 금액으로 돌아간다) */
export async function decidePartnerPayout(raw: { id?: unknown; action?: unknown; reason?: unknown }, db: Db = prisma) {
  if (isReadonlyPreview()) throw new PartnerPayoutError("지금은 '읽기 전용 미리보기'라 저장되지 않아요.", 409);
  const id = typeof raw.id === "string" ? raw.id : "";
  const action = raw.action === "PAID" ? "PAID" : raw.action === "REJECTED" ? "REJECTED" : null;
  if (!id || !action) throw new PartnerPayoutError("요청이 올바르지 않아요.");
  const reason = typeof raw.reason === "string" ? raw.reason.trim().slice(0, 300) : "";
  if (action === "REJECTED" && !reason) throw new PartnerPayoutError("반려 사유를 입력해 주세요.");
  return transactionWithRetry(db, async (tx: Db) => {
    const row = await tx.middleManagerSettlement.findUnique({ where: { id }, include: { middleAdmin: { select: { userId: true } } } });
    if (!row || !String(row.memo ?? "").startsWith(PARTNER_PAYOUT_MARK)) throw new PartnerPayoutError("출금 신청을 찾을 수 없어요.", 404);
    const r = await tx.middleManagerSettlement.updateMany({
      where: { id, status: { in: ["PENDING", "APPROVED", "CALCULATED"] } },
      data: action === "PAID" ? { status: "PAID", paidAt: new Date() } : { status: "REJECTED", memo: `${row.memo} | 반려: ${reason}` },
    });
    if (r.count !== 1) throw new PartnerPayoutError("이미 처리된 신청이에요.", 409);
    if (row.middleAdmin?.userId) {
      await writeNotifications(tx, [payoutResultNotice("partner", { id, amount: row.totalAmount }, row.middleAdmin.userId, action, { reason })]);
    }
    return { ok: true };
  });
}
