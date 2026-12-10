import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSellerSettlementSummary, getPlatformFees } from "@/lib/settlement";
import { payoutCoverage } from "@/lib/cancelSettlementImpact";
import { writeNotifications } from "@/lib/notifications";
import { payoutResultNotice } from "@/lib/payoutNotifications";
import {
  getCooconConfig,
  ensureCooconConfigured,
  inquireAccountHolder,
  genTrscSeqNo,
  todayYYYYMMDD,
  MAX_TRANSFER_AMOUNT,
  CooconConfig,
} from "@/lib/cooconpg";
import { resolveBankCode, bankName } from "@/lib/bankCodes";
import {
  getPayoutTransferAmount,
  markPayoutPaid,
  executeTransferAndRecord,
} from "@/lib/payoutTransfer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 상태 전이 규칙 — 허용된 현재 상태에서만 각 액션 실행 가능.
// 특히 PAID(지급완료) 건은 어떤 상태로도 되돌릴 수 없다.
// (PAID→REJECTED 를 허용하면 이미 송금된 금액이 출금 가능 금액으로 되살아난다 — docs/SETTLEMENT_ISSUES.md #2)
const ALLOWED_FROM: Record<string, string[]> = {
  approve: ["REQUESTED"],
  pay: ["REQUESTED", "APPROVED"],
  reject: ["REQUESTED", "APPROVED"],
};

// 이체 결과가 확정되지 않았거나 이미 성공한 상태 — 이 상태의 이체가 걸려 있으면
// 반려/재이체/수동완료 어느 것도 함부로 진행하면 안 된다.
const OPEN_TRANSFER_STATUSES = ["REQUESTED", "SUCCESS", "UNKNOWN", "PROCESSING"] as const;

// 최고관리자: 셀러 출금요청 처리 (승인 / 지급완료 / 반려)
//
// 지급완료(pay)는 step 파라미터가 필수:
// - step: "verify"  — 예금주명 조회(6110)로 계좌 확인 후 이체 정보 반환 (상태 변경 없음)
// - step: "execute" — 예금주 재확인 후 입금이체(6120) 실행, 이체 성공 시에만 PAID 전이
// - step: "manual"  — 이체 없이 상태만 PAID로 표시 (수동이체(지급대행 확인) 메뉴로 직접 송금한 건의 사후 정리용)
export async function POST(req: NextRequest) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const { payoutId, action, note, step, confirmMismatch } = body ?? {};
  if (!payoutId || !["approve", "pay", "reject"].includes(action)) {
    return NextResponse.json({ error: "요청이 올바르지 않습니다." }, { status: 400 });
  }

  // pay는 step을 명시해야 한다 — step 누락/오타가 "이체 없이 PAID 표시"로
  // 조용히 흘러가면 셀러는 돈을 못 받았는데 지급완료 알림을 받게 된다.
  if (action === "pay" && !["verify", "execute", "manual"].includes(step)) {
    return NextResponse.json(
      { error: "지급 처리 방식(step)이 올바르지 않습니다. 화면을 새로고침한 뒤 다시 시도해 주세요." },
      { status: 400 },
    );
  }

  // 반려 사유는 필수 — 셀러가 왜 반려됐는지 알 수 없으면 재신청 자체가 불가능하다.
  const rejectReason = typeof note === "string" ? note.trim().slice(0, 500) : "";
  if (action === "reject" && !rejectReason) {
    return NextResponse.json({ error: "반려 사유를 입력해 주세요." }, { status: 400 });
  }

  const payout = await prisma.payoutRequest.findUnique({ where: { id: payoutId } });
  if (!payout) return NextResponse.json({ error: "출금요청을 찾을 수 없습니다." }, { status: 404 });

  const allowedFrom = ALLOWED_FROM[action];
  if (!allowedFrom.includes(payout.status)) {
    return NextResponse.json(
      { error: `현재 상태(${payout.status})에서는 처리할 수 없습니다.` },
      { status: 409 },
    );
  }

  // 반려 가드 — 이 출금건에 연동된 이체가 성공했거나 결과 미확정이면 반려 불가.
  // 반려하면 잔액이 복원되어 셀러가 다시 출금 신청할 수 있는데, 기존 이체가
  // 실제로 실행됐다면 같은 돈이 두 번 나가는 이중 지급이 된다.
  if (action === "reject") {
    const linked = await prisma.depositTransfer.findFirst({
      where: { payoutRequestId: payout.id, status: { in: OPEN_TRANSFER_STATUSES as any } },
    });
    if (linked) {
      return NextResponse.json(
        {
          error:
            linked.status === "SUCCESS"
              ? "이 출금건은 이미 이체가 완료되어 반려할 수 없습니다. [이체 후 지급완료]를 눌러 지급완료로 정리해 주세요."
              : "이 출금건의 이체 결과가 아직 확정되지 않아 반려할 수 없습니다. 수동이체(지급대행 확인) 메뉴의 이체 내역에서 [결과조회]로 결과를 확정한 뒤 처리해 주세요.",
        },
        { status: 409 },
      );
    }
  }

  if (action === "pay") {
    // 지급 직전 가용 잔액 재검증 — 출금 신청 이후 주문 취소/환불로 정산액이
    // 줄었을 수 있으므로, 이 출금을 지급해도 되는지 확인한다.
    // 확정 정산액이 모자라면 그 부족분은 '정산 예정 금액'에서 먼저 차감하고 지급한다(2026-11-16 결정).
    // 정산 예정 금액까지 합쳐도 모자랄 때만 막는다. (계산: lib/cancelSettlementImpact.ts payoutCoverage)
    const fees = await getPlatformFees();
    const summary = await getSellerSettlementSummary(payout.sellerId, fees);
    // 이 출금 건 자체는 진행중(inProgress)에 포함되어 있으므로 계산에서 제외한다 (REQUESTED/APPROVED 만 여기 도달)
    const cover = payoutCoverage(summary, Number(payout.amount), true);
    if (!cover.ok) {
      return NextResponse.json(
        {
          error: `지급 시 가용 잔액이 부족합니다. (출금액 ${Number(payout.amount).toLocaleString()}원 > 확정 잔액 ${Math.max(0, cover.availableRoom).toLocaleString()}원 + 정산 예정 ${Math.max(0, summary.scheduledTotal).toLocaleString()}원 — 신청 후 주문 취소 등으로 정산액이 감소했을 수 있습니다. 출금 요청을 반려하고 셀러에게 재신청을 안내해 주세요.)`,
        },
        { status: 409 },
      );
    }

    if (step === "verify" || step === "execute") {
      const res = await handleAutoPay(payout, step, session.user.id ?? null, confirmMismatch === true);
      // 예금주 확인(verify) 응답에 '정산 예정 선차감' 금액을 실어 화면 확인창에서 안내한다.
      if (step === "verify" && cover.fromScheduled > 0 && res.status === 200) {
        const data = await res.json().catch(() => null);
        if (data && typeof data === "object") {
          return NextResponse.json({ ...data, scheduledAdvance: cover.fromScheduled });
        }
      }
      return res;
    }

    // step === "manual": 이체 없이 상태만 지급완료로 표시.
    // 단, 이 출금건에 연동된 이체가 결과 미확정 상태로 남아 있으면 막는다 —
    // 결과조회로 성공이 확정되면 자동으로 PAID가 되고, 수동으로 덮으면 이중 지급 여부를 놓친다.
    const openTransfer = await prisma.depositTransfer.findFirst({
      where: {
        payoutRequestId: payout.id,
        status: { in: ["REQUESTED", "UNKNOWN", "PROCESSING"] },
      },
    });
    if (openTransfer) {
      return NextResponse.json(
        {
          error:
            "이 출금건의 자동이체 결과가 아직 확정되지 않았습니다. 수동이체(지급대행 확인) 메뉴의 이체 내역에서 [결과조회]로 결과를 확정해 주세요. 이체 성공이 확인되면 지급완료로 자동 반영됩니다.",
        },
        { status: 409 },
      );
    }
    const paid = await markPayoutPaid(payout, { allowRejected: false });
    if (!paid) {
      return NextResponse.json(
        { error: "이미 다른 요청에서 처리된 출금건입니다. 새로고침 후 확인하세요." },
        { status: 409 },
      );
    }
    return NextResponse.json({ success: true, status: "PAID" });
  }

  const status = action === "approve" ? "APPROVED" : "REJECTED";

  // 상태 조건부 갱신(compare-and-swap) — 동시 클릭/중복 요청이 와도
  // 허용된 현재 상태일 때만 전이되고, 아니면 0건 갱신으로 감지한다.
  let changed: boolean;
  try {
    changed = await prisma.$transaction(async (tx) => {
      const result = await tx.payoutRequest.updateMany({
        where: { id: payoutId, status: { in: allowedFrom as any } },
        data: { status, processedAt: new Date(), ...(status === "REJECTED" ? { note: rejectReason } : {}) },
      });
      if (result.count === 0) return false;
      const seller = await tx.sellerProfile.findUnique({ where: { id: payout.sellerId }, select: { userId: true } });
      if (seller) await writeNotifications(tx, [payoutResultNotice("seller", payout, seller.userId, status, { reason: rejectReason })]);
      return true;
    });
  } catch (error) {
    console.error("[admin/payouts] 출금 결과 저장 실패:", error);
    return NextResponse.json({ error: "출금 요청 상태를 저장하지 못했습니다. 다시 시도해 주세요." }, { status: 500 });
  }
  if (!changed) {
    return NextResponse.json(
      { error: "이미 다른 요청에서 처리된 출금건입니다. 새로고침 후 확인하세요." },
      { status: 409 },
    );
  }

  return NextResponse.json({ success: true, status });
}

type PayoutRecord = NonNullable<Awaited<ReturnType<typeof prisma.payoutRequest.findUnique>>>;

const normName = (s: string) => s.replace(/\s+/g, "");

// 지급완료 자동이체 — verify: 예금주 조회만, execute: 예금주 재확인 + 실제 이체 + PAID 전이
async function handleAutoPay(
  payout: PayoutRecord,
  step: "verify" | "execute",
  adminUserId: string | null,
  confirmMismatch: boolean,
) {
  const transferAmount = getPayoutTransferAmount(payout);
  if (!Number.isFinite(transferAmount) || transferAmount < 1 || transferAmount > MAX_TRANSFER_AMOUNT) {
    return NextResponse.json(
      { error: `이체 금액이 올바르지 않습니다. (${transferAmount.toLocaleString("ko-KR")}원)` },
      { status: 400 },
    );
  }

  const rcvBnkCd = resolveBankCode(payout.bankName);
  if (!rcvBnkCd) {
    return NextResponse.json(
      {
        error: `은행명 "${payout.bankName ?? "-"}"에 해당하는 은행코드를 찾을 수 없습니다. 수동이체(지급대행 확인) 메뉴에서 직접 이체한 뒤 [이체 없이 지급완료]로 처리해 주세요.`,
      },
      { status: 400 },
    );
  }
  const rcvAcctNo = (payout.accountNumber ?? "").replace(/[^0-9]/g, "");
  if (!rcvAcctNo) {
    return NextResponse.json({ error: "출금요청에 계좌번호가 없습니다." }, { status: 400 });
  }

  // 이미 이 출금건으로 생성된 이체가 있으면 중복 이체를 차단한다.
  const existing = await prisma.depositTransfer.findFirst({
    where: { payoutRequestId: payout.id, status: { in: OPEN_TRANSFER_STATUSES as any } },
    orderBy: { createdAt: "desc" },
  });
  if (existing) {
    if (existing.status === "SUCCESS") {
      // 이체는 이미 완료 — 상태만 정리하고 종료
      await markPayoutPaid(payout, { allowRejected: true });
      return NextResponse.json({
        success: true,
        status: "PAID",
        info: "이미 이체가 완료된 출금건입니다. 지급완료로 정리했습니다.",
      });
    }
    return NextResponse.json(
      {
        error:
          "이 출금건의 이체가 이미 요청되어 결과 확인 대기중입니다. 중복 이체 방지를 위해 수동이체(지급대행 확인) 메뉴의 이체 내역에서 [결과조회]로 확인해 주세요. 이체 성공이 확인되면 지급완료로 자동 반영됩니다.",
      },
      { status: 409 },
    );
  }

  let cfg: CooconConfig;
  try {
    cfg = await getCooconConfig();
    ensureCooconConfigured(cfg);
    if (!cfg.wdrwAcctNo) throw new Error("출금계좌번호가 설정되지 않았습니다.");
  } catch (e: any) {
    return NextResponse.json(
      {
        error: `${e?.message || "입금이체PG 설정 오류"} — 설정 후 다시 시도하거나, 수동이체(지급대행 확인) 메뉴에서 직접 이체한 뒤 [이체 없이 지급완료]로 처리해 주세요.`,
      },
      { status: 400 },
    );
  }

  // 예금주명 조회(6110) — verify는 물론 execute에서도 서버가 직접 재확인한다.
  // (verify와 execute는 별도 요청이라 클라이언트 확인만 믿으면 조회 없이 이체되는 경로가 생긴다)
  let verifiedHolder: string;
  try {
    const res = await inquireAccountHolder(cfg, { rcvBnkCd, rcvAcctNo, amount: transferAmount });
    if (res.RESP_CD !== "0000") {
      return NextResponse.json(
        { error: `예금주 조회 실패 [${res.RESP_CD}] ${res.RESP_MSG || ""}`.trim() },
        { status: 502 },
      );
    }
    verifiedHolder = (res.RCV_ACCT_NM || "").trim();
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "예금주 조회 중 오류가 발생했습니다." },
      { status: 502 },
    );
  }

  const holderMatches =
    !!verifiedHolder && normName(verifiedHolder) === normName(payout.accountHolder ?? "");

  if (step === "verify") {
    return NextResponse.json({
      step: "verified",
      transferAmount,
      bankCode: rcvBnkCd,
      bankLabel: bankName(rcvBnkCd),
      accountNumber: rcvAcctNo,
      holderName: verifiedHolder,
      requestedHolder: payout.accountHolder,
      holderMatches,
    });
  }

  // execute: 예금주가 신청서와 다르면 관리자가 불일치를 명시적으로 확인(confirmMismatch)해야 진행
  if (!holderMatches && !confirmMismatch) {
    return NextResponse.json(
      {
        holderName: verifiedHolder,
        error: `조회된 예금주(${verifiedHolder || "미확인"})가 신청서의 예금주(${payout.accountHolder ?? "-"})와 다릅니다. 불일치를 확인했다면 다시 시도해 주세요.`,
      },
      { status: 409 },
    );
  }

  // 트랜잭션 + 출금건 행 잠금으로 동시 요청의 이중 이체 생성을 차단한다.
  const DUP = "PAYOUT_TRANSFER_DUP";
  let log;
  try {
    log = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payout_requests WHERE id = ${payout.id} FOR UPDATE`;
      const dup = await tx.depositTransfer.findFirst({
        where: { payoutRequestId: payout.id, status: { in: OPEN_TRANSFER_STATUSES as any } },
      });
      if (dup) throw new Error(DUP);
      // 거래 로그 선기록 (호출 중 서버가 죽어도 추적 가능 — 입금이체 메뉴와 동일 패턴)
      // rcvAcctNm에는 방금 6110으로 확인한 실제 예금주를 기록한다 (신청서의 주장값이 아니라).
      return tx.depositTransfer.create({
        data: {
          trscSeqNo: genTrscSeqNo(),
          reqDate: todayYYYYMMDD(),
          rcvBnkCd,
          rcvAcctNo,
          rcvAcctNm: verifiedHolder || payout.accountHolder || null,
          amount: transferAmount,
          wdrwAcctNm: "K 라이브 박스",
          memo:
            `셀러 출금요청 자동이체 (요청액 ${Number(payout.amount).toLocaleString("ko-KR")}원)` +
            (!holderMatches
              ? ` · 예금주 불일치(신청 ${payout.accountHolder ?? "-"} / 조회 ${verifiedHolder || "미확인"}) 관리자 확인 후 진행`
              : ""),
          createdById: adminUserId,
          payoutRequestId: payout.id,
          status: "REQUESTED",
        },
      });
    });
  } catch (e: any) {
    if (e instanceof Error && e.message === DUP) {
      return NextResponse.json(
        {
          error:
            "이 출금건의 이체가 이미 처리중입니다. 수동이체(지급대행 확인) 메뉴의 이체 내역에서 결과를 확인해 주세요.",
        },
        { status: 409 },
      );
    }
    throw e;
  }

  const outcome = await executeTransferAndRecord(cfg, log);

  if (outcome.status === "SUCCESS") {
    await markPayoutPaid(payout, { allowRejected: true });
    return NextResponse.json({
      success: true,
      status: "PAID",
      transferAmount,
      holderName: outcome.rcvAcctNm,
    });
  }
  if (outcome.status === "FAILED") {
    // 명확한 실패 — 출금건 상태는 그대로 유지(재시도 가능)
    return NextResponse.json(
      { error: `이체 실패 [${outcome.respCd}] ${outcome.respMsg || ""}`.trim() },
      { status: 502 },
    );
  }
  // UNKNOWN (타임아웃/통신 오류/미확정 응답)
  return NextResponse.json(
    {
      needsResultCheck: true,
      error:
        "이체 요청의 처리결과를 확인하지 못했습니다. 중복 이체 방지를 위해 재시도하지 말고, 수동이체(지급대행 확인) 메뉴의 이체 내역에서 [결과조회]로 확인해 주세요. 이체 성공이 확인되면 지급완료로 자동 반영됩니다.",
    },
    { status: 502 },
  );
}
