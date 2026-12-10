/**
 * 알림톡 크레딧 충전 진단 — 읽기 전용(SELECT 만).
 *
 *   node app/scripts/check-alimtalk-charge.cjs
 *
 * ★ app/.env 의 DATABASE_URL 은 운영 DB 다. 이 스크립트는 조회만 하고 아무것도 쓰지 않는다.
 *   결제 로그 payload 에는 결제자 정보가 섞여 있을 수 있어 결과 코드·메시지 등 일부 키만 꺼낸다.
 */
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

// payload 에서 원인 파악에 필요한 키만 남긴다 (카드번호·이름 등은 출력하지 않는다)
const PAYLOAD_KEYS = [
  "resultCd", "resultMsg", "ordNo", "orderId", "amount", "goodsAmt", "method",
  "netCancelTriggered", "netCancel", "received", "expected",
];

function pickPayload(raw) {
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw);
    const out = {};
    for (const k of PAYLOAD_KEYS) if (obj[k] !== undefined && obj[k] !== "") out[k] = obj[k];
    return Object.keys(out).length ? out : null;
  } catch {
    return null;
  }
}

const kst = (d) => (d ? new Date(d).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) : null);

(async () => {
  const charges = await prisma.$queryRawUnsafe(
    `SELECT c.id, c.amount, c.vat, c.totalAmount, c.credits, c.payStatus, c.pgTid, c.createdAt, c.updatedAt,
            a.sellerId, a.balance, s.shopName
       FROM alimtalk_charges c
       JOIN alimtalk_accounts a ON a.id = c.accountId
       LEFT JOIN seller_profiles s ON s.id = a.sellerId
      ORDER BY c.createdAt DESC
      LIMIT 20`,
  );
  console.log("=== 최근 충전 시도 (alimtalk_charges) ===");
  for (const c of charges) {
    console.log(
      `${kst(c.createdAt)} | ${c.shopName ?? c.sellerId} | ${c.totalAmount}원(충전 ${c.amount}) ${c.credits}건 | ${c.payStatus}` +
        ` | tid=${c.pgTid ?? "-"} | 잔액 ${c.balance}건 | chargeId=${c.id} | 갱신 ${kst(c.updatedAt)}`,
    );
  }
  if (charges.length === 0) console.log("(충전 시도 기록 없음)");

  const logs = await prisma.$queryRawUnsafe(
    `SELECT id, stage, status, message, pgTid, payload, createdAt
       FROM payment_logs
      WHERE message LIKE '%알림톡충전%' OR message LIKE '%알림톡 충전%'
      ORDER BY createdAt DESC
      LIMIT 40`,
  );
  console.log("\n=== 충전 결제 로그 (payment_logs) ===");
  for (const l of logs) {
    console.log(`${kst(l.createdAt)} | ${l.stage}/${l.status} | ${l.message}`);
    const p = pickPayload(l.payload);
    if (p) console.log(`    payload: ${JSON.stringify(p)}`);
  }
  if (logs.length === 0) console.log("(충전 결제 로그 없음)");
})()
  .catch((e) => {
    console.error("조회 실패:", e?.message || e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
