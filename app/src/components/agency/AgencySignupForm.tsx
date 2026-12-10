"use client";
// K 라이브 박스 회원가입 › 에이전시 가입 신청 (2026-11-28)
// 신청 → 최고관리자 승인 → 에이전시 코드가 켜지고 에이전시 화면(/agency)에 로그인. 정산 계좌는 승인 후 설정에서 입력.
import Link from "next/link";
import { useState } from "react";
import { AGENCY_LABEL, SELLER_SERVICE_NAME } from "@/lib/accountLabels";
import OrgOccupationField from "@/components/account/OrgOccupationField";
import BizNumberField from "@/components/account/BizNumberField";
import { checkBizNumber } from "@/lib/bizNumber";
import { composeOrgOccupation, orgOccupationError, type OrgOccupationPick } from "@/lib/orgOccupation";

const input = "input-field text-sm py-2.5";
const label = "block text-xs font-semibold text-gray-600 mb-1.5";

export default function AgencySignupForm() {
  const [f, setF] = useState({ agencyName: "", managerName: "", phone: "", email: "", password: "", passwordConfirm: "", bizNumber: "", settleMethod: "INVOICE", intro: "", partnerCode: "" });
  const [donePartner, setDonePartner] = useState<string | null>(null);
  const [occ, setOcc] = useState<OrgOccupationPick>({ choice: "", other: "" });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  if (done)
    return (
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 text-center" data-testid="agency-apply-done">
        <h2 className="text-lg font-bold text-gray-900 mb-2">{AGENCY_LABEL} 가입 신청을 받았어요</h2>
        <p className="text-sm text-gray-600 leading-relaxed">
          {donePartner ? `${donePartner} 파트너가 확인한 뒤 승인하면` : "최고관리자가 확인한 뒤 승인하면"}, 가입한 이메일로 로그인해 {AGENCY_LABEL} 화면을 쓸 수 있어요.
          <br />
          승인 전에 로그인하면 진행 상태를 볼 수 있어요.
        </p>
        <div className="bg-brand-50 rounded-xl p-4 my-5 text-left text-[12px] text-brand-700 space-y-1">
          <p>• 승인되면 {AGENCY_LABEL} 코드와 셀러 가입 링크가 켜져요</p>
          <p>• {donePartner ? `${donePartner} 파트너 소속 셀러 매출의 수수료는 그 파트너가 정한 %로 받아요` : "소속 셀러 매출의 수수료를 정산해요(수수료율은 최고관리자가 정해요)"}</p>
          <p>• 정산 계좌는 승인 후 {AGENCY_LABEL} 화면 › 설정에서 입력해요</p>
        </div>
        <Link href="/auth/login?for=business&callbackUrl=%2Fagency" className="btn-primary w-full py-3 text-sm inline-block text-center" data-strong>
          로그인 화면으로
        </Link>
      </div>
    );

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5" data-testid="agency-apply-form">
      <p className="mb-4 rounded-xl bg-gray-50 px-3 py-2.5 text-[12px] leading-relaxed text-gray-600">
        {AGENCY_LABEL} 회사(단체)가 직접 가입해 {AGENCY_LABEL} 계정을 만들어요. 승인되면 셀러를 모집·등록하고, 소속 셀러 매출에 따라 수수료를 받아요. 파트너 코드를 넣으면 <b>그 파트너</b>가, 비워 두면 <b>최고관리자</b>가 가입을 승인해요.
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
            const r = await fetch("/api/agency/apply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, occupation: composeOrgOccupation(occ), phone: f.phone.replace(/[^0-9]/g, "") }) });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) return setError(j.error || "신청하지 못했어요. 잠시 후 다시 시도해 주세요.");
            setDonePartner(j.partnerName ?? null);
            setDone(true);
          } catch {
            setError("네트워크 오류가 발생했어요.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <label className={label}>{AGENCY_LABEL} 이름 <span className="text-red-500">*</span></label>
          <input className={input} value={f.agencyName} onChange={(e) => setF({ ...f, agencyName: e.target.value })} placeholder="예) 대한인플루언서협회" required data-testid="agency-apply-name" />
        </div>
        <OrgOccupationField value={occ} onChange={setOcc} testid="agency-apply" inputClass={input} labelClass={label} />
        {/* 2026-11-28 파트너 가입과 같은 순서·모양: 담당자·연락처 → 사업자번호 → 이메일 → 비밀번호 */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={label}>담당자 이름 <span className="text-red-500">*</span></label>
            <input className={input} value={f.managerName} onChange={(e) => setF({ ...f, managerName: e.target.value })} required data-testid="agency-apply-manager" />
          </div>
          <div>
            <label className={label}>연락처(휴대폰) <span className="text-red-500">*</span></label>
            <input className={input} type="tel" inputMode="numeric" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="01012345678" required data-testid="agency-apply-phone" />
          </div>
        </div>
        <BizNumberField value={f.bizNumber} onChange={(v) => setF({ ...f, bizNumber: v })} testid="agency-apply" inputClass={input} labelClass={label} />
        <div>
          <label className={label}>이메일(로그인 아이디) <span className="text-red-500">*</span></label>
          <input className={input} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="email@example.com" required data-testid="agency-apply-email" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={label}>비밀번호 <span className="text-red-500">*</span></label>
            <input className={input} type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} minLength={8} placeholder="8자 이상" autoComplete="new-password" required data-testid="agency-apply-pw" />
          </div>
          <div>
            <label className={label}>비밀번호 확인 <span className="text-red-500">*</span></label>
            <input className={input} type="password" value={f.passwordConfirm} onChange={(e) => setF({ ...f, passwordConfirm: e.target.value })} autoComplete="new-password" required data-testid="agency-apply-pw2" />
          </div>
        </div>
        {/* 2026-12-08 소속 파트너 코드(선택) — 넣으면 그 파트너가 가입과 소속을 함께 승인 */}
        <div>
          <label className={label}>파트너 코드 <span className="text-gray-400 font-normal">(선택)</span></label>
          <input className={`${input} font-mono uppercase`} value={f.partnerCode} onChange={(e) => setF({ ...f, partnerCode: e.target.value })} placeholder="소속될 파트너에게 받은 코드" data-testid="agency-apply-partner-code" />
          <p className="mt-1 text-[11px] leading-relaxed text-gray-500">
            넣으면 그 파트너 소속 {AGENCY_LABEL}로 신청돼요. <b>그 파트너가 승인</b>하면 가입과 소속이 함께 완료되고, 수수료(판매가 기준 %)도 파트너가 정해요. 비워 두면 최고관리자가 승인하는 독립 {AGENCY_LABEL}로 가입하고, 나중에 {AGENCY_LABEL} 화면 › 파트너 지정에서 여러 파트너에 소속될 수 있어요.
          </p>
        </div>
        {/* 에이전시에만 있는 항목 */}
        <div>
          <label className={label}>정산 방식</label>
          <select className={input} value={f.settleMethod} onChange={(e) => setF({ ...f, settleMethod: e.target.value })} data-testid="agency-apply-settle">
            <option value="INVOICE">계산서 발행</option>
            <option value="DONATION">기부 처리(공공기관 등)</option>
            <option value="OTHER">기타</option>
          </select>
        </div>
        <div>
          <label className={label}>소개 <span className="text-gray-400 font-normal">(선택 — 함께하는 셀러 규모·분야 등)</span></label>
          <textarea className={`${input} h-20`} value={f.intro} onChange={(e) => setF({ ...f, intro: e.target.value })} maxLength={500} />
        </div>
        <label className="flex items-start gap-2 text-[12px] text-gray-600">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-500" checked={agree} onChange={(e) => setAgree(e.target.checked)} data-testid="agency-apply-agree" />
          <span>가입 심사·정산을 위해 {AGENCY_LABEL} 이름·담당자·연락처·이메일·사업자번호를 수집·이용하는 데 동의해요. (필수)</span>
        </label>
        {error && <p className="text-xs text-red-500 bg-red-50 px-3 py-2 rounded-lg" data-testid="agency-apply-error">{error}</p>}
        <button type="submit" disabled={busy} data-strong className="w-full py-3 bg-gray-900 text-white text-sm font-semibold rounded-xl hover:bg-gray-800 transition-colors disabled:opacity-50" data-testid="agency-apply-submit">
          {busy ? "신청 중..." : `${AGENCY_LABEL} 가입 신청`}
        </button>
      </form>
    </div>
  );
}
