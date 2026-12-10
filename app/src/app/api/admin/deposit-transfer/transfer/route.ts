import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  getCooconConfig,
  ensureCooconConfigured,
  genTrscSeqNo,
  todayYYYYMMDD,
  MAX_TRANSFER_AMOUNT,
} from "@/lib/cooconpg";
import { executeTransferAndRecord } from "@/lib/payoutTransfer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST: 입금이체 실행 (6120) — 최고관리자 전용
// 거래 로그(DepositTransfer)를 먼저 생성한 뒤 API를 호출하고 결과를 기록한다.
// 타임아웃/001/9980 응답은 처리결과 미확정(UNKNOWN)으로 남기고 결과조회(6170)를 유도한다.
export async function POST(req: NextRequest) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const rcvBnkCd = String(body.rcvBnkCd ?? "").trim();
  const rcvAcctNo = String(body.rcvAcctNo ?? "").replace(/[^0-9]/g, "");
  const amount = Math.floor(Number(body.amount));
  const wdrwAcctNm = typeof body.wdrwAcctNm === "string" ? body.wdrwAcctNm.trim().slice(0, 20) : "";
  const rcvAcctNm = typeof body.rcvAcctNm === "string" ? body.rcvAcctNm.trim().slice(0, 20) : "";
  const memo = typeof body.memo === "string" ? body.memo.trim() : "";

  if (!/^\d{3}$/.test(rcvBnkCd) || !rcvAcctNo) {
    return NextResponse.json({ error: "은행코드와 계좌번호를 확인해 주세요." }, { status: 400 });
  }
  if (!Number.isFinite(amount) || amount < 1 || amount > MAX_TRANSFER_AMOUNT) {
    return NextResponse.json(
      { error: `이체 금액은 1원 이상 ${MAX_TRANSFER_AMOUNT.toLocaleString()}원 이하여야 합니다.` },
      { status: 400 },
    );
  }

  let cfg;
  try {
    cfg = await getCooconConfig();
    ensureCooconConfigured(cfg);
    if (!cfg.wdrwAcctNo) throw new Error("출금계좌번호가 설정되지 않았습니다.");
  } catch (e: any) {
    return NextResponse.json({ error: `${e?.message || "설정 오류"} — 지급대행(쿠콘) 연동 값을 수동이체(지급대행 확인) 화면의 설정에서 넣어 주세요.`, code: "INTEGRATION_NOT_READY", settingsHref: "/admin/deposit-transfer" }, { status: 400 });
  }

  const reqDate = todayYYYYMMDD();
  const trscSeqNo = genTrscSeqNo();

  // 1) 거래 로그 선기록 (호출 중 서버가 죽어도 추적 가능)
  const log = await prisma.depositTransfer.create({
    data: {
      trscSeqNo,
      reqDate,
      rcvBnkCd,
      rcvAcctNo,
      rcvAcctNm: rcvAcctNm || null,
      amount,
      wdrwAcctNm: wdrwAcctNm || null,
      memo: memo || null,
      createdById: session.user.id ?? null,
      status: "REQUESTED",
    },
  });

  // 2) 이체 요청 — 호출/기록/상태 분류는 공용 헬퍼(payoutTransfer)로 일원화
  const outcome = await executeTransferAndRecord(cfg, log);

  if (outcome.transportError) {
    // 타임아웃/네트워크 오류: 이체가 실행됐을 수 있으므로 UNKNOWN으로 기록됨
    return NextResponse.json(
      {
        id: log.id,
        status: outcome.status,
        needsResultCheck: true,
        error:
          "이체 요청의 처리결과를 확인하지 못했습니다. 중복 이체 방지를 위해 재시도하지 말고 반드시 [결과조회]로 확인해 주세요.",
      },
      { status: 502 },
    );
  }

  return NextResponse.json({
    id: log.id,
    status: outcome.status,
    respCd: outcome.respCd,
    respMsg: outcome.respMsg,
    balAmt: outcome.balAmt,
    rcvAcctNm: outcome.rcvAcctNm,
    needsResultCheck: outcome.status === "UNKNOWN",
  });
}
