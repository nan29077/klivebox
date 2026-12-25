import { Check, TriangleAlert, X } from "lucide-react";
import { won, type Pending } from "@/lib/live/voiceRegistration";

export type RegistrationResult =
  | { kind: "success"; product: Pending; no: number }
  | { kind: "error"; title: string; message: string };

// 연속 등록 때는 열린 dialog 안에서 렌더링한다. 새 모달을 열거나 입력 포커스를 옮기지 않는다.
export default function RegistrationNotice({
  result,
  listening,
  dismiss,
}: {
  result: RegistrationResult;
  listening: boolean;
  dismiss: () => void;
}) {
  const frame = "pointer-events-none fixed inset-0 z-[90] grid place-items-center bg-slate-950/20 p-4";
  const card = "w-full max-w-sm rounded-3xl border bg-white p-5 text-gray-900 shadow-2xl";
  if (result.kind === "error") {
    return (
      <div className={frame}>
        <div role="alert" data-registration="error" className={card + " pointer-events-auto border-red-200"}>
          <div className="flex items-center gap-2 text-red-700">
            <TriangleAlert aria-hidden size={23} className="shrink-0" />
            <strong className="flex-1 break-keep text-lg">{result.title}</strong>
            <button
              type="button"
              className="grid size-11 place-items-center"
              aria-label="등록 오류 닫기"
              onClick={dismiss}
            >
              <X aria-hidden size={20} />
            </button>
          </div>
          <p className="mt-2 max-h-[45dvh] overflow-auto break-words text-sm leading-6">{result.message}</p>
        </div>
      </div>
    );
  }
  const { product, no } = result;
  const prices = product.variants.map((v) => v.price);
  const low = prices.length ? Math.min(...prices) : product.price;
  const high = prices.length ? Math.max(...prices) : product.price;
  const price = low === high ? won(low) : won(low) + " ~ " + won(high);
  return (
    <div className={frame}>
      <div
        role="status"
        aria-atomic="true"
        data-registration="success"
        className={card + " pointer-events-auto border-emerald-200"}
      >
        <div className="flex items-center gap-2 text-emerald-700">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-emerald-600 text-white">
            <Check aria-hidden size={21} strokeWidth={3} />
          </span>
          <strong className="break-keep text-lg font-extrabold">상품 등록이 완료되었습니다.</strong>
        </div>
        <p className="my-3 flex items-baseline gap-2 border-b border-gray-100 pb-3">
          <span className="shrink-0 text-sm font-bold text-emerald-700">{no}번</span>
          <strong className="line-clamp-2 break-all text-lg">{product.name}</strong>
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm tabular-nums [&_dd]:text-right [&_dd]:font-bold [&_dt]:text-gray-600">
          <dt>판매가</dt>
          <dd>{price}</dd>
          <dt>옵션</dt>
          <dd>{prices.length ? prices.length + "종" : "단일 상품"}</dd>
          <dt>총재고</dt>
          <dd>{product.stock?.toLocaleString("ko-KR")}개</dd>
          <dt>배송비</dt>
          <dd>
            {product.shippingFee === 0 ? "무료배송" : won(product.shippingFee)}
            {product.freeShippingThreshold != null && (
              <span className="block text-emerald-700">{won(product.freeShippingThreshold)} 이상 무료배송</span>
            )}
          </dd>
        </dl>
        {listening && <p className="mt-3 text-sm font-semibold text-brand-700">다음 상품명을 바로 말씀해 주세요.</p>}
      </div>
    </div>
  );
}
