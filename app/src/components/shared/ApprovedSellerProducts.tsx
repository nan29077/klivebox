"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { pickSellerAvatar } from "@/lib/defaults";
import { useAppDialog } from "@/components/shared/AppDialog";
import { Icon } from '@/components/shared/Icon';
import ProductImage from "@/components/shared/ProductImage";
import SafeImage from "@/components/shared/SafeImage";

export interface ApprovedSellerItem {
  id: string;
  productId: string;
  productName: string;
  productThumbnail: string | null;
  sellerName: string;
  sellerShopLogo?: string | null;
  sellerPrice?: number | null;
  brandName?: string | null;
  approvedAt?: string | null;
}

const formatPrice = (n: number) => n.toLocaleString("ko-KR") + "원";

// 브랜드/파트너/최고관리자가 승인하여 현재 셀러가 판매 중인 상품 목록
export default function ApprovedSellerProducts({ items }: { items: ApprovedSellerItem[] }) {
  const router = useRouter();
  const { appAlert, appConfirm } = useAppDialog();
  const [stopping, setStopping] = useState<string | null>(null);

  // 상품 주인이 특정 셀러의 판매를 멈춘다(2026-12-03) — 그 셀러는 셀러샵·라이브에서 더 팔 수 없고, 다시 담으면 내 승인을 거친다
  const stopSale = async (it: ApprovedSellerItem) => {
    const ok = await appConfirm({
      title: "판매 중지",
      message: `${it.sellerName} 셀러의 「${it.productName}」 판매를 중지할까요?\n진행 중인 방송에서도 '판매 종료'로 바뀌어요.`,
      confirmText: "판매 중지",
    });
    if (!ok) return;
    setStopping(it.id);
    try {
      const res = await fetch("/api/seller-products/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shopProductId: it.id, action: "reject", rejectionReason: "상품 주인이 판매를 중지했어요" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        await appAlert({ message: data?.error || "판매를 중지하지 못했어요.", type: "warning" });
        return;
      }
      router.refresh();
    } finally {
      setStopping(null);
    }
  };

  if (!items || items.length === 0) {
    return (
      <div className="text-center py-8 text-gray-400 bg-white rounded-xl border border-gray-100">
        <p className="text-xs">현재 판매 중인 셀러 상품이 없습니다.</p>
      </div>
    );
  }

  return (
    <div className="bg-green-50 rounded-xl border border-green-100 overflow-hidden divide-y divide-green-100">
      {items.map((it) => (
        <div key={it.id} className="flex items-center gap-3 p-3 sm:p-4">
          <div className="w-10 h-10 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0">
            <ProductImage src={it.productThumbnail} alt={it.productName} width={40} height={40} className="w-full h-full object-cover" iconSize={14} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-gray-900 truncate">{it.productName}</p>
            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              <div className="flex items-center gap-1">
                <div className="w-4 h-4 rounded-full overflow-hidden bg-gray-100">
                  <SafeImage placeholder={pickSellerAvatar(it.sellerName)} src={it.sellerShopLogo} alt="" width={16} height={16} fallbackText={it.sellerName.charAt(0)} />
                </div>
                <span className="text-[10px] text-blue-600 font-medium">{it.sellerName}</span>
              </div>
              {it.brandName && (
                <span className="text-[10px] text-purple-600 bg-purple-50 px-1.5 py-0.5 rounded">{it.brandName}</span>
              )}
              <span className="text-[10px] text-green-600 bg-green-100 px-1.5 py-0.5 rounded font-medium">판매중</span>
              {it.approvedAt && (
                <span className="text-[10px] text-gray-400">
                  승인 {new Date(it.approvedAt).toLocaleDateString("ko-KR", { month: "short", day: "numeric" })}
                </span>
              )}
            </div>
          </div>
          <button
            onClick={() => window.open(`/products/${it.productId}`, "_blank")}
            className="flex items-center gap-1 text-[11px] font-medium px-2.5 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors whitespace-nowrap flex-shrink-0"
            title="상품 상세 보기"
          >
            <Icon name="ArrowRight" size={12} className="shrink-0" /> 상품 상세 보기
          </button>
          <button
            onClick={() => stopSale(it)}
            disabled={stopping === it.id}
            className="flex items-center gap-1 text-[11px] font-medium px-2.5 py-1.5 rounded-lg bg-white border border-red-200 text-red-500 hover:bg-red-50 transition-colors whitespace-nowrap flex-shrink-0 disabled:opacity-50"
            title="이 셀러의 판매를 멈춰요"
          >
            {stopping === it.id ? "처리 중" : "판매 중지"}
          </button>
        </div>
      ))}
    </div>
  );
}
