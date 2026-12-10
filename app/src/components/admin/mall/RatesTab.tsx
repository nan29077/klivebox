"use client";

import { useEffect, useState } from "react";
import { api, Btn, Card, ErrorNote, Field, inputCls, useResource } from "./shared";
import type { MallRates } from "@/lib/mall/rates";
import { worstCaseMargin } from "@/lib/mall/pricing";

const FIELDS: { key: keyof MallRates; label: string; unit: string; hint: string; group: string }[] = [
  { group: "셀러 단계 (셀러가 데려온 회원)", key: "captainDiscountRate", label: "할인율", unit: "%", hint: "셀러 쿠폰·코드로 가입한 회원(A)의 할인. 셀러별로 따로 정하면 그 값이 우선" },
  { group: "셀러 단계 (셀러가 데려온 회원)", key: "captainCommissionRate", label: "셀러 적립률", unit: "%", hint: "A가 산 상품금액(할인 후, 배송비 제외) 기준. 셀러별 지정값 우선" },
  { group: "셀러 본인 구매", key: "sellerSelfDiscountRate", label: "셀러 본인 구매 할인율", unit: "%", hint: "셀러 계정으로 몰에서 살 때. 셀러별 지정값 우선. 적립 없음" },
  { group: "인플루언서 기본 수익률 (개인별 값 우선)", key: "influencerCommissionRate", label: "인플루언서 기본 수익률", unit: "%", hint: "인플루언서가 데려온 회원 구매액(할인 후, 배송비 제외) 기준. 가입 승인·계정 화면에서 개인별로 정하거나 위 계정(총판·파트너)이 정하면 그 값이 우선" },
  { group: "2차 추천 적립 (구매자가 구매자를 데려옴 · 기본 꺼짐)", key: "crewRewardEnabled", label: "2차 추천 적립 사용", unit: "켬/끔", hint: "켜면 회원이 자기 초대 코드로 다른 회원을 데려올 수 있고, 아래 할인·포인트가 적용돼요" },
  { group: "2차 추천 적립 (구매자가 구매자를 데려옴 · 기본 꺼짐)", key: "crewDiscountRate", label: "2차 추천 회원 할인율", unit: "%", hint: "켜져 있을 때만 적용" },
  { group: "2차 추천 적립 (구매자가 구매자를 데려옴 · 기본 꺼짐)", key: "crewPointRate", label: "초대한 회원 포인트 적립률", unit: "%", hint: "구매 확정 때 초대한 회원에게 포인트 적립. 켜져 있을 때만" },
  { group: "배송·기타", key: "defaultShippingFee", label: "기본 배송비", unit: "원", hint: "상품별 배송비가 더 크면 그 값을 써요" },
  { group: "배송·기타", key: "freeShippingThreshold", label: "무료배송 기준 상품금액", unit: "원", hint: "0이면 무료배송 없음" },
  { group: "배송·기타", key: "minMarginRate", label: "최소 본사 마진율 경고 기준", unit: "%", hint: "이보다 마진이 낮은 상품은 상품 목록에서 경고" },
  { group: "배송·기타", key: "pointExpiryDays", label: "포인트 유효기간", unit: "일", hint: "0 = 소멸 없음. 정하면 그 기간이 지난 포인트가 자동으로 소멸돼요(먼저 쌓인 것부터)" },
];

export default function RatesTab() {
  const { data, error, reload } = useResource<{ rates: MallRates }>("rates");
  const [form, setForm] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data) setForm(Object.fromEntries(Object.entries(data.rates).map(([k, v]) => [k, String(v)])));
  }, [data]);
  const preview = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, Number(v) || 0])) as MallRates;
  const sample = form.captainDiscountRate !== undefined ? worstCaseMargin(30000, 15000, preview) : null;
  const groups = [...new Set(FIELDS.map((f) => f.group))];

  const save = async () => {
    if (!confirm("비율을 저장할까요? 새 주문부터 바로 적용돼요.")) return;
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      await api("rates", { method: "PUT", body: Object.fromEntries(Object.entries(form).map(([k, v]) => [k, Number(v)])) });
      setMsg("저장했어요.");
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <ErrorNote error={error || err} />
      <Card title="공통 할인·적립 비율" actions={<Btn onClick={save} disabled={busy || !data}>저장</Btn>}>
        <p className="mb-4 text-xs text-gray-600">셀러별로 따로 정한 값(셀러별 비율 탭)이 있으면 그 값이 먼저 적용돼요. 바꾼 비율은 다음 주문부터 적용되고, 이미 주문한 건은 그대로예요.</p>
        <div className="space-y-5">
          {groups.map((g) => (
            <div key={g}>
              <p className="mb-2 text-sm font-bold text-gray-900">{g}</p>
              <div className="grid gap-4 md:grid-cols-2">
                {FIELDS.filter((f) => f.group === g).map((f) => (
                  <Field key={f.key} label={`${f.label} (${f.unit})`} hint={f.hint}>
                    {f.key === "crewRewardEnabled" ? (
                      <select className={inputCls} value={form[f.key] === "1" ? "1" : "0"} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>
                        <option value="0">끔 (기본)</option>
                        <option value="1">켬</option>
                      </select>
                    ) : (
                      <input className={inputCls} inputMode="decimal" value={form[f.key] ?? ""} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                    )}
                  </Field>
                ))}
              </div>
            </div>
          ))}
        </div>
        {msg && <p className="mt-3 text-sm font-semibold text-[#0050c8]">{msg}</p>}
      </Card>
      {sample && (
        <Card title="예시로 확인하기 (정상가 30,000원 · 공급가 15,000원)">
          <ul className="space-y-1 text-sm text-gray-800">
            <li>· 셀러가 데려온 회원 구매가 {(30000 - Math.floor((30000 * preview.captainDiscountRate) / 100)).toLocaleString()}원 → 셀러 적립 {Math.floor(((30000 - Math.floor((30000 * preview.captainDiscountRate) / 100)) * preview.captainCommissionRate) / 100).toLocaleString()}원</li>
            <li>· 셀러 본인 구매가 {(30000 - Math.floor((30000 * preview.sellerSelfDiscountRate) / 100)).toLocaleString()}원 (적립 없음)</li>
            <li>· 가장 불리한 경우 본사 마진 <b className={sample.warn ? "text-[#c2185b]" : "text-[#0050c8]"}>{sample.margin.toLocaleString()}원 ({sample.marginRate}%)</b></li>
          </ul>
          <p className="mt-3 text-xs text-gray-500">할인과 셀러 적립은 모두 본사가 부담해요. 적립은 셀러가 데려온 회원 구매에만 지급하고, 본인 구매에는 지급하지 않아요. (회원끼리 초대하는 2차 추천 적립은 기본 꺼짐 — 위 스위치로 켤 수 있어요)</p>
        </Card>
      )}
    </div>
  );
}
