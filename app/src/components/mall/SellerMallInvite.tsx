"use client";
// 셀러 → PICK 회원(팔로워) K 브랜드몰 초대 알림톡 보내기
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BellRing, Loader2, Send, X } from "lucide-react";

type InviteCode = {
  id: string;
  code: string;
  name: string;
  isCoupon: boolean;
  usable: boolean;
  reason: string | null;
  remaining: number | null;
};
type InviteData = {
  demo: boolean;
  sendBlocked: string | null;
  template: { ready: boolean; reason: string | null };
  audience: { followers: number; optedIn: number; alreadyMember: number; noPhone: number; sendable: number };
  balance: number;
  discountRate: number;
  cooldownHours: number;
  lastSent: { at: string; accepted: number } | null;
  nextAllowedAt: string | null;
  codes: InviteCode[];
};

const num = (n: number) => n.toLocaleString("ko-KR");
const when = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export default function SellerMallInvite({ ready, refreshKey = 0 }: { ready: boolean; refreshKey?: number }) {
  const [data, setData] = useState<InviteData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [codeId, setCodeId] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const r = await fetch("/api/seller/mall/invite", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "불러오지 못했어요.");
      setData(d);
      setCodeId((prev) => (prev && d.codes.some((c: InviteCode) => c.id === prev && c.usable) ? prev : d.codes.find((c: InviteCode) => c.usable)?.id ?? ""));
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    if (ready) load();
  }, [ready, load, refreshKey]);

  const code = useMemo(() => data?.codes.find((c) => c.id === codeId) ?? null, [data, codeId]);
  if (!ready) return null;

  const sendable = data?.audience.sendable ?? 0;
  const lowBalance = !!data && data.balance < sendable;
  const fewSeats = !!code && code.remaining !== null && code.remaining < sendable;
  const disabledReason = !data
    ? null
    : data.sendBlocked
      ? data.sendBlocked
      : !data.template.ready
        ? data.template.reason
        : data.nextAllowedAt
          ? `초대 알림톡은 하루에 한 번 보낼 수 있어요. ${when(data.nextAllowedAt)} 이후에 다시 보낼 수 있어요.`
          : !code
            ? "보낼 코드를 먼저 골라 주세요. (사용할 수 있는 코드가 없으면 위에서 새로 만들어 주세요)"
            : sendable === 0
              ? "지금은 보낼 대상이 없어요."
              : lowBalance
                ? `알림톡 크레딧이 모자라요. (잔액 ${num(data.balance)}건 / 필요 ${num(sendable)}건)`
                : null;

  const send = async () => {
    if (!code) return;
    setBusy(true);
    setResult(null);
    try {
      const r = await fetch("/api/seller/mall/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codeId: code.id, confirm: true }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "보내지 못했어요.");
      setResult({
        ok: true,
        message: `${num(d.accepted)}명에게 초대 알림톡을 보냈어요.${d.failed ? ` (접수 실패 ${num(d.failed)}건)` : ""}`,
      });
      setConfirmOpen(false);
      load();
    } catch (e) {
      setResult({ ok: false, message: (e as Error).message });
      setConfirmOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4 md:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eff5ff] text-[#0050c8]">
          <BellRing className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-bold text-gray-900">알림 설정 회원에게 알림톡으로 초대하기</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-gray-600">
            나를 구독·알림 설정하고 알림 수신에 동의한 K 라이브 박스 회원에게 K 브랜드몰 초대 코드를 보내요. 받은 분은 K 라이브 박스 계정으로
            로그인만 하면 따로 가입하지 않고 바로 회원가로 쇼핑할 수 있어요.
            <br />
            받는 분마다 <b>1인 전용 초대 링크</b>(그 번호로만 1번, 14일)가 따로 만들어져서, 링크가 다른 사람에게 퍼져도 쓸 수 없어요.
            선택한 코드는 할인율·선착순 인원 기준으로 쓰여요.
          </p>
        </div>
      </div>

      {loadError && (
        <p className="mt-4 rounded-lg bg-[#fff0f2] px-3 py-2.5 text-sm text-[#c2185b]">
          {loadError}{" "}
          <button type="button" onClick={load} className="font-bold underline">
            다시 불러오기
          </button>
        </p>
      )}

      {!data && !loadError && (
        <div className="mt-4 flex items-center gap-2 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" /> 발송 대상을 확인하는 중…
        </div>
      )}

      {data && (
        <>
          {data.demo && (
            <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              미리보기 예시 숫자예요. 미리보기에서는 실제로 발송되지 않아요.
            </p>
          )}
          <dl className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
            {[
              ["알림 설정 회원", data.audience.followers],
              ["알림 수신 동의", data.audience.optedIn],
              ["이미 몰 회원(제외)", data.audience.alreadyMember],
              ["보낼 대상", data.audience.sendable],
            ].map(([label, v], i) => (
              <div key={label as string} className={`rounded-xl px-3 py-2.5 ${i === 3 ? "bg-[#0050c8] text-white" : "bg-gray-50"}`}>
                <dt className={`text-[11px] ${i === 3 ? "text-white/80" : "text-gray-500"}`}>{label}</dt>
                <dd className="mt-0.5 text-lg font-bold">{num(v as number)}명</dd>
              </div>
            ))}
          </dl>
          {data.audience.noPhone > 0 && (
            <p className="mt-1.5 text-[11px] text-gray-500">연락처가 없는 {num(data.audience.noPhone)}명은 제외돼요.</p>
          )}

          <div className="mt-4 flex items-center justify-between">
            <label className="block text-xs font-semibold text-gray-700">보낼 코드</label>
            <button type="button" onClick={load} className="text-[11px] font-semibold text-[#0050c8]">
              목록 새로고침
            </button>
          </div>
          {data.codes.length === 0 ? (
            <p className="mt-1 text-sm text-gray-600">
              아직 만든 코드가 없어요. 위에서 코드를 먼저 만들어 주세요.{" "}
              <button type="button" onClick={load} className="font-semibold text-[#0050c8] underline">
                새로고침
              </button>
            </p>
          ) : (
            <select
              value={codeId}
              onChange={(e) => setCodeId(e.target.value)}
              className="mt-1 h-11 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm outline-none focus:border-[#0050c8]"
            >
              <option value="">코드를 골라 주세요</option>
              {data.codes.map((c) => (
                <option key={c.id} value={c.id} disabled={!c.usable}>
                  {c.code} · {c.name}
                  {c.isCoupon ? " (쿠폰)" : ""}
                  {c.usable ? (c.remaining !== null ? ` · 남은 인원 ${num(c.remaining)}명` : " · 인원 무제한") : ` · ${c.reason}`}
                </option>
              ))}
            </select>
          )}
          {fewSeats && (
            <p className="mt-1.5 text-[11px] font-semibold text-amber-700">
              이 코드의 남은 인원({num(code!.remaining!)}명)이 보낼 대상보다 적어요. 늦게 누른 분은 가입하지 못할 수 있어요.
            </p>
          )}

          {code && (
            <div className="mt-4 rounded-xl border border-dashed border-gray-300 bg-gray-50 p-3.5 text-[12.5px] leading-relaxed text-gray-700">
              <p className="mb-1 text-[11px] font-bold text-gray-500">보낼 내용 미리보기</p>
              <p>K 브랜드몰 회원 초대 안내</p>
              <p className="mt-1">▶ 나만의 초대 코드: <b>받는 분마다 다른 1회용 코드</b></p>
              <p>▶ 회원 혜택: 모든 상품 {data.discountRate}% 회원가</p>
              <p className="mt-1">이 초대는 이 번호로 받으신 분만 한 번 사용할 수 있습니다.</p>
              <p className="mt-1 text-gray-500">[초대 수락하기] 버튼 → K 라이브 박스 계정으로 로그인하면 바로 연결</p>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
            <span>
              알림톡 크레딧 <b className={lowBalance ? "text-[#c2185b]" : "text-gray-900"}>{num(data.balance)}건</b>
              {sendable > 0 && <> · 이번 발송 {num(sendable)}건 차감</>}
            </span>
            {lowBalance && (
              <Link href="/seller/alimtalk" className="font-bold text-[#0050c8] underline">
                크레딧 충전하기
              </Link>
            )}
            {data.lastSent && <span>마지막 발송 {when(data.lastSent.at)} · {num(data.lastSent.accepted)}명</span>}
          </div>

          {result && (
            <p
              className={`mt-3 rounded-lg px-3 py-2.5 text-sm font-semibold ${result.ok ? "bg-[#eff5ff] text-[#0050c8]" : "bg-[#fff0f2] text-[#c2185b]"}`}
            >
              {result.message}
            </p>
          )}

          {disabledReason && <p className="mt-3 text-xs text-gray-500">{disabledReason}</p>}
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            disabled={!!disabledReason || busy}
            className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0050c8] text-sm font-bold text-white disabled:bg-gray-300 md:w-auto md:px-6"
          >
            <Send className="h-4 w-4" /> {num(sendable)}명에게 초대 알림톡 보내기
          </button>
          <p className="mt-2 text-[11px] leading-relaxed text-gray-400">
            하루({data.cooldownHours}시간)에 한 번 보낼 수 있어요. 알림 수신에 동의한 분에게만 보내지고, 이미 몰 회원인 분은
            자동으로 빠져요.
          </p>
        </>
      )}

      {confirmOpen && data && code && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/40" onClick={() => !busy && setConfirmOpen(false)} />
          <div className="relative w-full max-w-sm rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              disabled={busy}
              className="absolute right-3 top-3 p-1 text-gray-400"
              aria-label="닫기"
            >
              <X className="h-5 w-5" />
            </button>
            <p className="text-base font-bold text-gray-900">초대 알림톡을 보낼까요?</p>
            <ul className="mt-3 space-y-1 text-sm text-gray-700">
              <li>· 받는 분: {num(sendable)}명</li>
              <li>· 코드: {code.code}</li>
              <li>· 크레딧 차감: {num(sendable)}건 (잔액 {num(data.balance)}건)</li>
            </ul>
            <p className="mt-3 text-xs text-gray-500">보낸 알림톡은 취소할 수 없어요.</p>
            <button
              type="button"
              onClick={send}
              disabled={busy}
              className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0050c8] text-sm font-bold text-white disabled:bg-gray-300"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {busy ? "보내는 중…" : "보내기"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
