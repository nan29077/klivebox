// 셀러 출금요청 ↔ 쿠콘 입금이체 연동 공용 로직 (서버 전용)
// 지급완료(PAID) 전이와 이체 실행/기록은 여러 라우트(정산관리 지급, 입금이체 결과조회)에서
// 함께 쓰이므로 반드시 이 모듈을 거친다 — 사본이 갈라지면 이중 지급으로 이어진다.
import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";
import { payoutResultNotice } from "@/lib/payoutNotifications";
import {
  CooconConfig,
  requestDepositTransfer,
  isUnknownResult,
  CooconTimeoutError,
  CooconResponse,
} from "@/lib/cooconpg";

// 호출부가 findUnique로 가져온 PayoutRequest 레코드에서 쓰는 최소 필드
export interface PayoutLike {
  id: string;
  sellerId: string;
  amount: unknown; // Decimal
  netAmount: unknown; // Decimal
  actualPayoutAmount: unknown; // Decimal
}

// 이체 금액: 수수료·원천징수 차감 후 실입금액. 구 데이터(actualPayoutAmount=0)는 netAmount 폴백.
export function getPayoutTransferAmount(payout: PayoutLike): number {
  return Math.floor(
    Number(payout.actualPayoutAmount) > 0
      ? Number(payout.actualPayoutAmount)
      : Number(payout.netAmount),
  );
}

// 출금건을 PAID로 전이(CAS)하고 셀러에게 지급완료 알림을 보낸다. 전이됐으면 true.
// "실제 이체 성공이 확인된 뒤" 또는 관리자의 명시적 수동 지급완료에서만 호출할 것.
// allowRejected: 이체 성공이 실제로 확인된 경로에서만 true로 줄 것 —
// 이체 결과 대기 중 반려됐더라도 돈이 이미 나갔다면 PAID가 사실에 맞는 상태다.
// 이때 반려 사유(note)는 정정 문구로 교체해 "지급완료 배지 + 반려사유"가 뒤섞여 보이지 않게 한다.
// (수동 지급완료는 이체 성공 근거가 없으므로 REJECTED를 되돌리면 안 된다 → false)
export async function markPayoutPaid(
  payout: PayoutLike,
  opts: { allowRejected: boolean },
): Promise<boolean> {
  const now = new Date();
  let result = await prisma.payoutRequest.updateMany({
    where: { id: payout.id, status: { in: ["REQUESTED", "APPROVED"] } },
    data: { status: "PAID", processedAt: now },
  });
  if (result.count === 0 && opts.allowRejected) {
    result = await prisma.payoutRequest.updateMany({
      where: { id: payout.id, status: "REJECTED" },
      data: {
        status: "PAID",
        processedAt: now,
        note: "반려 처리되었으나 기존 이체의 성공이 확인되어 지급완료로 정정되었습니다.",
      },
    });
  }
  if (result.count === 0) return false;

  const seller = await prisma.sellerProfile.findUnique({
    where: { id: payout.sellerId },
    select: { userId: true },
  }).catch((error) => {
    console.error("[payoutTransfer] 지급 알림 수신자 조회 실패:", error);
    return null;
  });
  if (seller) {
    await createNotification(payoutResultNotice("seller", payout, seller.userId, "PAID", { paidAmount: getPayoutTransferAmount(payout) }));
  }
  return true;
}

// executeTransferAndRecord가 다루는 DepositTransfer 행의 최소 필드
export interface TransferLogLike {
  id: string;
  trscSeqNo: string;
  rcvBnkCd: string;
  rcvAcctNo: string;
  amount: unknown; // Decimal
  wdrwAcctNm: string | null;
  rcvAcctNm: string | null;
}

export interface TransferOutcome {
  status: "SUCCESS" | "UNKNOWN" | "FAILED";
  respCd: string | null;
  respMsg: string | null;
  balAmt: string | null;
  rcvAcctNm: string | null;
  // 호출 자체가 실패(타임아웃/통신 오류)해 응답을 받지 못한 경우 true — 항상 UNKNOWN과 함께
  transportError: boolean;
}

// 입금이체(6120)를 호출하고 결과를 DepositTransfer 행에 기록한다.
// - try는 쿠콘 호출만 감싼다: 성공 응답을 받은 뒤의 DB 기록 실패가
//   확정된 SUCCESS를 UNKNOWN으로 덮어쓰는 일이 없어야 한다 (기록 실패는 그대로 throw).
// - 타임아웃/통신 오류/미확정 응답(001·9980)은 UNKNOWN — 반드시 결과조회(6170) 대상.
export async function executeTransferAndRecord(
  cfg: CooconConfig,
  log: TransferLogLike,
): Promise<TransferOutcome> {
  let res: CooconResponse | null = null;
  let transportMsg: string | null = null;
  try {
    res = await requestDepositTransfer(cfg, {
      trscSeqNo: log.trscSeqNo,
      rcvBnkCd: log.rcvBnkCd,
      rcvAcctNo: log.rcvAcctNo,
      amount: Math.floor(Number(log.amount)),
      wdrwAcctNm: log.wdrwAcctNm || undefined,
    });
  } catch (e: any) {
    transportMsg = e instanceof CooconTimeoutError ? "응답 시간 초과" : e?.message || "통신 오류";
  }

  if (!res) {
    // 이체가 실행됐을 수 있으므로 UNKNOWN으로 기록
    await prisma.depositTransfer.update({
      where: { id: log.id },
      data: { status: "UNKNOWN", respMsg: transportMsg },
    });
    return {
      status: "UNKNOWN",
      respCd: null,
      respMsg: transportMsg,
      balAmt: null,
      rcvAcctNm: log.rcvAcctNm ?? null,
      transportError: true,
    };
  }

  const success = res.RESP_CD === "0000";
  const status = success ? "SUCCESS" : isUnknownResult(res.RESP_CD) ? "UNKNOWN" : "FAILED";
  const rcvAcctNm = res.RCV_ACCT_NM || log.rcvAcctNm || null;
  await prisma.depositTransfer.update({
    where: { id: log.id },
    data: {
      status,
      respCd: res.RESP_CD ?? null,
      respMsg: res.RESP_MSG ?? null,
      balAmt: res.BAL_AMT ?? null,
      rcvAcctNm,
    },
  });
  return {
    status,
    respCd: res.RESP_CD ?? null,
    respMsg: res.RESP_MSG ?? null,
    balAmt: res.BAL_AMT ?? null,
    rcvAcctNm,
    transportError: false,
  };
}
