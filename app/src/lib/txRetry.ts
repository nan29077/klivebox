import type { Prisma, PrismaClient } from "@/generated/prisma";
import { warmTableChecks } from "@/lib/tableReady";

/**
 * 주문이 한꺼번에 몰릴 때 쓰는 트랜잭션.
 *
 * 방송 중에는 여러 명이 같은 상품을 같은 순간에 주문한다. 이때 DB 는 서로 기다리다 꼬인 요청 하나를
 * 되돌리고 "다시 시도하라"고 알려 주는데, 그대로 두면 재고가 남아 있어도 구매자에게 주문 실패로 보인다.
 * 되돌려진 요청은 아무것도 저장하지 않았으므로 처음부터 다시 실행하면 된다.
 *
 * ★ 콜백은 여러 번 실행될 수 있다. 결제 취소·알림 발송처럼 DB 밖의 일을 콜백 안에서 하면 안 된다.
 */
export const ORDER_BUSY_MESSAGE = "주문이 한꺼번에 몰리고 있어요. 잠시 뒤 다시 눌러 주세요.";

const ATTEMPTS = 8;
// 잠금 대기 초과(1205)·교착(1213)·읽은 뒤 다른 요청이 바꿈(1020, MariaDB 11.6+ 기본값)
const CONFLICT_DB_CODES = new Set(["1205", "1213", "1020"]);
const CONFLICT_TEXT = /deadlock|write conflict|record has changed since last read|lock wait timeout/i;

/** 다시 실행하면 풀리는 동시 처리 충돌인가 */
export function isTxConflict(error: unknown): boolean {
  const e = error as { code?: string; meta?: { code?: unknown }; message?: string } | null;
  if (!e) return false;
  return e.code === "P2034" || CONFLICT_DB_CODES.has(String(e.meta?.code ?? "")) || CONFLICT_TEXT.test(e.message ?? "");
}

/** 재시도까지 했는데도 DB 가 바빠서 못 끝낸 경우 — 구매자에게 "잠시 뒤 다시"라고 안내할 오류인가 */
export function isDbBusy(error: unknown): boolean {
  // P2024: 연결을 얻지 못함, P2028: 트랜잭션을 시작·유지하지 못함
  return isTxConflict(error) || ["P2024", "P2028"].includes((error as { code?: string } | null)?.code ?? "");
}

export async function transactionWithRetry<T>(
  db: PrismaClient,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
  isolationLevel: Prisma.TransactionIsolationLevel = "ReadCommitted",
): Promise<T> {
  await warmTableChecks();
  for (let attempt = 1; ; attempt++) {
    try {
      // 재고·상태는 모두 조건부 UPDATE 로 지키므로, 잠금 범위가 좁고 항상 최신 값을 읽는 ReadCommitted 를 쓴다.
      return await db.$transaction(run, { isolationLevel, maxWait: 15_000, timeout: 20_000 });
    } catch (error) {
      if (attempt >= ATTEMPTS || !isTxConflict(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20 * attempt + Math.random() * 60 * attempt));
    }
  }
}
