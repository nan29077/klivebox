"use client";

import ShopOrderForm from "@/components/shared/ShopOrderForm";

interface Props {
  open: boolean;
  onClose: () => void;
  sellerId: string;
  sellerName?: string;
}

/**
 * 셀러샵 "주문서 작성하기" 팝업.
 *
 * 주문서 내용물은 ShopOrderForm 이 전부 갖고 있고, 여기서는 팝업 껍데기만 씌운다.
 * 주문서 전용 페이지(/shop/{slug}/order)도 같은 ShopOrderForm 을 쓰므로
 * 항목을 바꾸면 팝업과 페이지에 함께 반영된다.
 */
export default function ShopOrderFormModal({ open, onClose, sellerId, sellerName }: Props) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      {/*
        모바일 브라우저의 100vh 는 주소창·툴바에 가려지는 영역까지 포함하므로
        vh 로만 잡으면 팝업 위쪽이 화면 밖으로 밀려 잘린다.
        실제 보이는 높이(dvh)를 우선 쓰고, 미지원 브라우저를 위해 vh 를 남겨둔다.
      */}
      <div
        className="relative w-full max-w-[var(--app-w)] bg-white rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col max-h-[92vh] overflow-hidden animate-sheet-up"
        // dvh 를 지원하면 인라인 값이 이기고, 미지원 브라우저는 위의 92vh 로 떨어진다
        style={{ maxHeight: "92dvh" }}
      >
        <ShopOrderForm
          sellerId={sellerId}
          sellerName={sellerName}
          variant="modal"
          onClose={onClose}
        />
      </div>

      <style jsx>{`
        @keyframes sheet-up {
          0% { opacity: 0; transform: translateY(24px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        .animate-sheet-up { animation: sheet-up 0.25s ease-out; }
      `}</style>
    </div>
  );
}
