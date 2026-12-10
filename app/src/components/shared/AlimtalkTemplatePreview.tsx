"use client";

import { useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { Modal } from "@/components/ui/Modal";

/**
 * 용도별 알림톡 템플릿 예시 이미지 (알리고 '템플릿 보기' 화면을 캡처해 말풍선만 잘라 둔 것).
 * 템플릿을 바꿔 카카오 승인을 다시 받으면 public/alimtalk-templates/<용도>.png 도 새로 바꿔 넣는다.
 */
export const ALIMTALK_TEMPLATE_IMAGES: Record<string, { title: string; src: string }> = {
  LIVE_START: { title: "라이브 방송시작 알림", src: "/alimtalk-templates/LIVE_START.png" },
  SHOP_ORDER_FORM: { title: "주문서 발송", src: "/alimtalk-templates/SHOP_ORDER_FORM.png" },
  DEPOSIT_REQUEST: { title: "입금 요청 안내", src: "/alimtalk-templates/DEPOSIT_REQUEST.png" },
  DEPOSIT_CONFIRMED: { title: "입금 확인 안내", src: "/alimtalk-templates/DEPOSIT_CONFIRMED.png" },
  SHIPPING_START: { title: "배송 시작 안내", src: "/alimtalk-templates/SHIPPING_START.png" },
  ORDER_PLACED: { title: "주문 접수 알림 (셀러에게)", src: "/alimtalk-templates/ORDER_PLACED.png" },
  SIGNUP_WELCOME: { title: "회원가입 환영", src: "/alimtalk-templates/SIGNUP_WELCOME.png" },
};

/** "예시 보기" 버튼 — 누르면 해당 용도의 알림톡 예시 이미지를 모달로 보여준다. 예시가 없는 용도면 아무것도 그리지 않는다. */
export function AlimtalkTemplatePreviewButton({
  purposes,
  label = "예시 보기",
}: {
  purposes: string[];
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const items = purposes.map((p) => ALIMTALK_TEMPLATE_IMAGES[p]).filter(Boolean);
  if (items.length === 0) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 h-8 px-3 text-xs text-gray-600 hover:text-gray-800 border border-gray-200 rounded-xl hover:bg-gray-50 transition-colors shrink-0"
      >
        <ImageIcon className="w-3.5 h-3.5" />
        {label}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="알림톡 예시"
        description="#{셀러샵명}·#{고객명} 같은 자리는 실제 발송 때 주문·고객 정보로 바뀝니다."
        closeOnBackdrop
      >
        <div className="space-y-5">
          {items.map((it) => (
            <figure key={it.src}>
              {items.length > 1 && (
                <figcaption className="text-sm font-semibold text-gray-700 mb-2">{it.title}</figcaption>
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={it.src}
                alt={`${it.title} 알림톡 예시`}
                className="w-full max-w-sm mx-auto rounded-xl border border-gray-100"
                loading="lazy"
              />
            </figure>
          ))}
        </div>
      </Modal>
    </>
  );
}
