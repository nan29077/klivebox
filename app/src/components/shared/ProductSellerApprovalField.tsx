"use client";

/**
 * 셀러 판매 승인 받기 (2026-12-03)
 *  - 꺼짐(기본): 셀러가 [상품 담기]를 누르면 바로 판매·방송할 수 있어요.
 *  - 켜짐: 셀러가 담으면 상품 주인(나)의 승인을 기다려요. 아무나 팔면 안 되는 상품에만 켜 주세요.
 * 상품 등록·수정 화면(브랜드·파트너·최고관리자)에서 같이 쓴다. 셀러 화면에는 보이지 않는다.
 */
export default function ProductSellerApprovalField({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-3 border border-gray-200 rounded-xl p-4 cursor-pointer select-none">
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 accent-gray-900"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="flex-1">
        <span className="block text-xs font-semibold text-gray-700">셀러 판매 승인 받기</span>
        <span className="block text-[11px] text-gray-500 mt-0.5 leading-relaxed">
          {value
            ? "셀러가 이 상품을 담으면 내가 승인해야 판매할 수 있어요."
            : "꺼 두면 셀러가 [상품 담기]를 누르는 즉시 판매·라이브 방송을 할 수 있어요. 판매한 셀러는 주문 관리에서 주문마다 확인할 수 있어요."}
        </span>
      </span>
    </label>
  );
}
