"use client";

import { useState } from "react";
import { Icon } from "@/components/shared/Icon";
import ShopOrderFormModal from "@/components/shared/ShopOrderFormModal";

/**
 * 셀러샵 프로필 Pick 버튼 아래에 놓이는 "주문서 작성하기" 진입 버튼.
 *
 * 라이브 중에는 눈에 띄게 — 허니 골드 그라데이션 + 빛 스침 + 테두리 파동 + LIVE 표시.
 * 평소에는 Pick 버튼과 같은 형태의 차분한 브랜드 톤으로 두어 화면이 산만해지지 않게 한다.
 * 기기에서 "동작 줄이기" 를 켠 사용자에게는 움직임이 자동으로 꺼진다.
 */
export default function ShopOrderFormButton({
  sellerId,
  sellerName,
  isLive = false,
}: {
  sellerId: string;
  sellerName?: string;
  /** 셀러가 라이브 중인지 — 셀러샵 페이지가 이미 알고 있는 값을 그대로 받는다 */
  isLive?: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          isLive
            ? "klb-order-cta mt-2 relative overflow-hidden flex items-center justify-center gap-2 w-full py-3.5 rounded-xl font-extrabold text-[15px] text-white border border-[#0050c8] transition-transform active:scale-[0.99]"
            : "mt-2 flex items-center justify-center gap-2 w-full py-3 rounded-xl font-semibold text-sm bg-[#1f66d6] text-white border border-[#0050c8] transition-transform active:scale-[0.99]"
        }
      >
        {isLive && <span className="klb-order-sheen" aria-hidden="true" />}
        {isLive ? (
          <>
            <span className="klb-order-live relative z-10">
              <i aria-hidden="true" />
              LIVE
            </span>
            <span className="relative z-10">지금 주문서 작성하기</span>
          </>
        ) : (
          <>
            <Icon name="File" size={18} strokeWidth={1.5} /> 주문서 작성하기
          </>
        )}
      </button>

      <ShopOrderFormModal
        open={open}
        onClose={() => setOpen(false)}
        sellerId={sellerId}
        sellerName={sellerName}
      />

      <style jsx>{`
        .klb-order-cta {
          background: linear-gradient(135deg, #0050c8, #4c86df);
          animation: sb-order-glow 2.1s ease-out infinite;
        }
        @keyframes sb-order-glow {
          0%,
          100% {
            box-shadow: 0 0 0 0 rgba(0,80,200, 0.42);
          }
          70% {
            box-shadow: 0 0 0 12px rgba(0,80,200, 0);
          }
        }
        .klb-order-sheen {
          position: absolute;
          top: 0;
          bottom: 0;
          width: 38%;
          background: linear-gradient(
            90deg,
            transparent,
            rgba(255, 255, 255, 0.55),
            transparent
          );
          animation: klb-order-sheen 2.8s ease-in-out infinite;
        }
        @keyframes klb-order-sheen {
          0% {
            transform: translateX(-130%);
          }
          55%,
          100% {
            transform: translateX(230%);
          }
        }
        .klb-order-live {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          background: #c8321f;
          color: #fff;
          font-size: 10px;
          letter-spacing: 0.06em;
          padding: 2px 7px;
          border-radius: 999px;
        }
        .klb-order-live i {
          width: 5px;
          height: 5px;
          border-radius: 50%;
          background: #fff;
          display: block;
          animation: sb-order-blink 1.3s ease-in-out infinite;
        }
        @keyframes sb-order-blink {
          0%,
          100% {
            opacity: 1;
          }
          50% {
            opacity: 0.35;
          }
        }
        /* 동작 줄이기를 켠 사용자에게는 움직임을 끄고 색만 유지한다 */
        @media (prefers-reduced-motion: reduce) {
          .klb-order-cta {
            animation: none;
          }
          .klb-order-sheen {
            display: none;
          }
          .klb-order-live i {
            animation: none;
          }
        }
      `}</style>
    </>
  );
}
