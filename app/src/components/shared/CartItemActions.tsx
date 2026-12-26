"use client";

import { Loader2, Minus, Plus, Trash2 } from "lucide-react";

type Props = {
  name: string;
  quantity: number;
  onChange: (quantity: number | null) => void;
  canIncrease: boolean;
  canDecrease?: boolean;
  disabled?: boolean;
  pending?: boolean;
};

const step = "inline-flex h-10 w-10 touch-manipulation items-center justify-center rounded-lg text-brand-700 hover:bg-brand-100 active:bg-brand-200 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent";

export default function CartItemActions({
  name, quantity, onChange, canIncrease, canDecrease = true, disabled, pending,
}: Props) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2" aria-busy={pending}>
      <div role="group" aria-label={name + " 수량"} className="inline-flex items-center rounded-xl border border-brand-200 bg-brand-50 p-0.5">
        <button type="button" className={step} aria-label={name + " 수량 줄이기"}
          disabled={disabled || pending || !canDecrease || quantity <= 1}
          onClick={() => onChange(quantity - 1)}>
          <Minus size={18} strokeWidth={2.5} aria-hidden />
        </button>
        <span aria-live="polite" className="flex h-9 w-10 items-center justify-center rounded-lg bg-white text-base font-bold tabular-nums text-slate-900">
          {pending ? <Loader2 size={16} className="animate-spin" aria-label="변경 중" /> : quantity}
        </span>
        <button type="button" className={step} aria-label={name + " 수량 늘리기"}
          disabled={disabled || pending || !canIncrease || quantity >= 999}
          onClick={() => onChange(quantity + 1)}>
          <Plus size={18} strokeWidth={2.5} aria-hidden />
        </button>
      </div>
      <button type="button" aria-label={name + " 장바구니에서 삭제"}
        className="inline-flex h-11 shrink-0 touch-manipulation items-center justify-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-3 text-sm font-bold text-red-700 hover:bg-red-100 active:bg-red-200 disabled:opacity-50"
        disabled={disabled || pending} onClick={() => onChange(null)}>
        <Trash2 size={17} strokeWidth={2.2} aria-hidden />삭제
      </button>
    </div>
  );
}
