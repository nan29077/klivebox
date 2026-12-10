"use client";

import { useState } from "react";
import { Loader2, QrCode, ShieldCheck, EyeOff } from "lucide-react";

/**
 * OTP QR 다시 보기 — 이미 등록된 최고관리자 계정의 비밀키 QR 을 다시 띄운다.
 * 다른 관리자 휴대폰이나 추가 기기에 같은 OTP 를 등록할 때 쓴다.
 * 비밀키 노출이라 현재 OTP 코드를 한 번 더 확인하고, 화면을 닫으면 QR 을 지운다.
 */
export default function OtpQrReveal() {
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ qrDataUrl: string; manualKey: string; account: string } | null>(null);

  const reveal = async () => {
    setError(null);
    if (code.replace(/\D/g, "").length !== 6) {
      setError("OTP 6자리를 입력해 주세요.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/admin/otp-qr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "QR 을 불러오지 못했습니다.");
      setResult(data);
      setCode("");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="bg-white rounded-xl border border-gray-100 p-4">
      <div className="flex items-center gap-2 mb-1">
        <ShieldCheck size={16} className="text-gray-700" />
        <h2 className="text-sm font-bold text-gray-900">OTP QR 다시 보기</h2>
      </div>
      <p className="text-[11px] text-gray-400 mb-3">
        다른 관리자 휴대폰이나 추가 기기에 이 계정의 Google OTP 를 등록할 때 사용합니다. 기존에 등록한 기기의 코드는 그대로 유효합니다.
        비밀키가 노출되는 화면이므로 현재 OTP 코드를 한 번 더 확인합니다.
      </p>

      {!result ? (
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-[11px] font-medium text-gray-700 mb-1.5">현재 OTP 코드</label>
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              onKeyDown={(e) => e.key === "Enter" && reveal()}
              placeholder="000000"
              className="w-36 border border-gray-200 rounded-lg px-3 py-2 text-sm font-mono tracking-[0.3em] text-center focus:outline-none focus:ring-2 focus:ring-brand-400/30"
            />
          </div>
          <button
            type="button"
            onClick={reveal}
            disabled={loading}
            className="inline-flex items-center gap-2 bg-gray-900 text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-gray-800 disabled:opacity-60 transition-colors"
          >
            {loading ? <Loader2 size={16} className="animate-spin" /> : <QrCode size={16} />}
            QR 보기
          </button>
          <p className="basis-full text-[10px] text-gray-400">
            방금 로그인에 쓴 코드는 재사용이 막혀 있으니, 앱에서 다음 코드(30초 뒤)를 입력하세요.
          </p>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row gap-4 items-start">
          <img src={result.qrDataUrl} alt="OTP QR" className="w-[200px] h-[200px] rounded-lg border border-gray-100" />
          <div className="text-xs text-gray-600 space-y-2 leading-relaxed">
            <p>
              추가할 사람의 휴대폰에서 <b>Google Authenticator</b> 를 열고 <b>+ → QR 코드 스캔</b> 으로 이 QR 을 찍으면 됩니다.
              등록 후 두 기기의 코드가 같은지 확인하세요.
            </p>
            <p>
              계정: <span className="font-mono">{result.account}</span>
            </p>
            <p>
              카메라를 못 쓰면 수동 입력 키:
              <br />
              <span className="font-mono text-[13px] tracking-wider text-gray-800 select-all">{result.manualKey}</span>
              <br />
              <span className="text-[10px] text-gray-400">(계정명 K LIVE BOX, 시간 기반, 6자리)</span>
            </p>
            <button
              type="button"
              onClick={() => setResult(null)}
              className="inline-flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-800 mt-1"
            >
              <EyeOff size={13} /> QR 닫기
            </button>
          </div>
        </div>
      )}

      {error && <p className="mt-3 text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2 inline-block">{error}</p>}
    </section>
  );
}
