import { prisma } from "@/lib/prisma";
import { installmentMonthsFromQuotaMon } from "@/lib/seedpayCancelHint";

/**
 * 주문서(SocialOrder)의 할부개월을 알아낸다.
 *
 * 새 주문서는 결제 완료 시 SocialOrder.pgQuotaMon 에 저장된다.
 * 그 전에 결제된 주문서는 값이 없으므로, 결제 승인 로그(payment_logs, stage=approval)의
 * 응답 JSON 에서 quotaMon 을 한 번 찾아 채워 넣는다. 로그가 없으면 "" 를 저장해
 * 다음부터는 다시 찾지 않는다.
 */

type Row = {
  id: string;
  pgTid: string | null;
  pgQuotaMon: string | null;
  orderType?: string | null;
  paymentStatus?: string | null;
};

/** 저장값 → 할부개월 숫자. "" 또는 null 은 확인 불가(null) */
export function socialOrderInstallmentMonths(pgQuotaMon: string | null | undefined): number | null {
  return installmentMonthsFromQuotaMon(pgQuotaMon);
}

/**
 * 목록 조회용 — 아직 pgQuotaMon 이 비어 있는 카드결제 주문서를 결제 로그에서 한 번에 채운다.
 * rows 의 pgQuotaMon 을 제자리에서 갱신하고, 실패해도 목록 응답을 막지 않는다.
 */
export async function backfillSocialOrderQuotaMon<T extends Row>(rows: T[]): Promise<void> {
  const targets = rows.filter(
    (r) =>
      r.pgQuotaMon == null &&
      !!r.pgTid &&
      String(r.orderType ?? "").toUpperCase() === "CARD" &&
      (r.paymentStatus === "PAID" || r.paymentStatus == null),
  );
  if (targets.length === 0) return;

  try {
    const tids = [...new Set(targets.map((r) => r.pgTid as string))];
    const logs = await prisma.paymentLog.findMany({
      where: { pgTid: { in: tids }, provider: "seedpay", stage: "approval", status: "success" },
      select: { pgTid: true, payload: true },
    });
    const quotaByTid = new Map<string, string>();
    for (const l of logs) {
      if (!l.pgTid || quotaByTid.has(l.pgTid)) continue;
      try {
        const q = String(JSON.parse(l.payload ?? "{}")?.quotaMon ?? "").trim();
        if (/^\d{1,2}$/.test(q)) quotaByTid.set(l.pgTid, q.padStart(2, "0"));
      } catch {
        /* 깨진 로그는 건너뛴다 */
      }
    }

    await Promise.all(
      targets.map(async (r) => {
        const q = quotaByTid.get(r.pgTid as string) ?? "";
        r.pgQuotaMon = q;
        await prisma.socialOrder
          .updateMany({ where: { id: r.id, pgQuotaMon: null }, data: { pgQuotaMon: q } })
          .catch(() => undefined);
      }),
    );
  } catch (e) {
    console.error("[socialOrderInstallment] 할부개월 보충 실패:", e instanceof Error ? e.message : e);
  }
}

/** 단건 — 취소 승인 직전에 쓴다. */
export async function resolveSocialOrderInstallmentMonths(row: Row): Promise<number | null> {
  if (row.pgQuotaMon == null) await backfillSocialOrderQuotaMon([row]);
  return socialOrderInstallmentMonths(row.pgQuotaMon);
}
