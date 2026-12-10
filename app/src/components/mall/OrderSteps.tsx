import { ChevronRight } from "lucide-react";
export default function OrderSteps({ step }: { step: 1 | 2 }) {
  return (
    <ol className="mall-steps" aria-label="주문 단계">
      <li
        className={step === 1 ? "active" : ""}
        aria-current={step === 1 ? "step" : undefined}
      >
        01 장바구니
      </li>
      <li aria-hidden="true">
        <ChevronRight />
      </li>
      <li
        className={step === 2 ? "active" : ""}
        aria-current={step === 2 ? "step" : undefined}
      >
        02 주문·결제
      </li>
      <li aria-hidden="true">
        <ChevronRight />
      </li>
      <li>03 주문 완료</li>
    </ol>
  );
}
