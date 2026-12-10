"use client";

// 인플루언서·바이어(K 라이브 박스: 브랜드사) 가입 신청 공용 입력 (가입 화면·가입 신청 화면이 함께 쓴다) — 2026-11-23
// 총판·파트너는 최고관리자가 직접 만든다(가입 신청 없음)
import { AGENCY_LABEL, AGENCY_MODE, BRAND_ACCOUNTS_ENABLED, BRAND_LABEL, DISTRIBUTOR_LABEL, OCCUPATIONS, PARTNER_LABEL, SELLER_SERVICE_NAME, SELLER_UNIFIED } from "@/lib/accountLabels";

export type AccountTypeKey = "INFLUENCER" | "BUYER";

/** 유형 카드 — 고르면 한 줄 설명이 보인다 */
export function accountTypes(mallName: string, _middleLabel?: string): { key: AccountTypeKey; title: string; desc: string }[] {
  const influencer = { key: "INFLUENCER" as const, title: SELLER_UNIFIED ? "셀러" : BRAND_ACCOUNTS_ENABLED ? "인플루언서" : "셀러", desc: SELLER_UNIFIED ? `쿠폰·추천 링크로 내 고객에게 ${mallName} 상품을 소개하고 판매 수익을 받아요. 라이브 판매(${SELLER_SERVICE_NAME})는 승인 후 셀러 대시보드에서 따로 셀러 승인을 신청하면 돼요.` : `내 채널 구독자에게 쿠폰·추천 링크로 ${mallName} 상품을 소개하고 판매 수익을 받아요. 나중에 셀러 신청도 할 수 있어요.` };
  // K 라이브 박스·K 브랜드몰은 브랜드사(바이어) 가입을 받지 않는다(2026-11-23) — 상품은 본사가 직접·API로 등록
  if (!BRAND_ACCOUNTS_ENABLED) return [influencer];
  return [influencer, { key: "BUYER", title: BRAND_LABEL, desc: `브랜드사로서 ${mallName}에 상품을 공급하고, 판매된 만큼 정산을 받아요.` }];
}

const input = "h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900";

export function TypePicker({
  types,
  value,
  onChange,
}: {
  types: ReturnType<typeof accountTypes>;
  value: AccountTypeKey | null;
  onChange: (t: AccountTypeKey) => void;
}) {
  const sel = types.find((t) => t.key === value);
  return (
    <div>
      <div className={`grid ${types.length > 1 ? "grid-cols-2" : "grid-cols-1"} gap-2`} role="radiogroup" aria-label="가입 유형">
        {types.map((t) => (
          <button
            key={t.key}
            type="button"
            role="radio"
            aria-checked={value === t.key}
            onClick={() => onChange(t.key)}
            className={`h-12 rounded-xl border text-[15px] font-bold transition ${value === t.key ? "border-[#0050c8] bg-[#eef4ff] text-[#0050c8] ring-2 ring-[#0050c8]/20" : "border-gray-200 bg-white text-gray-800 hover:border-gray-300"}`}
            data-testid={`type-${t.key}`}
          >
            {t.title}
          </button>
        ))}
      </div>
      <p className="mt-2 min-h-[20px] text-[13px] text-gray-700" aria-live="polite" data-testid="type-desc">
        {sel ? sel.desc : "가입할 계정 유형을 골라 주세요."}
      </p>
    </div>
  );
}

/** 유형별 정보 + 정산 정보 */
export function ApplicationFields({
  type,
  title,
  f,
  set,
}: {
  type: AccountTypeKey;
  title: string;
  f: Record<string, string>;
  set: (k: string, v: string) => void;
}) {
  return (
    <>
      <fieldset className="grid gap-3 md:grid-cols-2">
        <legend className="mb-2 text-sm font-bold text-gray-900">{title} 정보</legend>
        {type === "INFLUENCER" && SELLER_UNIFIED && (
          <label className="text-xs text-gray-600 md:col-span-2">
            하는 일 *
            <select className={input} value={f.occupation ?? ""} onChange={(e) => set("occupation", e.target.value)} name="occupation" data-testid="occupation">
              <option value="">골라 주세요</option>
              {OCCUPATIONS.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </label>
        )}
        {type === "INFLUENCER" && (
          <>
            <label className="text-xs text-gray-600 md:col-span-2">활동 채널 주소 {!SELLER_UNIFIED || !f.occupation || f.occupation === "인플루언서" ? "*" : "(선택)"} (유튜브·인스타그램 등)<input className={input} placeholder="https://" value={f.channelUrl ?? ""} onChange={(e) => set("channelUrl", e.target.value)} name="channelUrl" /></label>
            <label className="text-xs text-gray-600">채널 이름<input className={input} value={f.channelName ?? ""} onChange={(e) => set("channelName", e.target.value)} name="channelName" /></label>
            <label className="text-xs text-gray-600">구독자(팔로워) 수 {!SELLER_UNIFIED || !f.occupation || f.occupation === "인플루언서" ? "*" : "(선택)"}<input className={input} inputMode="numeric" value={f.subscribers ?? ""} onChange={(e) => set("subscribers", e.target.value)} name="subscribers" /></label>
          </>
        )}
        {type === "BUYER" && (
          <>
            <label className="text-xs text-gray-600">브랜드명 *<input className={input} value={f.brandName ?? ""} onChange={(e) => set("brandName", e.target.value)} name="brandName" /></label>
            <label className="text-xs text-gray-600">상호(회사명) *<input className={input} value={f.companyName ?? ""} onChange={(e) => set("companyName", e.target.value)} name="companyName" /></label>
            <label className="text-xs text-gray-600">담당자 이름 *<input className={input} value={f.managerName ?? ""} onChange={(e) => set("managerName", e.target.value)} name="managerName" /></label>
            <label className="text-xs text-gray-600">사업자등록번호<input className={input} inputMode="numeric" value={f.businessNo ?? ""} onChange={(e) => set("businessNo", e.target.value)} name="businessNo" /></label>
            <label className="text-xs text-gray-600 md:col-span-2">주요 상품<input className={input} placeholder="예) 스킨케어·색조 화장품" value={f.mainProducts ?? ""} onChange={(e) => set("mainProducts", e.target.value)} name="mainProducts" /></label>
          </>
        )}
        {AGENCY_MODE ? (
          <label className="text-xs text-gray-600 md:col-span-2">
            {AGENCY_LABEL} 코드 (선택 — {AGENCY_LABEL}를 통해 가입하면 받은 코드를 넣어 주세요. 없으면 비워 두세요)
            <input className={`${input} uppercase`} placeholder="예) A7K2QX" value={f.agencyCode ?? ""} onChange={(e) => set("agencyCode", e.target.value)} name="agencyCode" data-testid="agency-code" />
          </label>
        ) : (
          <label className="text-xs text-gray-600 md:col-span-2">소속 코드 (선택 — {DISTRIBUTOR_LABEL}·{PARTNER_LABEL}에게 받은 코드)<input className={`${input} uppercase`} placeholder="예) P7K2QX" value={f.partnerCode ?? ""} onChange={(e) => set("partnerCode", e.target.value)} name="partnerCode" /></label>
        )}
      </fieldset>
      <p className="text-xs text-gray-500">정산 계좌 등 정산 정보는 승인 후 관리자가 따로 등록해요.</p>
    </>
  );
}
