"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 폐쇄몰에도 올리기 (2026-12-03)
 *  - 최고관리자(K 라이브 박스는 브랜드도) 상품 등록·수정 화면에서 같이 쓴다.
 *  - 이름·사진·설명·옵션은 상품을 그대로 따라가고, 재고는 같이 쓴다.
 *  - 폐쇄몰 가격(정상가·공급가·배송비·라이브 특가)은 처음에 상품 값으로 채워 두고, 그다음부터는 따로 고친다.
 *  - 쓸 수 없는 계정이면 아무것도 그리지 않는다.
 */
export type MallLinkPayload = {
  enabled: boolean;
  listPrice: string;
  supplyPrice: string;
  shippingFee: string;
  categoryId: string;
  livePrice: string;
};

type Category = { id: string; name: string; parentId: string | null };

export default function ProductMallLinkField({
  productId,
  defaultListPrice,
  defaultSupplyPrice,
  defaultShippingFee,
  isBrand,
  onChange,
}: {
  productId?: string | null;
  defaultListPrice: string;
  defaultSupplyPrice?: string;
  defaultShippingFee: string;
  isBrand?: boolean;
  /** 보낼 값. undefined면 폐쇄몰 칸을 보내지 않는다(수정 화면에서 손대지 않았을 때 = 이름·사진 등만 맞춤) */
  onChange: (v: MallLinkPayload | undefined) => void;
}) {
  const [allowed, setAllowed] = useState(false);
  const [mallName, setMallName] = useState("폐쇄몰");
  const [categories, setCategories] = useState<Category[]>([]);
  const [linkedExists, setLinkedExists] = useState(false);
  const [v, setV] = useState<MallLinkPayload>({ enabled: false, listPrice: "", supplyPrice: "", shippingFee: "", categoryId: "", livePrice: "" });
  const filled = useRef(false); // 상품 값으로 한 번 채웠는지
  const touched = useRef(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/products/mall-link${productId ? `?productId=${encodeURIComponent(productId)}` : ""}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !d) return;
        setAllowed(!!d.allowed);
        if (d.mallName) setMallName(d.mallName);
        setCategories(Array.isArray(d.categories) ? d.categories : []);
        if (d.linked) {
          filled.current = true;
          setLinkedExists(true);
          setV({
            enabled: !!d.linked.enabled,
            listPrice: String(d.linked.listPrice ?? ""),
            supplyPrice: String(d.linked.supplyPrice ?? ""),
            shippingFee: String(d.linked.shippingFee ?? ""),
            categoryId: d.linked.categoryId || "",
            livePrice: d.linked.livePrice != null ? String(d.linked.livePrice) : "",
          });
        }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [productId]);

  const update = (patch: Partial<MallLinkPayload>) => {
    touched.current = true;
    setV((prev) => {
      let next = { ...prev, ...patch };
      // 처음 켤 때 한 번만 상품 값으로 채운다
      if (patch.enabled && !filled.current) {
        filled.current = true;
        next = {
          ...next,
          listPrice: next.listPrice || defaultListPrice || "",
          supplyPrice: next.supplyPrice || defaultSupplyPrice || "",
          shippingFee: next.shippingFee || defaultShippingFee || "0",
        };
      }
      return next;
    });
  };

  useEffect(() => {
    if (!allowed) { onChange(undefined); return; }
    if (!touched.current) { onChange(undefined); return; }
    onChange(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, allowed]);

  if (!allowed) return null;

  const list = Number(v.listPrice || 0);
  const supply = Number(v.supplyPrice || 0);
  const supplyOver = v.enabled && supply > 0 && list > 0 && supply > list;
  const nameOf = (c: Category) => {
    const parent = c.parentId ? categories.find((p) => p.id === c.parentId) : null;
    return parent ? `${parent.name} › ${c.name}` : c.name;
  };

  return (
    <div className="border border-gray-200 rounded-xl p-4 space-y-3">
      <label className="flex items-start gap-3 cursor-pointer select-none">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-gray-900"
          checked={v.enabled}
          onChange={(e) => update({ enabled: e.target.checked })}
        />
        <span className="flex-1">
          <span className="block text-xs font-semibold text-gray-700">{mallName} 판매 설정</span>
          <span className="block text-[11px] text-gray-500 mt-0.5 leading-relaxed">
            {v.enabled
              ? `이름·사진·옵션·재고는 라이브 상품과 공유합니다. 회원가는 확인된 인터넷 최저가에 회원 할인율을 적용해 계산합니다.`
              : linkedExists
                ? `꺼 두면 ${mallName}에 진열되지 않아요. 다시 켜면 진열돼요.`
                : `본사 상품은 저장하면 ${mallName}에 자동으로 등록돼요. 켜면 라이브 특가와 배송비를 따로 정할 수 있고, 나중에 상품 수정에서 끄면 내려가요.`}
            {v.enabled && isBrand ? " 최고관리자가 상품을 승인하면 진열돼요." : ""}
          </span>
        </span>
      </label>

      {v.enabled && (
        <div className="grid grid-cols-2 gap-2">
          <MoneyInput label={`${mallName} 정상가`} value={v.listPrice} onChange={(x) => update({ listPrice: x })} required />
          <MoneyInput label="공급가" value={v.supplyPrice} onChange={(x) => update({ supplyPrice: x })} hint="정상가보다 클 수 없어요" />
          <MoneyInput label="배송비" value={v.shippingFee} onChange={(x) => update({ shippingFee: x })} />
          <MoneyInput label="라이브 특가(선택)" value={v.livePrice} onChange={(x) => update({ livePrice: x })} hint={`${mallName} 라이브 방송 때 가격`} />
          <div className="col-span-2">
            <span className="block text-[11px] font-medium text-gray-600 mb-1">{mallName} 카테고리</span>
            <select className="input-field text-sm" value={v.categoryId} onChange={(e) => update({ categoryId: e.target.value })}>
              <option value="">카테고리 없음</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{nameOf(c)}</option>
              ))}
            </select>
          </div>
          {supplyOver && <p className="col-span-2 text-[11px] text-red-500">공급가가 정상가보다 커요. 다시 확인해 주세요.</p>}
          <p className="col-span-2 text-[11px] text-gray-400 leading-relaxed">
            처음에만 상품 가격으로 채워 두었어요. 이후 상품 가격을 바꿔도 {mallName} 가격은 바뀌지 않아요.
          </p>
        </div>
      )}
    </div>
  );
}

function MoneyInput({ label, value, onChange, hint, required }: { label: string; value: string; onChange: (v: string) => void; hint?: string; required?: boolean }) {
  return (
    <label className="block">
      <span className="block text-[11px] font-medium text-gray-600 mb-1">{label}{required ? " *" : ""}</span>
      <div className="relative">
        <input
          type="number"
          min={0}
          inputMode="numeric"
          className="input-field text-sm pr-8"
          placeholder="0"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
      </div>
      {hint && <span className="block text-[10px] text-gray-400 mt-0.5">{hint}</span>}
    </label>
  );
}
