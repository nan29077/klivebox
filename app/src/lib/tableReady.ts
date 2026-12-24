import { isMissingDbColumnError } from "@/lib/prismaErrors";

/**
 * "추가로 만든 표가 DB 에 있는가" 확인.
 *
 * 확인은 트랜잭션 밖 연결을 쓴다. 주문 트랜잭션들이 연결을 모두 쥔 채로 이 확인을 기다리면
 * 서로 연결을 놓지 못해 주문이 통째로 실패한다. 그래서
 *   · 한 번 있다고 확인한 표는 다시 묻지 않고(표가 사라지는 일은 없다)
 *   · 동시에 여러 번 물어도 한 번만 조회하며
 *   · 트랜잭션을 열기 전에 warmTableChecks() 로 미리 확인해 둔다.
 *
 * 연결 부족 같은 일시 오류를 "표가 없다"로 기억하면 그동안 수수료 기록이 빠진다.
 * 표가 없다는 오류일 때만 없다고 본다.
 */
const MISSING_RECHECK_MS = 60_000;

export type TableCheck = (() => Promise<boolean>) & { reset: () => void };
const checks = new Set<TableCheck>();

/** probe: 표를 읽어 본다. 표가 없으면 false 를 돌려주거나 오류를 던진다. */
export function createTableCheck(probe: () => Promise<boolean>): TableCheck {
  let known: { ok: boolean; at: number } | null = null;
  let running: Promise<boolean> | null = null;
  let generation = 0;

  const check = (async () => {
    if (known && (known.ok || Date.now() - known.at < MISSING_RECHECK_MS)) return known.ok;
    if (!running) {
      const startedAt = generation;
      const remember = (ok: boolean) => {
        if (startedAt === generation) known = { ok, at: Date.now() };
        return ok;
      };
      const current = probe()
        .then(remember, (error) => (isMissingTable(error) ? remember(false) : true))
        .finally(() => { if (running === current) running = null; });
      running = current;
    }
    return running;
  }) as TableCheck;
  check.reset = () => { known = null; running = null; generation++; };
  checks.add(check);
  return check;
}

function isMissingTable(error: unknown): boolean {
  const e = error as { meta?: { code?: unknown }; message?: string } | null;
  // 1146: 직접 쓴 SQL 에서 표가 없을 때 MariaDB 가 주는 번호
  return isMissingDbColumnError(error) || String(e?.meta?.code ?? "") === "1146" || /doesn't exist/i.test(e?.message ?? "");
}

export async function warmTableChecks(): Promise<void> {
  await Promise.all([...checks].map((check) => check()));
}
