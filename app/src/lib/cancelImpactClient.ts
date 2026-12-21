// 취소 확인창에 붙일 '정산(출금) 영향' 안내 문구를 가져오는 화면용 헬퍼.
// 조회에 실패해도 취소 흐름을 막지 않도록 항상 문자열(실패 시 빈 문자열)을 돌려준다.
// 취소 자체는 절대 막지 않는다 — 안내만 한다(2026-11-16 결정).

import { roomFetch } from "@/lib/live/roomClient";
import { useCallback, useState } from "react";

export type CancelImpactKind = "ORDER" | "SOCIAL";

export async function fetchCancelImpactMessage(
  kind: CancelImpactKind,
  id: string,
  partialAmount?: number | null,
): Promise<string> {
  try {
    const qs = new URLSearchParams({ kind, id });
    if (partialAmount != null && Number.isFinite(partialAmount) && partialAmount > 0) {
      qs.set("amount", String(Math.round(partialAmount)));
    }
    const res = await roomFetch(`/api/settlement/cancel-impact?${qs.toString()}`, { cache: "no-store" });
    if (!res.ok) return "";
    const data = await res.json().catch(() => null);
    return typeof data?.message === "string" ? data.message : "";
  } catch {
    return "";
  }
}

/** 기존 확인창 문구 뒤에 안내 문구를 붙인다 (안내가 없으면 원문 그대로) */
export function withImpactNote(message: string, note: string): string {
  return note ? `${message}\n\n${note}` : message;
}

/**
 * 금액 입력 모달용 — 처음 [요청]을 누르면 안내가 있는지 확인하고,
 * 안내가 있으면 모달 안에 보여준 뒤 한 번 더 누를 때 진행한다.
 * 같은 금액으로 이미 안내를 봤으면 바로 진행. 안내가 없으면 처음부터 바로 진행.
 */
export function useCancelImpactGate(kind: CancelImpactKind, id: string) {
  const [note, setNote] = useState("");
  const [ackKey, setAckKey] = useState<string | null>(null);

  /** true 를 돌려주면 요청을 보내도 된다 */
  const check = useCallback(
    async (partialAmount?: number | null): Promise<boolean> => {
      const key = String(partialAmount ?? "full");
      if (ackKey === key) return true;
      const msg = await fetchCancelImpactMessage(kind, id, partialAmount);
      if (!msg) {
        setNote("");
        setAckKey(null);
        return true;
      }
      setNote(msg);
      setAckKey(key);
      return false;
    },
    [kind, id, ackKey],
  );

  return { note, check };
}
