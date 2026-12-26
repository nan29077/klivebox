import { Icon } from "@/components/shared/Icon";
import { bundleNotice, type BundlePlan } from "@/lib/quickProductShipping";

/** 나눠 결제하는 주문의 배송비 안내 — 앞 주문과 상관없으면 아무것도 그리지 않는다 */
export default function ShippingNotice({ plan }: { plan: BundlePlan }) {
  const text = bundleNotice(plan);
  return text ? <ShippingNoticeText text={text} /> : null;
}

export function ShippingNoticeText({ text, className = "" }: { text: string; className?: string }) {
  return (
    <p
      className={`flex items-start gap-2 break-keep rounded-lg bg-brand-50 px-3 py-2.5 text-left text-[12.5px] font-semibold leading-relaxed text-brand-800 ${className}`}
      data-shipping-notice
    >
      <Icon name="Shipping" size={15} className="mt-0.5 shrink-0" />
      <span>{text}</span>
    </p>
  );
}
