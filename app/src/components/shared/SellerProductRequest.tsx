"use client";

import { Icon } from '@/components/shared/Icon';
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { NO_IMAGE } from "@/lib/defaults";
import { Loader2 } from 'lucide-react';
import SafeImage from "./SafeImage";
import ProductDetailModal from "./ProductDetailModal";
import { useAppDialog } from "./AppDialog";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { formatPrice } from "@/lib/format";

interface SellerProductRequestProps {
  product: {
    id: string;
    name: string;
    thumbnail: string | null;
    basePrice: number;
    // 셀러 노출 공급가 (공급가 + 파트너 마진). 판매가(basePrice)는 관리자가 확정.
    supplyPrice?: number;
    // 제공 방식: SUPPLY(공급가 제공) / COMMISSION(수수료 제공)
    priceModel?: "SUPPLY" | "COMMISSION";
    commissionRate?: number | null;
    brandName: string | null;
    categoryName: string | null;
    // 외부 최저가 참고용
    coupangLowestPrice?: number | null;
    naverLowestPrice?: number | null;
    // 켜져 있으면 담을 때 상품 주인 승인이 필요(2026-12-03)
    requireSellerApproval?: boolean;

  };
  // 렌더 형태: "list"(기본, 한 줄 카드 전체) / "card"(상품 신청 카드뷰 안의 '신청' 버튼만)
  // 두 형태 모두 같은 신청 흐름(API·요청 body)을 사용한다.
  variant?: "list" | "card";
}

export default function SellerProductRequest({ product, variant = "list" }: SellerProductRequestProps) {
  const router = useRouter();
  const { appAlert } = useAppDialog();
  const toast = useToast();
  const [status, setStatus] = useState<"idle" | "loading" | "done">("idle");
  // 셀러 노출 공급가
  const supply = product.supplyPrice ?? product.basePrice;
  // 예상 마진(표시용): 관리자 확정 판매가 − 공급가, 0원 미만은 0원(정산도 0 하한).
  const expectedProfit = Math.max(0, Math.round(product.basePrice - supply));

  // 신청 처리 — 판매가는 관리자가 등록한 판매가로 고정되므로 셀러 입력 없이 바로 신청
  const needApproval = Boolean(product.requireSellerApproval);
  const submit = async () => {
    setStatus("loading");
    try {
      const res = await fetch("/api/products/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        setStatus("done");
        toast.success(data?.autoApproved ? "내 상품에 담았어요. 바로 판매·라이브 방송에 쓸 수 있어요" : "판매 신청했어요. 상품 주인이 승인하면 판매할 수 있어요");
        // 상단 탭 카운트(승인대기·상품 신청 수) 갱신
        router.refresh();
      } else {
        setStatus("idle");
        const data = await res.json().catch(() => ({}));
        await appAlert({ message: data.error || "상품을 담지 못했습니다. 잠시 후 다시 시도해 주세요.", type: "warning" });
      }
    } catch {
      setStatus("idle");
      await appAlert({ message: "상품을 담는 중 오류가 발생했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.", type: "warning" });
    }
  };

  const handleClick = () => submit();

  return (
    <>
      {variant === "card" ? (
        <button
          onClick={handleClick}
          disabled={status !== "idle"}
          className={`flex-1 text-[11px] py-1.5 rounded-xl font-bold transition-colors flex items-center justify-center gap-0.5 ${
            status === "done"
              ? "bg-green-100 text-green-700"
              : status === "loading"
              ? "bg-gray-100 text-gray-400"
              : "bg-brand-50 text-brand-700 hover:bg-brand-100"
          }`}
        >
          {status === "loading" && <Loader2 size={10} className="animate-spin" />}
          {status === "done" && <Icon name="Check" size={10} />}
          {status === "idle" && <Icon name="Plus" size={10} />}
          {status === "done" ? (needApproval ? "신청됨" : "담음") : status === "loading" ? (needApproval ? "신청 중" : "담는 중") : (needApproval ? "신청" : "담기")}
        </button>
      ) : (
      <div className="flex items-center gap-3 p-3 bg-white rounded-xl border border-gray-100 hover:border-gray-200 transition-colors">
        <div className="w-12 h-12 rounded-lg bg-gray-100 overflow-hidden flex-shrink-0">
          <SafeImage src={product.thumbnail} placeholder={NO_IMAGE} alt={product.name} width={48} height={48} fallbackText="P" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-gray-900 truncate">{product.name}</p>
          <div className="flex items-center gap-2 mt-0.5">
            {product.brandName && <span className="text-[10px] text-gray-400">{product.brandName}</span>}
            {needApproval && <span className="text-[10px] bg-amber-50 text-amber-700 border border-amber-100 px-1.5 py-0.5 rounded">승인 필요</span>}
            {product.categoryName && (
              <span className="text-[10px] bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">{product.categoryName}</span>
            )}
          </div>
          {product.priceModel === "COMMISSION" ? (
            <p className="text-xs font-semibold text-gray-900 mt-0.5">
              <span className="text-[10px] font-normal text-gray-400 mr-1">판매가</span>
              {formatPrice(product.basePrice)}
              {product.commissionRate != null && (
                <span className="text-[10px] font-normal text-brand-500 ml-1.5">· 수수료 {product.commissionRate}%</span>
              )}
            </p>
          ) : (
            <p className="text-xs font-semibold text-gray-900 mt-0.5">
              <span className="text-[10px] font-normal text-gray-400 mr-1">판매가</span>
              {formatPrice(product.basePrice)}
              <span className="text-[10px] font-normal text-gray-400 ml-1.5">· 공급가 {formatPrice(supply)}</span>
              <span className="text-[10px] font-normal text-brand-500 ml-1.5">· 마진 {formatPrice(expectedProfit)}</span>
            </p>
          )}
          {(product.coupangLowestPrice || product.naverLowestPrice) && (
            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
              {product.coupangLowestPrice && (
                <span className="text-[10px] text-gray-400 bg-gray-50 border border-gray-100 px-1.5 py-0.5 rounded">
                  쿠팡 최저가 {formatPrice(product.coupangLowestPrice)}
                </span>
              )}
              {product.naverLowestPrice && (
                <span className="text-[10px] text-gray-400 bg-gray-50 border border-gray-100 px-1.5 py-0.5 rounded">
                  네이버 최저가 {formatPrice(product.naverLowestPrice)}
                </span>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <ProductDetailModal
            productId={product.id}
            productName={product.name}
            triggerClassName="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors"
            triggerLabel="자세히"
          />
          {status === "done" ? (
            <span className="inline-flex items-center gap-1 h-8 px-3 rounded-xl text-xs font-semibold bg-emerald-50 text-emerald-700">
              <Icon name="Check" size={12} /> {needApproval ? "신청됨" : "담음"}
            </span>
          ) : (
            <Button
              size="sm"
              onClick={handleClick}
              loading={status === "loading"}
              icon={<Icon name="Plus" size={12} />}
            >
              {status === "loading" ? (needApproval ? "신청 중" : "담는 중") : (needApproval ? "판매 신청" : "상품 담기")}
            </Button>
          )}
        </div>
      </div>
      )}

    </>
  );
}
