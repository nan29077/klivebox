"use client";

// 구매회원 설정 — 비밀번호 변경·언어·회원 탈퇴 (2026-12-08)
// 예전에는 세 버튼 모두 눌러도 아무 일이 없었다.
import { useState } from "react";
import { signOut } from "next-auth/react";
import { Globe, Lock, Trash2, ChevronRight } from "lucide-react";

const input = "w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm focus:border-gray-400 focus:outline-none";

export default function BuyerAccountActions({ hasPassword }: { hasPassword: boolean }) {
  const [open, setOpen] = useState<"pw" | "withdraw" | null>(null);
  return (
    <>
      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden mb-4">
        <button
          type="button"
          onClick={() => setOpen(open === "pw" ? null : "pw")}
          className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-gray-50 text-left border-b border-gray-50"
          data-testid="buyer-pw-toggle"
        >
          <Lock size={18} strokeWidth={1.5} className="text-gray-400" />
          <div className="flex-1">
            <p className="text-sm text-gray-800">비밀번호 변경</p>
            <p className="text-[10px] text-gray-400">{hasPassword ? "비밀번호를 안전하게 변경" : "간편로그인 계정은 비밀번호가 없어요"}</p>
          </div>
          <ChevronRight size={16} strokeWidth={1.5} className={`text-gray-300 transition-transform ${open === "pw" ? "rotate-90" : ""}`} />
        </button>
        {open === "pw" && <PasswordForm hasPassword={hasPassword} onDone={() => setOpen(null)} />}
        <div className="w-full flex items-center gap-3 px-4 py-3.5 text-left">
          <Globe size={18} strokeWidth={1.5} className="text-gray-400" />
          <div className="flex-1">
            <p className="text-sm text-gray-800">언어</p>
            <p className="text-[10px] text-gray-400">지금은 한국어로만 제공해요</p>
          </div>
          <span className="text-xs text-gray-500">한국어</span>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-red-100 overflow-hidden">
        <button
          type="button"
          onClick={() => setOpen(open === "withdraw" ? null : "withdraw")}
          className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-red-50 text-left"
          data-testid="buyer-withdraw-toggle"
        >
          <Trash2 size={18} strokeWidth={1.5} className="text-red-400" />
          <div className="flex-1">
            <p className="text-sm text-red-600">회원 탈퇴</p>
            <p className="text-[10px] text-red-300">개인정보와 로그인 정보가 지워져요</p>
          </div>
          <ChevronRight size={16} strokeWidth={1.5} className={`text-red-300 transition-transform ${open === "withdraw" ? "rotate-90" : ""}`} />
        </button>
        {open === "withdraw" && <WithdrawForm hasPassword={hasPassword} />}
      </div>
    </>
  );
}

function PasswordForm({ hasPassword, onDone }: { hasPassword: boolean; onDone: () => void }) {
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!hasPassword) {
    return <p className="px-4 pb-4 text-[12px] text-gray-500">카카오·네이버·구글로 가입한 계정은 해당 서비스에서 로그인하므로 비밀번호를 바꿀 필요가 없어요.</p>;
  }
  async function submit() {
    setMsg(null);
    if (next.length < 8) return setMsg({ ok: false, text: "새 비밀번호는 8자 이상으로 입력해 주세요." });
    if (next !== again) return setMsg({ ok: false, text: "새 비밀번호가 서로 달라요." });
    setBusy(true);
    try {
      const r = await fetch("/api/auth/change-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ currentPassword: cur, newPassword: next }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || "비밀번호를 바꾸지 못했어요.");
      setMsg({ ok: true, text: "비밀번호를 바꿨어요." });
      setCur("");
      setNext("");
      setAgain("");
      setTimeout(onDone, 1200);
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || "비밀번호를 바꾸지 못했어요." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="px-4 pb-4 space-y-2 border-b border-gray-50">
      <input type="password" autoComplete="current-password" className={input} placeholder="현재 비밀번호" value={cur} onChange={(e) => setCur(e.target.value)} />
      <input type="password" autoComplete="new-password" className={input} placeholder="새 비밀번호 (8자 이상)" value={next} onChange={(e) => setNext(e.target.value)} />
      <input type="password" autoComplete="new-password" className={input} placeholder="새 비밀번호 한 번 더" value={again} onChange={(e) => setAgain(e.target.value)} />
      {msg && <p className={`text-[12px] ${msg.ok ? "text-green-600" : "text-red-500"}`}>{msg.text}</p>}
      <button type="button" onClick={submit} disabled={busy || !cur || !next} className="w-full rounded-lg bg-gray-900 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
        {busy ? "바꾸는 중…" : "비밀번호 바꾸기"}
      </button>
    </div>
  );
}

function WithdrawForm({ hasPassword }: { hasPassword: boolean }) {
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit() {
    setErr("");
    setBusy(true);
    try {
      const r = await fetch("/api/my/withdraw", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pw, confirm }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || "탈퇴하지 못했어요.");
      await signOut({ callbackUrl: "/?withdrawn=1" });
    } catch (e: any) {
      setErr(e?.message || "탈퇴하지 못했어요.");
      setBusy(false);
    }
  }
  return (
    <div className="px-4 pb-4 space-y-2">
      <ul className="list-disc pl-4 text-[12px] leading-relaxed text-gray-600">
        <li>이름·연락처·주소·프로필 사진·간편로그인 연결이 지워지고, 이 계정으로 다시 로그인할 수 없어요.</li>
        <li>장바구니·찜·구독·알림이 지워지고, 남은 쿠폰·포인트는 다시 쓸 수 없어요.</li>
        <li>주문·결제 기록은 법에 따라 5년 동안 보관돼요(이름은 &apos;탈퇴회원&apos;으로 바뀌어요).</li>
        <li>배송이 끝나지 않았거나 취소가 진행 중인 주문이 있으면 탈퇴할 수 없어요.</li>
      </ul>
      {hasPassword && <input type="password" autoComplete="current-password" className={input} placeholder="비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} />}
      <input className={input} placeholder="확인을 위해 '탈퇴합니다' 입력" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      {err && <p className="text-[12px] text-red-500">{err}</p>}
      <button type="button" onClick={submit} disabled={busy || confirm.trim() !== "탈퇴합니다" || (hasPassword && !pw)} className="w-full rounded-lg bg-red-500 py-2.5 text-sm font-semibold text-white disabled:opacity-40" data-testid="buyer-withdraw-submit">
        {busy ? "처리 중…" : "회원 탈퇴"}
      </button>
    </div>
  );
}
