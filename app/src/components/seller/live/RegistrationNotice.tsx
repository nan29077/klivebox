import { CircleCheck, TriangleAlert, Volume2, X } from "lucide-react";
import { won, type Pending } from "@/lib/live/voiceRegistration";

export type Receipt = { kind: "success"; product: Pending; no: number; continuous: boolean };
export type RegistrationResult =
  | Receipt
  | { kind: "error"; title: string; message: string };

// 연속 등록 때는 열린 dialog 안에서 렌더링한다. 새 모달을 열거나 입력 포커스를 옮기지 않는다.
export default function RegistrationNotice({
  result,
  next,
  replay,
  blocked,
  dismiss,
}: {
  result: RegistrationResult;
  next: () => void;
  replay: () => void;
  blocked: boolean;
  dismiss: () => void;
}) {
  const frame = "fixed inset-0 z-[100] grid place-items-center bg-slate-950/45 p-4";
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
    <div className={frame} onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); dismiss(); } }}>
      <div
        role="dialog"
        aria-label="상품 등록 완료"
        data-registration="success"
        className="max-h-[calc(100dvh-2rem)] w-full max-w-[360px] overflow-y-auto overscroll-contain rounded-[24px] bg-white p-[22px] text-center text-[#102e60] shadow-2xl"
      >
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-[#edf4ff] text-[#1056bc]">
          <CircleCheck aria-hidden size={34} strokeWidth={2.3} />
        </span>
        <h2 role="status" className="my-4 break-keep text-xl font-extrabold leading-tight tracking-tight">
          상품 등록이 완료되었습니다.
        </h2>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 rounded-2xl bg-[#edf4ff] p-4 text-left text-sm tabular-nums [&_dd]:break-words [&_dd]:text-right [&_dd]:font-bold [&_dt]:text-slate-600">
          <dt>상품명</dt>
          <dd>{product.name}</dd>
          <dt>상품번호</dt>
          <dd>{no}번</dd>
          <dt>판매가격</dt>
          <dd>{price}</dd>
          <dt>총재고</dt>
          <dd>{product.stock?.toLocaleString("ko-KR")}개</dd>
        </dl>
        {blocked && (
          <button type="button" onClick={replay} className="mt-2 min-h-11 text-sm font-bold text-brand-700">
            <Volume2 aria-hidden size={17} className="mr-1 inline" />완료 안내 다시 듣기
          </button>
        )}
        <div className="mt-5 grid grid-cols-[3fr_2fr] gap-2 text-base font-bold">
          <button type="button" onClick={next} className="min-h-12 rounded-xl border border-blue-200 bg-[#e8f1ff] text-[#1056bc]">
            다음 상품 등록
          </button>
          <button type="button" onClick={dismiss} className="min-h-12 rounded-xl border border-blue-100 bg-white ring-2 ring-[#1056bc] ring-offset-2">
            확인
          </button>
        </div>
      </div>
    </div>
  );
}
