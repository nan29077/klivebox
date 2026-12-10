"use client";

/**
 * 취소·부분취소 모달 안에 보여주는 '정산(출금) 영향' 안내 상자.
 * 안내가 없으면 아무것도 그리지 않는다. (lib/cancelImpactClient.ts useCancelImpactGate 와 함께 쓴다)
 */
export default function CancelImpactNote({
  note,
  confirmLabel,
}: {
  note: string;
  /** "한 번 더 누르세요" 안내에 넣을 버튼 이름 — 비우면 그 줄을 생략 */
  confirmLabel?: string;
}) {
  if (!note) return null;
  return (
    <div
      role="status"
      className="rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-brand-800 whitespace-pre-line"
    >
      {note}
      {confirmLabel && (
        <p className="mt-1.5 font-semibold text-brand-900">
          내용을 확인하셨으면 [{confirmLabel}]을 한 번 더 눌러 주세요.
        </p>
      )}
    </div>
  );
}
