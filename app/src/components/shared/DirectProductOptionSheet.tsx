"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import type { QuickProductOption } from "@/lib/quickProduct";

/**
 * 셀러샵 일반상품(DirectProduct) 옵션 선택 시트.
 * 옵션이 있는 상품의 "구매하기"를 누르면 열리고, 옵션을 모두 고르면 체크아웃으로 넘어간다.
 * 고른 옵션은 checkout 주소의 options 파라미터(JSON)로 넘기고, 가격·품절은 서버가 다시 확인한다.
 */
export default function DirectProductOptionSheet({
  product,
  checkoutHref,
  themeColor,
  onClose,
}: {
  product: { id: string; name: string; price: number; options: QuickProductOption[] } | null;
  /** options 파라미터를 붙이기 전의 체크아웃 주소 */
  checkoutHref: string;
  themeColor: string;
  onClose: () => void;
}) {
  const router = useRouter();
  // 옵션 이름 → 고른 값(label)
  const [picked, setPicked] = useState<Record<string, string>>({});

  // 다른 상품을 열면 선택을 비운다
  useEffect(() => {
    setPicked({});
  }, [product?.id]);

  const options = product?.options ?? [];
  const addPrice = options.reduce((sum, o) => {
    const v = o.values.find((x) => x.label === picked[o.name]);
    return sum + (v?.addPrice ?? 0);
  }, 0);
  const allPicked = options.every((o) => !!picked[o.name]);

  const handleBuy = () => {
    if (!product || !allPicked) return;
    const selected = options.map((o) => ({ name: o.name, label: picked[o.name] }));
    router.push(`${checkoutHref}&options=${encodeURIComponent(JSON.stringify(selected))}`);
  };

  return (
    <Modal
      open={!!product}
      onClose={onClose}
      title={product?.name}
      description="옵션을 선택해 주세요"
      size="sm"
      closeOnBackdrop
      footer={
        <button
          type="button"
          onClick={handleBuy}
          disabled={!allPicked}
          className="w-full h-11 rounded-xl text-[14px] font-bold text-white transition-opacity disabled:opacity-40"
          style={{ backgroundColor: themeColor }}
        >
          {product ? `${(product.price + addPrice).toLocaleString()}원 구매하기` : "구매하기"}
        </button>
      }
    >
      <div className="space-y-4">
        {options.map((o) => (
          <div key={o.name}>
            <p className="text-[12px] font-semibold text-gray-700 mb-1.5">{o.name}</p>
            <div className="flex flex-wrap gap-1.5">
              {o.values.map((v) => {
                const active = picked[o.name] === v.label;
                return (
                  <button
                    key={v.label}
                    type="button"
                    disabled={v.soldOut}
                    onClick={() => setPicked((prev) => ({ ...prev, [o.name]: v.label }))}
                    className={`px-3 py-1.5 rounded-lg border text-[12px] transition-colors disabled:bg-gray-50 disabled:text-gray-300 disabled:line-through ${
                      active ? "font-semibold" : "border-gray-200 text-gray-700 hover:border-gray-300"
                    }`}
                    style={active ? { borderColor: themeColor, color: themeColor, backgroundColor: themeColor + "12" } : undefined}
                  >
                    {v.label}
                    {v.addPrice > 0 && <span className="ml-1 text-[11px] opacity-70">+{v.addPrice.toLocaleString()}원</span>}
                    {v.soldOut && <span className="ml-1 text-[11px] no-underline">품절</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
