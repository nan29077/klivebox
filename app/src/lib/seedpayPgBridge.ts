/**
 * SeedPay PC 결제창(iframe) 결과 수신 — 브라우저 전용.
 *
 * PC 결제창은 인증이 끝나면 결과를 서버로 직접 보내지 않고, 결제창을 띄운
 * 바깥 화면(부모 window)에 postMessage 로 넘긴다. 바깥 화면에 SeedPay 스크립트
 * (pgAsistant.js)와 전역 콜백 pay_result_submit / pay_result_close 가 있어야
 * 그 결과가 returnUrl 로 전송된다.
 *
 * ★ 이게 없으면 카드 인증을 마쳐도 결과가 어디에도 전달되지 않아 결제창이 멈추고,
 *   결제 건은 PENDING 으로 남는다. iframe 으로 SeedPay 결제창을 여는 화면은
 *   반드시 이 모듈을 써야 한다. (모바일은 전체 페이지 이동이라 해당 없음)
 */

const SEEDPAY_PG_JS_URL = "https://pay.seedpayments.co.kr/js/pgAsistant.js";

/** pgAsistant.js 로드. 체크아웃 화면과 같은 표식(data-seedpay)을 써서 두 번 싣지 않는다. */
export function loadSeedpayScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") return reject(new Error("server"));
    if (typeof (window as any).payResultSubmit === "function") return resolve();

    const fail = () => reject(new Error("결제 모듈을 불러오지 못했습니다."));
    const existing = document.querySelector('script[data-seedpay="1"]');
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", fail);
      return;
    }
    const script = document.createElement("script");
    script.src = SEEDPAY_PG_JS_URL;
    script.async = false;
    script.dataset.seedpay = "1";
    script.onload = () => resolve();
    script.onerror = () => {
      // 실패한 태그를 남겨 두면 다음 시도가 끝나지 않는 load 를 기다리게 된다
      script.remove();
      fail();
    };
    document.head.appendChild(script);
  });
}

export interface SeedpayPgHandlers {
  /** 구매자가 결제창 안에서 취소(닫기)했을 때 */
  onCancel: () => void;
  /** 결제창이 실패를 알렸을 때 (인증 실패 등) */
  onFail: () => void;
}

/**
 * SeedPay 가 부르는 전역 콜백을 건다. 반환값은 해제 함수 (useEffect cleanup 용).
 * 함수 이름 pay_result_submit / pay_result_close 는 pgAsistant.js 가 정한 것이라 바꿀 수 없다.
 */
export function installSeedpayCallbacks(handlers: SeedpayPgHandlers): () => void {
  const w = window as any;

  // 성공 — pgAsistant.js 가 결과 form 을 만들어 둔 상태. 제출하면 returnUrl 로 전체 페이지 이동한다.
  w.pay_result_submit = function pay_result_submit() {
    try {
      w.payResultSubmit?.();
    } catch (e) {
      console.error("[seedpay] payResultSubmit threw", e);
    }
  };
  w.pay_result_close = function pay_result_close() {
    handlers.onCancel();
  };

  // 실패는 pgAsistant.js 가 결제창을 비우기만 하고 콜백을 부르지 않는다 — 직접 듣는다.
  const onMessage = (e: MessageEvent) => {
    if (Array.isArray(e.data) && e.data[0] === "FAIL") handlers.onFail();
  };
  window.addEventListener("message", onMessage);

  return () => {
    window.removeEventListener("message", onMessage);
    try {
      delete w.pay_result_submit;
      delete w.pay_result_close;
    } catch {}
  };
}
