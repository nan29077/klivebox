// 승인 전 셀러 샵 (2026-11-27)
// - ShopNotReady: 손님·비로그인·다른 계정이 승인 전(또는 공개 샵이 없는) 셀러 주소로 들어왔을 때 보여 주는 안내
// - ShopPreviewBanner: 셀러 본인·최고관리자가 승인 전 샵을 미리 볼 때 맨 위에 붙는 띠
import Link from "next/link";
import { Store } from "lucide-react";
import { SELLER_SERVICE_NAME } from "@/lib/accountLabels";

export function ShopNotReady() {
  return (
    <div className="min-h-[70vh] flex items-center justify-center px-6 py-16" data-testid="shop-not-ready">
      <div className="w-full max-w-sm text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
          <Store size={26} />
        </div>
        <h1 className="text-lg font-bold text-gray-900">준비 중인 샵이에요</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-gray-500">
          셀러가 샵을 준비하고 있어요.
          <br />
          준비가 끝나면 이 주소에서 만나 볼 수 있어요.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-700"
        >
          {SELLER_SERVICE_NAME} 홈으로
        </Link>
      </div>
    </div>
  );
}

export function ShopPreviewBanner({ by, suspended = false }: { by: "owner" | "admin"; suspended?: boolean }) {
  return (
    <div
      className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-[12px] leading-snug text-amber-800"
      data-testid="shop-preview-banner"
      role="status"
    >
      <b>{suspended ? "정지된 셀러샵 미리보기" : "승인 전 미리보기"}</b> · 손님에게는 {suspended ? "" : "아직 "}보이지 않아요
      {by === "admin" ? " (최고관리자 확인용)" : " (승인되면 공개돼요)"}
    </div>
  );
}
