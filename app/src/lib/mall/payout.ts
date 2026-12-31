// 폐쇄몰 셀러 출금 (2026-11-25)
// 크루(구매자)는 할인만 받고 출금 기능이 없다. 셀러는 크루 구매로 쌓인 적립금(CAPTAIN_COMMISSION)을
// '출금 가능 포인트'로 보고, 출금 신청 → 최고관리자 승인 → 지급(또는 반려)한다.
//
// 출금 가능 = 확정 적립(구매 확정, 취소되지 않음) − 예전 '정산 처리'로 이미 보낸 금액(순액) − 출금 신청 중·승인·지급 금액
//  · 이미 출금한 뒤 반품되면 그 적립이 '취소'로 바뀌어 확정 적립에서 빠지므로, 다음 출금 가능 금액에서 자동으로 차감된다.
//  · 결과가 마이너스면 0으로 보여 주고(차감 예정 금액은 따로 표시), 다음 적립으로 메운다.
// 수수료·원천징수는 K 라이브 박스 셀러 출금과 같은 규칙(lib/payout.ts calcPayoutBreakdown, 설정 payoutFeeRate)을 쓴다.
import { transactionWithRetry } from "@/lib/txRetry";
import { prisma } from "@/lib/prisma";
import { calcPayoutBreakdown } from "@/lib/payout";
import { getPayoutFeeRate } from "@/lib/settings";
import { MALL_NAME } from "@/lib/accountLabels";
import { MallError } from "@/lib/mall/core";
import { writeAdminNotifications, writeNotifications } from "@/lib/notifications";
import { payoutRequestNotice, payoutResultNotice } from "@/lib/payoutNotifications";

type Db = any;
const n = (v: unknown) => Number(v ?? 0) || 0;
const won = (v: number) => Math.round(v).toLocaleString("ko-KR");
export const MALL_PAYOUT_ACTIVE = ["REQUESTED", "APPROVED", "PAID"] as const;
export type MallPayoutStatus = "REQUESTED" | "APPROVED" | "PAID" | "REJECTED";

let readyCache: { at: number; ok: boolean } | null = null;
/** 출금 표가 DB 에 있는지(SQL 실행 전이면 출금 화면을 '준비 중'으로 보여 준다) */
export async function mallPayoutReady(): Promise<boolean> {
  const now = Date.now();
  if (readyCache && now - readyCache.at < 60_000) return readyCache.ok;
  let ok = false;
  if ((prisma as Db).mallPayoutRequest) {
    try {
      const rows: Array<{ c: bigint | number }> = await prisma.$queryRawUnsafe(
        "SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'mall_payout_requests'",
      );
      ok = Number(rows?.[0]?.c ?? 0) === 1;
    } catch {
      try {
        await (prisma as Db).mallPayoutRequest.findFirst();
        ok = true;
      } catch {
        ok = false;
      }
    }
  }
  readyCache = { at: now, ok };
  return ok;
}

export type MallSellerBalance = {
  pending: number; // 적립 예정(구매 확정 전)
  earned: number; // 확정 적립 누적(취소분 제외)
  legacyPaid: number; // 예전 '정산 처리'로 보낸 순액
  reserved: number; // 출금 신청 중·승인(아직 지급 전)
  paid: number; // 출금 지급 완료 누적
  raw: number; // 출금 가능(마이너스 가능)
  withdrawable: number; // 출금 가능(0 이상)
  deficit: number; // 다음 적립에서 차감될 금액(반품 등)
};

/** 숫자 계산만(점검용 순수 함수) */
export function balanceFrom(x: { pending: number; earned: number; legacySettled: number; legacyClawed: number; reserved: number; paid: number }): MallSellerBalance {
  const legacyPaid = Math.max(0, x.legacySettled - x.legacyClawed);
  const raw = Math.round(x.earned - legacyPaid - x.reserved - x.paid);
  return {
    pending: Math.round(x.pending),
    earned: Math.round(x.earned),
    legacyPaid: Math.round(legacyPaid),
    reserved: Math.round(x.reserved),
    paid: Math.round(x.paid),
    raw,
    withdrawable: Math.max(0, raw),
    deficit: raw < 0 ? -raw : 0,
  };
}

export async function mallSellerBalance(db: Db, sellerId: string): Promise<MallSellerBalance> {
  const base = { sellerId, type: "CAPTAIN_COMMISSION" as const };
  const sum = async (where: object) => n((await db.mallReward.aggregate({ where: { ...base, ...where }, _sum: { amount: true } }))._sum.amount);
  const [pending, earned, legacySettled, legacyClawed, partial] = await Promise.all([
    sum({ status: "PENDING" }),
    sum({ status: "CONFIRMED" }),
    sum({ settledAt: { not: null } }),
    sum({ clawbackAt: { not: null } }),
    db.mallReward.aggregate({ where: { ...base, status: "CANCELLED", settledAt: { not: null }, clawbackAt: null }, _sum: { recoveredAmount: true } }),
  ]);
  let reserved = 0, paid = 0;
  if (await mallPayoutReady()) {
    const g = await db.mallPayoutRequest.groupBy({ by: ["status"], where: { sellerId, status: { in: [...MALL_PAYOUT_ACTIVE] } }, _sum: { amount: true } });
    for (const r of g) {
      if (r.status === "PAID") paid += n(r._sum.amount);
      else reserved += n(r._sum.amount);
    }
  }
  return balanceFrom({ pending, earned, legacySettled, legacyClawed: legacyClawed + n(partial._sum.recoveredAmount), reserved, paid });
}

export type MallPayoutInput = {
  amount?: unknown;
  bankName?: unknown;
  accountNumber?: unknown;
  accountHolder?: unknown;
  bizNumber?: unknown;
  companyName?: unknown;
  agreedDisclaimer?: unknown;
};
const str = (v: unknown, max = 100) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** 셀러 출금 신청. 셀러 행을 잠가 동시에 두 번 눌러도 출금 가능 금액을 넘지 않게 한다. */
export async function requestMallPayout(user: { id: string }, input: MallPayoutInput) {
  if (!(await mallPayoutReady())) throw new MallError("출금 기능을 준비 중이에요. 잠시 후 다시 시도해 주세요.", 503);
  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: user.id },
    select: { id: true, shopName: true, businessType: true, isBusinessOperator: true },
  });
  if (!seller) throw new MallError("셀러 정보를 찾을 수 없습니다.", 404);
  // 사업자 여부는 셀러 프로필로만 정한다(화면 값은 믿지 않음 — 원천징수 회피 방지)
  const isBusiness = Boolean(seller.isBusinessOperator || seller.businessType === "business");
  const bankName = str(input.bankName, 40), accountNumber = str(input.accountNumber, 40).replace(/[^0-9-]/g, ""), accountHolder = str(input.accountHolder, 40);
  const bizNumber = str(input.bizNumber, 20), companyName = str(input.companyName, 100);
  if (!bankName || !accountNumber || !accountHolder) throw new MallError("입금받을 은행·계좌번호·예금주를 입력해 주세요.");
  if (isBusiness && (!bizNumber || !companyName)) throw new MallError("사업자 셀러는 사업자등록번호와 상호를 입력해 주세요.");
  if (!isBusiness && input.agreedDisclaimer !== true) throw new MallError("개인 셀러 원천징수(3.3%) 안내에 동의해 주세요.");
  const amount = Math.floor(Number(input.amount));
  if (!Number.isFinite(amount) || amount < 1) throw new MallError("출금할 금액을 입력해 주세요.");
  const feeRate = await getPayoutFeeRate();
  const br = calcPayoutBreakdown(amount, feeRate, isBusiness);
  if (br.actualPayoutAmount <= 0) throw new MallError("수수료·세금을 빼면 받을 금액이 없어요. 금액을 늘려 주세요.");
  return transactionWithRetry(prisma, async (tx) => {
    await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${seller.id} FOR UPDATE`;
    const bal = await mallSellerBalance(tx, seller.id);
    if (amount > bal.withdrawable) throw new MallError(`출금 가능 금액(${won(bal.withdrawable)}원)을 넘었어요.`);
    const created = await (tx as Db).mallPayoutRequest.create({
      data: {
        sellerId: seller.id,
        userId: user.id,
        channel: "MALL",
        mallName: MALL_NAME,
        amount,
        commissionRate: feeRate,
        commissionAmount: br.commissionAmount,
        withholdingTaxAmount: br.withholdingTaxAmount,
        actualPayoutAmount: br.actualPayoutAmount,
        status: "REQUESTED",
        isBusiness,
        // 개인 셀러의 주민등록번호 등은 저장하지 않는다(사업자번호만 보관)
        bizNumber: isBusiness ? bizNumber : null,
        companyName: isBusiness ? companyName : null,
        bankName,
        accountNumber,
        accountHolder,
      },
    });
    await writeAdminNotifications(tx, payoutRequestNotice("mall", created.id, seller.shopName, amount));
    return created;
  });
}

const NEXT: Record<string, MallPayoutStatus[]> = {
  approve: ["REQUESTED"],
  pay: ["REQUESTED", "APPROVED"],
  reject: ["REQUESTED", "APPROVED"],
};
const TO = { approve: "APPROVED", pay: "PAID", reject: "REJECTED" } as const;

/** 최고관리자 처리: 승인 / 지급 완료(이체 후 표시) / 반려(사유 필수) */
export async function processMallPayout(adminId: string, id: string, action: string, note?: string | null) {
  if (!(await mallPayoutReady())) throw new MallError("출금 표가 아직 없어요(SQL 실행 필요).", 503);
  if (!Object.hasOwn(NEXT, action) && action !== "check") throw new MallError("알 수 없는 처리입니다.");
  const reason = (note ?? "").trim().slice(0, 500);
  if (action === "reject" && !reason) throw new MallError("반려 사유를 입력해 주세요.");
  const p = await (prisma as Db).mallPayoutRequest.findUnique({ where: { id } });
  if (!p) throw new MallError("출금 신청을 찾을 수 없습니다.", 404);
  const status = TO[action as keyof typeof TO];
  await transactionWithRetry(prisma, async (tx) => {
    await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${p.sellerId} FOR UPDATE`;
    const requests = (tx as Db).mallPayoutRequest;
    const current = await requests.findUnique({ where: { id } });
    const allowed = action === "check" ? NEXT.pay : NEXT[action];
    if (!current || !allowed.includes(current.status)) throw new MallError("이미 처리됐거나 상태가 바뀐 신청이에요.", 409);
    if (action !== "reject") {
      const balance = await mallSellerBalance(tx, p.sellerId);
      if (balance.deficit > 0) throw new MallError(`반품 등으로 예약된 출금액보다 확정 잔액이 ${won(balance.deficit)}원 부족해요. 이체 전에 신청을 다시 확인해 주세요.`, 409);
    }
    if (status) {
      const result = await requests.updateMany({
        where: { id, status: current.status },
        data: { status, processedAt: new Date(), processedBy: adminId, ...(reason ? { note: reason } : {}) },
      });
      if (result.count !== 1) throw new MallError("신청 상태가 바뀌었어요. 새로고침해 주세요.", 409);
      await writeNotifications(tx, [payoutResultNotice("mall", current, current.userId, status, { reason, paidAmount: n(current.actualPayoutAmount) })]);
    }
  });
  return status ? { ok: true, status } : { ok: true };
}

export function serializeMallPayout(p: any) {
  return {
    id: p.id,
    sellerId: p.sellerId,
    mallName: p.mallName,
    amount: n(p.amount),
    commissionRate: n(p.commissionRate),
    commissionAmount: n(p.commissionAmount),
    withholdingTaxAmount: n(p.withholdingTaxAmount),
    actualPayoutAmount: n(p.actualPayoutAmount),
    status: p.status as MallPayoutStatus,
    isBusiness: Boolean(p.isBusiness),
    bizNumber: p.bizNumber ?? null,
    companyName: p.companyName ?? null,
    bankName: p.bankName ?? null,
    accountNumber: p.accountNumber ?? null,
    accountHolder: p.accountHolder ?? null,
    note: p.note ?? null,
    requestedAt: new Date(p.requestedAt).toISOString(),
    processedAt: p.processedAt ? new Date(p.processedAt).toISOString() : null,
  };
}
