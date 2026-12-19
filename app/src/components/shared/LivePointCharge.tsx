"use client";

// 자체 송출 포인트 충전 창(2026-12-20 구영 님 지시).
//  · 카드로 바로 충전: 1P = 1원, 부가세 10% 별도. 결제가 끝나면 포인트가 바로 들어가고 미납이 있으면 먼저 빠진다.
//  · 계좌 입금으로 충전 요청: 지금까지처럼 본사에 요청(기록이 남고 본사가 지급)
//  · 결제 뒤에는 결제를 시작한 화면으로 돌아와 ?pointCharge=success|fail 로 결과를 알려 준다(LivePointChargeReturnNotice).
// 셀러 방송실 관리 화면·대시보드·파트너/에이전시 채널 화면에서 쓴다(시청자 화면에는 쓰지 않는다).
import { useCallback, useEffect, useState } from "react";
import { CreditCard, Landmark, Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useAppDialog } from "@/components/shared/AppDialog";
import { installSeedpayCallbacks, loadSeedpayScript } from "@/lib/seedpayPgBridge";

type Info = {
  balance: number; debt: number; minStartPoints: number; live: boolean;
  cardReady: boolean; min: number; max: number; presets: number[]; openRequest: boolean;
};
const won = (n: number) => `${n.toLocaleString()}원`;
const pt = (n: number) => `${Math.floor(n).toLocaleString()}P`;

// ── PG 결제창(iframe) — 알림톡 충전과 같은 방식 ─────────────────────
function openPgModal(launchPath: string, onCloseRequest: () => void) {
  closePgModal();
  const layer = document.createElement("div");
  layer.id = "pg_layer";
  const mask = document.createElement("div");
  mask.style.cssText = "position:fixed;z-index:9000;background:#000;opacity:0.6;left:0;top:0;width:100%;height:100%;";
  mask.addEventListener("click", onCloseRequest);
  layer.appendChild(mask);
  const win = document.createElement("div");
  win.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;z-index:10000;";
  const iframe = document.createElement("iframe");
  iframe.id = "pg_pay_frame";
  iframe.name = "pg_pay_frame";
  iframe.setAttribute("frameborder", "no");
  iframe.setAttribute("scrolling", "no");
  iframe.style.cssText = "width:100%;height:100%;border:0;display:block;background:#fff;";
  iframe.src = launchPath;
  win.appendChild(iframe);
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.setAttribute("aria-label", "결제 취소");
  closeBtn.innerHTML = "&times;";
  closeBtn.style.cssText = "position:fixed;top:12px;left:12px;width:40px;height:40px;border:0;border-radius:50%;background:rgba(0,0,0,0.55);color:#fff;font-size:24px;line-height:1;cursor:pointer;z-index:10001;display:flex;align-items:center;justify-content:center;";
  closeBtn.addEventListener("click", onCloseRequest);
  layer.appendChild(closeBtn);
  layer.appendChild(win);
  document.body.appendChild(layer);
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCloseRequest(); };
  document.addEventListener("keydown", onKey);
  (layer as any).__escHandler = onKey;
}
function closePgModal() {
  const old = document.getElementById("pg_layer");
  if (!old) return;
  const handler = (old as any).__escHandler;
  if (handler) document.removeEventListener("keydown", handler);
  old.remove();
}
const isMobileDevice = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

/** 미납을 갚고 시작 최소 잔액까지 채우는 금액(1만 원 단위로 올림) */
export function suggestAmount(info: Pick<Info, "balance" | "debt" | "minStartPoints" | "presets" | "min" | "max">): number {
  const need = Math.max(0, info.minStartPoints - Math.floor(info.balance));
  const rounded = Math.max(info.min, Math.ceil(need / 10_000) * 10_000);
  const preset = info.presets.find((p) => p >= rounded);
  return Math.min(info.max, preset ?? rounded);
}

export function LivePointChargeDialog({ open, onClose, kind = "charge" }: { open: boolean; onClose: () => void; kind?: "charge" | "debt" }) {
  const toast = useToast();
  const { appConfirm } = useAppDialog();
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");
  const [amount, setAmount] = useState(0);
  const [custom, setCustom] = useState("");
  const [paying, setPaying] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setNotice("");
    setCustom("");
    fetch("/api/live-points/charge", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "충전 정보를 불러오지 못했어요.");
        setInfo(d);
        setAmount(suggestAmount(d));
      })
      .catch((e) => setError(e?.message || "충전 정보를 불러오지 못했어요."));
  }, [open]);

  // PC 결제창 결과를 받아 줄 전역 콜백 — 창이 열려 있는 동안만
  useEffect(() => {
    if (!open) return;
    loadSeedpayScript().catch(() => {});
    return installSeedpayCallbacks({
      onCancel: () => closePgModal(),
      onFail: () => { closePgModal(); setNotice("결제가 완료되지 않았어요. 다시 시도해 주세요."); },
    });
  }, [open]);

  const customNum = parseInt(custom.replace(/[^0-9]/g, ""), 10);
  const chosen = custom ? (Number.isFinite(customNum) ? customNum : 0) : amount;
  const validAmount = info ? chosen >= info.min && chosen <= info.max && chosen % 1000 === 0 : false;
  const vat = Math.round(chosen * 0.1);
  const after = info ? Math.floor(info.balance) + chosen : 0;

  const payCard = async () => {
    if (!info || !validAmount || paying) return;
    setPaying(true);
    setNotice("");
    try {
      const returnPath = window.location.pathname + window.location.search;
      const res = await fetch("/api/live-points/charge", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: chosen, returnPath }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.launchUrl) { setNotice(d.error || "결제를 준비하지 못했어요."); return; }
      if (isMobileDevice()) { window.location.href = `${d.launchUrl}&full=1`; return; }
      try { await loadSeedpayScript(); } catch { setNotice("결제 모듈을 불러오지 못했어요. 새로고침 후 다시 시도해 주세요."); return; }
      openPgModal(d.launchUrl, () => {
        appConfirm({ message: "결제를 취소하시겠어요?", confirmText: "결제 취소", cancelText: "계속 결제" }).then((yes) => { if (yes) closePgModal(); });
      });
    } catch {
      setNotice("결제를 준비하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setPaying(false);
    }
  };

  const requestTransfer = async () => {
    if (requesting) return;
    setRequesting(true);
    try {
      const res = await fetch("/api/live-points/status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "charge_request", kind: info?.debt ? "debt" : kind }) });
      const d = await res.json().catch(() => ({}));
      if (res.ok) { toast.success(d.message || "본사에 충전 요청을 보냈어요."); onClose(); }
      else setNotice(d.error || "충전 요청을 보내지 못했어요.");
    } catch {
      setNotice("충전 요청을 보내지 못했어요.");
    } finally {
      setRequesting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={info?.debt ? "자체 송출 미납 결제" : "자체 송출 포인트 충전"} description="1P = 1원이에요. 카드 결제는 부가세 10%가 더해져요." size="md">
      <div className="space-y-4" data-testid="live-point-charge-dialog">
        {error && <p className="text-sm text-red-600">{error}</p>}
        {!info && !error && <div className="py-6 text-center"><Loader2 className="w-5 h-5 animate-spin inline text-gray-400" /></div>}
        {info && (
          <>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-xl bg-gray-50 px-3 py-2">
                <p className="text-[11px] text-gray-500">지금 잔액</p>
                <p className={`font-bold ${info.balance < 0 ? "text-red-600" : "text-gray-900"}`}>{pt(info.balance)}</p>
              </div>
              <div className={`rounded-xl px-3 py-2 ${info.debt ? "bg-red-50" : "bg-gray-50"}`}>
                <p className="text-[11px] text-gray-500">미납</p>
                <p className={`font-bold ${info.debt ? "text-red-600" : "text-gray-900"}`}>{info.debt ? pt(info.debt) : "없음"}</p>
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-gray-700 mb-2">충전할 금액</p>
              <div className="grid grid-cols-3 gap-2">
                {info.presets.map((p) => (
                  <button key={p} type="button" onClick={() => { setAmount(p); setCustom(""); }}
                    className={`rounded-lg border px-2 py-2 text-sm font-semibold ${!custom && amount === p ? "border-brand-500 bg-brand-50 text-brand-800" : "border-gray-200 text-gray-700 hover:bg-gray-50"}`}>
                    {p.toLocaleString()}원
                  </button>
                ))}
                <input value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^0-9]/g, "").slice(0, 8))} inputMode="numeric" placeholder="직접 입력" aria-label="충전 금액 직접 입력"
                  className={`rounded-lg border px-2 py-2 text-sm text-right ${custom ? "border-brand-500" : "border-gray-200"}`} />
              </div>
              {custom && !validAmount && <p className="mt-1 text-[11px] text-red-600">{info.min.toLocaleString()}원 이상 {info.max.toLocaleString()}원 이하, 1,000원 단위로 입력해 주세요.</p>}
            </div>

            <div className="rounded-xl border border-gray-100 px-3 py-2.5 text-sm space-y-1" data-testid="live-point-charge-quote">
              <div className="flex justify-between"><span className="text-gray-500">충전 포인트</span><b>{validAmount ? pt(chosen) : "-"}</b></div>
              <div className="flex justify-between"><span className="text-gray-500">부가세(10%)</span><span>{validAmount ? won(vat) : "-"}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">카드 결제 금액</span><b className="text-brand-700">{validAmount ? won(chosen + vat) : "-"}</b></div>
              <div className="flex justify-between text-xs pt-1 border-t border-gray-100"><span className="text-gray-500">충전 뒤 잔액</span><span className={after < info.minStartPoints ? "text-red-600 font-semibold" : "text-gray-700"}>{validAmount ? pt(after) : "-"}</span></div>
              {validAmount && after < info.minStartPoints && (
                <p className="text-[11px] text-red-600">새 방송을 시작하려면 충전 뒤 잔액이 {pt(info.minStartPoints)} 이상이어야 해요.</p>
              )}
            </div>

            {notice && <p className="text-sm text-red-600" role="alert">{notice}</p>}

            <div className="space-y-2">
              <button type="button" onClick={payCard} disabled={!info.cardReady || !validAmount || paying}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 py-3 text-sm font-bold text-white hover:bg-brand-600 disabled:opacity-50" data-testid="live-point-card-pay">
                {paying ? <Loader2 size={16} className="animate-spin" /> : <CreditCard size={16} />}
                {validAmount ? `${won(chosen + vat)} 카드로 결제하기` : "카드로 결제하기"}
              </button>
              {!info.cardReady && <p className="text-[11px] text-gray-500 text-center">카드 결제 연결을 준비하고 있어요. 지금은 아래 계좌 입금 요청을 이용해 주세요.</p>}
              <button type="button" onClick={requestTransfer} disabled={requesting}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50" data-testid="live-point-transfer-request">
                {requesting ? <Loader2 size={15} className="animate-spin" /> : <Landmark size={15} />}
                계좌 입금으로 충전 요청{info.openRequest ? " (이미 요청함)" : ""}
              </button>
              <p className="text-[11px] text-gray-400 text-center">계좌 입금 요청은 본사가 입금을 확인한 뒤 포인트를 넣어 드려요.</p>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** [충전하기]·[결제하기] 버튼 — 누르면 충전 창을 연다 */
export function LivePointChargeButton({ kind = "charge", label, className, testId }: { kind?: "charge" | "debt"; label?: string; className: string; testId?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className} data-testid={testId ?? `point-${kind}-request`}>
        {label ?? (kind === "debt" ? "결제하기" : "충전하기")}
      </button>
      <LivePointChargeDialog open={open} onClose={() => setOpen(false)} kind={kind} />
    </>
  );
}

/** 카드 결제 뒤 돌아온 화면에서 결과를 알려 준다(?pointCharge=success|fail) */
export function LivePointChargeReturnNotice({ onDone }: { onDone?: () => void }) {
  const toast = useToast();
  const done = useCallback(() => onDone?.(), [onDone]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const r = params.get("pointCharge");
    if (!r) return;
    if (r === "success") toast.success(`카드 결제가 끝났어요. ${Number(params.get("points") || 0).toLocaleString()}P가 충전됐어요.`);
    else toast.error(params.get("msg") || "카드 결제가 완료되지 않았어요.");
    for (const k of ["pointCharge", "points", "msg"]) params.delete(k);
    const q = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (q ? `?${q}` : ""));
    done();
  }, [toast, done]);
  return null;
}
