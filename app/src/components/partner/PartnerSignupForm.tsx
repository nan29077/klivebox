"use client";
// K 라이브 박스 회원가입 › 파트너 가입 신청 (2026-11-28)
// 신청 → 최고관리자 승인 → 파트너 화면 이용. 정산 계좌는 가입 뒤 파트너 › 설정에서 입력.
import Link from "next/link";
import { useState } from "react";
import { PARTNER_LABEL, SELLER_SERVICE_NAME } from "@/lib/accountLabels";
import OrgOccupationField from "@/components/account/OrgOccupationField";
import BizNumberField from "@/components/account/BizNumberField";
import { checkBizNumber } from "@/lib/bizNumber";
import { composeOrgOccupation, orgOccupationError, type OrgOccupationPick } from "@/lib/orgOccupation";

const input = "input-field text-sm py-2.5";
const label = "block text-xs font-semibold text-gray-600 mb-1.5";

export default function PartnerSignupForm() {
  const [f, setF] = useState({ companyName: "", managerName: "", phone: "", email: "", password: "", passwordConfirm: "", bizNumber: "" });
  const [occ, setOcc] = useState<OrgOccupationPick>({ choice: "", other: "" });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  if (done)
    return (
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 text-center" data-testid="partner-apply-done">
        <h2 className="text-lg font-bold text-gray-900 mb-2">{PARTNER_LABEL} 가입 신청을 받았어요</h2>
        <p className="text-sm text-gray-600 leading-relaxed">
          최고관리자가 확인한 뒤 승인하면 {PARTNER_LABEL} 화면을 모두 쓸 수 있어요.
          <br />
          지금 로그인하면 진행 상태를 보고, 정산 계좌를 미리 넣어 둘 수 있어요.
        </p>
        <div className="bg-brand-50 rounded-xl p-4 my-5 text-left text-[12px] text-brand-700 space-y-1">
          <p>• 승인되면 {PARTNER_LABEL} 코드·셀러 가입 링크, 상품 등록, 소속 셀러 관리가 열려요</p>
          <p>• 정산 계좌는 로그인 후 {PARTNER_LABEL} › 설정 › 정산 계좌에서 입력해요</p>
          <p>• 보통 1~2 영업일 안에 처리돼요</p>
        </div>
        <Link href="/auth/login?for=business&callbackUrl=%2Fmiddle" className="btn-primary w-full py-3 text-sm inline-block text-center" data-strong>
          로그인 화면으로
        </Link>
      </div>
    );

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5" data-testid="partner-apply-form">
      <p className="mb-4 rounded-xl bg-gray-50 px-3 py-2.5 text-[12px] leading-relaxed text-gray-600">
        {PARTNER_LABEL}는 셀러를 소속으로 두고 상품을 공급하거나, 소속 셀러 판매 수익을 함께 나눠요. 가입 신청 후 <b>최고관리자 승인</b>이 필요해요. 정산 계좌는 가입 후 설정에서 넣어요.
      </p>
      <form
        className="space-y-3.5"
        autoComplete="off"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          if (f.password !== f.passwordConfirm) return setError("비밀번호가 일치하지 않아요.");
          const occErr = orgOccupationError(occ);
          if (occErr) return setError(occErr);
          const biz = checkBizNumber(f.bizNumber);
          if (!biz.ok) return setError(biz.error);
          if (!agree) return setError("개인정보 수집·이용에 동의해 주세요.");
          setBusy(true);
          try {
            const r = await fetch("/api/partner/apply", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...f, occupation: composeOrgOccupation(occ), phone: f.phone.replace(/[^0-9]/g, ""), bizNumber: f.bizNumber.replace(/[^0-9]/g, "") }),
            });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) return setError(j.error || "신청하지 못했어요. 잠시 후 다시 시도해 주세요.");
            setDone(true);
          } catch {
            setError("네트워크 오류가 발생했어요.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <label className={label}>회사명 <span className="text-red-500">*</span></label>
          <input className={input} value={f.companyName} onChange={(e) => setF({ ...f, companyName: e.target.value })} placeholder="예) 이십세기MCN" required data-testid="partner-apply-company" />
        </div>
        <OrgOccupationField value={occ} onChange={setOcc} testid="partner-apply" inputClass={input} labelClass={label} />
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={label}>담당자 이름 <span className="text-red-500">*</span></label>
            <input className={input} value={f.managerName} onChange={(e) => setF({ ...f, managerName: e.target.value })} required data-testid="partner-apply-manager" />
          </div>
          <div>
            <label className={label}>연락처(휴대폰) <span className="text-red-500">*</span></label>
            <input className={input} type="tel" inputMode="numeric" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="01012345678" required data-testid="partner-apply-phone" />
          </div>
        </div>
        <BizNumberField value={f.bizNumber} onChange={(v) => setF({ ...f, bizNumber: v })} testid="partner-apply" inputClass={input} labelClass={label} />
        <div>
          <label className={label}>이메일(로그인 아이디) <span className="text-red-500">*</span></label>
          <input className={input} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="email@example.com" required data-testid="partner-apply-email" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={label}>비밀번호 <span className="text-red-500">*</span></label>
            <input className={input} type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} minLength={8} placeholder="8자 이상" autoComplete="new-password" required data-testid="partner-apply-pw" />
          </div>
          <div>
            <label className={label}>비밀번호 확인 <span className="text-red-500">*</span></label>
            <input className={input} type="password" value={f.passwordConfirm} onChange={(e) => setF({ ...f, passwordConfirm: e.target.value })} autoComplete="new-password" required data-testid="partner-apply-pw2" />
          </div>
        </div>
        <label className="flex items-start gap-2 text-[12px] text-gray-600">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-500" checked={agree} onChange={(e) => setAgree(e.target.checked)} data-testid="partner-apply-agree" />
          <span>가입 심사·정산을 위해 회사명·담당자·연락처·이메일·사업자번호를 수집·이용하는 데 동의해요. (필수)</span>
        </label>
        {error && <p className="text-xs text-red-500 bg-red-50 px-3 py-2 rounded-lg" data-testid="partner-apply-error">{error}</p>}
        <button type="submit" disabled={busy} data-strong className="w-full py-3 bg-gray-900 text-white text-sm font-semibold rounded-xl hover:bg-gray-800 transition-colors disabled:opacity-50" data-testid="partner-apply-submit">
          {busy ? "신청 중..." : `${PARTNER_LABEL} 가입 신청`}
        </button>
        <p className="text-center text-[11px] text-gray-400">{SELLER_SERVICE_NAME} {PARTNER_LABEL} 계정은 최고관리자가 직접 만들어 줄 수도 있어요.</p>
      </form>
    </div>
  );
}
