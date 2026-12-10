import { CREW_LABEL } from "@/lib/accountLabels";
import { Info } from "lucide-react";

/**
 * 상품등록방식 화면의 기능 안내문.
 *
 * 페이지와 팝업 두 곳에서 쓴다. 문구를 양쪽에 복사해 두면 한쪽만 고쳐져
 * 서로 다른 설명이 남으므로 여기 한 곳에만 둔다.
 */
export default function QuickProductGuide() {
  return (
    <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
      <div className="flex items-center gap-1.5 mb-2">
        <Info size={15} className="text-gray-400 shrink-0" strokeWidth={1.8} />
        <p className="text-[13px] font-bold text-gray-700">이 기능은 이렇게 동작합니다</p>
      </div>
      <ul className="space-y-1.5 text-[12.5px] text-gray-600 leading-relaxed">
        <li>
          <b>&lsquo;상품명 미입력&rsquo;</b>을 고르면 구매자 주문서에 상품명 입력 칸이 표시되지
          않습니다. 주문서에 상품 항목을 두지 않을 때 쓰세요.
        </li>
        <li>
          <b>&lsquo;상품명 직접 입력&rsquo;</b>을 고르면 구매자가 유튜브 닉네임 아래에 상품명을
          직접 적습니다. 별도로 등록할 상품이 없을 때 쓰세요.
        </li>
        <li>
          <b>&lsquo;간편 상품 선택&rsquo;</b>을 고르면 구매자 주문서에 상품 드롭다운이 생기고,
          여기 등록한 상품 중에서 고르게 됩니다. 여러 개를 담을 수 있고{" "}
          <b>가격은 자동으로 합산</b>됩니다.
        </li>
        <li>
          상품마다 <b>전체 {CREW_LABEL} 공개</b> 또는 <b>특정 구매자만</b> 공개를 고를 수 있습니다. 지정한
          구매자에게만 보이므로 단골 전용 상품을 만들 때 쓰세요.
        </li>
        <li>
          <b>주문서 유형</b>을 정하면 계좌입금 주문서 · 카드결제 주문서 중 원하는 쪽에만
          표시됩니다.
        </li>
        <li>
          구매자가 고른 상품은 <b>주문 관리</b>의 주문서 상세에서 확인할 수 있습니다. 최종 금액은
          지금처럼 셀러가 직접 입력합니다.
        </li>
      </ul>
    </div>
  );
}
