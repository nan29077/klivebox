"use client";

import { SessionLabel, type CartSession } from "@/components/shared/CartGroups";
import { QuantityStepper } from "@/components/shared/CartItemActions";
import {availableFor,requested,stockMessage} from "@/lib/purchaseStock";
import {usePurchaseStock} from "@/lib/usePurchaseStock";
import { NO_IMAGE } from "@/lib/defaults";
import { Icon } from '@/components/shared/Icon';
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {ArrowLeft, CreditCard, Landmark, Globe, X} from 'lucide-react';
import SafeImage from "@/components/shared/SafeImage";
import { useAppDialog } from "@/components/shared/AppDialog";
import ShippingForm from "@/components/shared/ShippingForm";
import { checkoutAttempt, useShippingQuote } from "./useShippingQuote";
import ShippingNotice from "@/components/shared/ShippingNotice";
import { PAY_METHOD_DEFS, DEFAULT_PAY_METHODS, type PayMethod } from "@/lib/payMethods";
import {
  ARON_CURRENCIES,
  ARON_CURRENCY_LABEL,
  ARON_CURRENCY_SYMBOL,
  krwToForeign,
  type AronCurrency,
  type AronRates,
} from "@/lib/aronCurrency";

interface CheckoutItem {
  sessionInfo?:CartSession|null;
  cartItemId?: string;
  stock?:number;
  // PRODUCT: 카탈로그 상품(Product) / DIRECT: 셀러 일반상품(DirectProduct)
  itemType: "PRODUCT" | "DIRECT";
  productId: string;
  name: string;
  thumbnail: string | null;
  sellerId: string;
  sellerName: string;
  variantId: string | null;
  variantName: string | null;
  /** 일반상품(DIRECT) 옵션 선택값 — 주문 API 가 다시 검증한다 */
  selectedOptions?: { name: string; label: string }[];
  price: number;
  quantity: number;
  shippingFee: number;
  freeShipping: boolean;
  freeShippingThreshold: number | null;
  /** 숏폼에서 바로 구매 — 숏폼 전용 할인(주문 API 가 다시 계산한다) */
  shortFormItemId?: string | null;
  shortformRate?: number | null;
  listPrice?: number | null;
  /** 방송 화면에서 구매 — 방송 특가(주문 API 가 다시 계산하고, 값이 달라졌으면 다시 확인받는다) */
  liveStreamId?: string | null;
  livePrice?: number | null;
}

// 장바구니 할인 설정 (셀러별) — 소계가 threshold 이상이면 rate% 할인
interface CartDiscountInfo {
  threshold: number;
  rate: number;
  label: string;
}

interface SeedpayPrepareResponse {
  pgJsUrl: string;
  isProduction: boolean;
  form: Record<string, string>;
}

// 간편결제(네이버페이)는 별도 버튼이 아니라 SeedPay 카드 결제창 안에서 고른다 —
// 결제창이 카드사와 간편결제사를 함께 보여주므로 여기서 갈라 둘 이유가 없다.
// 어떤 버튼을 보여줄지는 셀러 설정(enabledPayMethods)이 정한다 — lib/payMethods.ts
const PAY_METHOD_ICONS: Record<PayMethod, typeof CreditCard> = {
  CARD: CreditCard,
  BANK: Landmark,
  ALIPAY: Globe,
  UNIONPAY: Globe,
};

const formatPrice = (n: number) => n.toLocaleString("ko-KR") + "원";

const SEEDPAY_PG_JS_URL = "https://pay.seedpayments.co.kr/js/pgAsistant.js";

// pgAsistant.js — postMessage 콜백(returnData) 및 payResultSubmit 함수를 위해 로드.
// SendPay() 자체는 사용하지 않고(Next.js 환경에서 iframe target lookup 실패) 직접 모달을 만든다.
function loadSeedpayScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") return reject(new Error("server"));
    if ((window as any).SendPay) return resolve();
    const existing = document.querySelector('script[data-seedpay="1"]');
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("스크립트 로드 실패")));
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = false;
    script.dataset.seedpay = "1";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("결제 모듈을 불러오지 못했습니다."));
    document.head.appendChild(script);
  });
}

// PG 결제 모달. iframe.src 로 same-origin launch endpoint 를 로드하여 iframe 내부에서
// 자체적으로 PG 결제창으로 form 을 post 한다. cross-frame target lookup 회피.
//
// onCloseRequest: 사용자가 X 버튼/mask/ESC 로 닫으려 할 때 호출. 모달 자체 제거는
// 호출자가 confirm 결과에 따라 closePgModal() 로 직접 해야 한다.
function openPgModal(launchPath: string, onCloseRequest?: () => void) {
  closePgModal();

  const layer = document.createElement("div");
  layer.id = "pg_layer";

  const mask = document.createElement("div");
  mask.id = "pgPayMask";
  mask.style.cssText =
    "position:fixed;z-index:9000;background:#000;opacity:0.6;left:0;top:0;width:100%;height:100%;";
  if (onCloseRequest) mask.addEventListener("click", onCloseRequest);
  layer.appendChild(mask);

  const win = document.createElement("div");
  win.id = "pgPayWindow";
  win.style.cssText =
    "position:fixed;top:0;left:0;width:100%;height:100%;z-index:10000;";

  const iframe = document.createElement("iframe");
  iframe.id = "pg_pay_frame";
  iframe.name = "pg_pay_frame";
  iframe.setAttribute("frameborder", "no");
  iframe.setAttribute("scrolling", "no");
  iframe.style.cssText = "width:100%;height:100%;border:0;display:block;background:#fff;";

  iframe.src = launchPath;

  win.appendChild(iframe);

  // 좌상단 X 닫기 버튼 — iframe 위에 떠있으므로 PG 결제창 UI 와 무관하게 항상 동작.
  // PG 결제창 자체 X 는 우상단에 있으므로, 겹치지 않도록 좌상단에 배치한다.
  if (onCloseRequest) {
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "결제 취소");
    closeBtn.innerHTML = "&times;";
    closeBtn.style.cssText =
      "position:fixed;top:12px;left:12px;width:40px;height:40px;border:0;border-radius:50%;background:rgba(0,0,0,0.55);color:#fff;font-size:24px;line-height:1;cursor:pointer;z-index:10001;display:flex;align-items:center;justify-content:center;";
    closeBtn.addEventListener("click", onCloseRequest);
    layer.appendChild(closeBtn);
  }

  layer.appendChild(win);
  document.body.appendChild(layer);

  // ESC 키
  if (onCloseRequest) {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRequest();
    };
    document.addEventListener("keydown", onKey);
    (layer as any).__escHandler = onKey;
  }
}

function closePgModal() {
  const old = document.getElementById("pg_layer");
  if (!old) return;
  const handler = (old as any).__escHandler;
  if (handler) document.removeEventListener("keydown", handler);
  old.remove();
}

function openSeedpayModal(orderId: string, payMethod: string, onCloseRequest?: () => void) {
  openPgModal(
    `/api/payments/seedpay/launch?orderId=${encodeURIComponent(orderId)}&payMethod=${encodeURIComponent(payMethod)}`,
    onCloseRequest,
  );
}

export default function CheckoutClient({
  item: singleItem,
  items: cartItems,
  isGuest = false,
  payMethods = DEFAULT_PAY_METHODS,
  foreignRates = {},
}: {
  /** 바로 구매 — 상품 하나(수량 조절 가능) */
  item?: CheckoutItem;
  /** 2026-12-09 장바구니 결제 — 같은 셀러 상품 여러 개(수량은 장바구니에서 정한 값). 방송에서 담은 상품은 liveStreamId·livePrice 를 가진다 */
  items?: CheckoutItem[];
  // 비회원 주문 — 쿠폰(회원 전용)·배송지 저장을 숨기고 비회원 안내를 노출한다.
  isGuest?: boolean;
  // 셀러가 켜 둔 결제수단 (서버에서 parseEnabledPayMethods 로 정리된 값)
  payMethods?: PayMethod[];
  // 알리·유니온 결제 가능한 통화별 환율 (1 단위 당 원). 해외결제 미설정이면 빈 객체
  foreignRates?: AronRates;
}) {
  const router = useRouter();
  const { appAlert, appConfirm } = useAppDialog();
  const isCart = !!cartItems && cartItems.length > 0;
  // 대표 상품(셀러·배송 기준 등) — 장바구니는 모두 같은 셀러 상품이다(서버 page.tsx 가 확인)
  const item = (isCart ? cartItems![0] : singleItem) as CheckoutItem;
  const [quantity, setQuantity] = useState(item.quantity);
  // 결제할 줄 — 바로 구매는 화면에서 바꾼 수량을 쓴다
  const lines: CheckoutItem[] = isCart ? cartItems! : [{ ...item, quantity }];
  const inventory=usePurchaseStock(lines.filter(l=>l.itemType!=="DIRECT").map(l=>l.productId));
  function available(line:CheckoutItem) {
    const fresh = inventory.get(line.productId);
    return fresh ? availableFor(fresh,line.variantId) : line.stock ?? 999;
  }
  const shortage=lines.some(line=>requested(lines,line)>available(line));
  const [ordering, setOrdering] = useState(false);
  const [shipping, setShipping] = useState({ name: "", phone: "", zipCode: "", address: "", addressDetail: "", memo: "" });
  const [cartDiscount, setCartDiscount] = useState<CartDiscountInfo | null>(null);
  const payMethodOptions = PAY_METHOD_DEFS.filter((m) => payMethods.includes(m.value));
  // 결제수단이 하나뿐이면 고를 필요 없이 미리 선택해 둔다.
  const [payMethod, setPayMethod] = useState<PayMethod | null>(
    payMethodOptions.length === 1 ? payMethodOptions[0].value : null,
  );
  // 알리·유니온 청구 통화 — 결제 가능한 통화 중 첫 번째(CNY 우선)를 기본으로 한다.
  const foreignCurrencies = ARON_CURRENCIES.filter((c) => !!foreignRates[c]);
  const [foreignCurrency, setForeignCurrency] = useState<AronCurrency | null>(foreignCurrencies[0] ?? null);
  const pendingOrderIdRef = useRef<string | null>(null);
  // 같은 페이지 모달/팝업 결제(데스크톱 SeedPay·스마트로) 진행 중에만 true.
  // 이 값이 true 인 상태로 페이지를 이탈하면 PENDING 주문을 자동 abort 해 재고를 복원한다.
  // 전체 페이지 리다이렉트형 결제(ONGI 계좌·모바일 SeedPay)는 정상 이동도 이탈로 오인되므로 arm 하지 않는다.
  const exitAbortArmedRef = useRef<boolean>(false);
  const [couponInput, setCouponInput] = useState("");
  const [appliedCouponCode, setAppliedCouponCode] = useState<string | null>(null);
  const [couponDiscountAmount, setCouponDiscountAmount] = useState(0);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  // 보유 쿠폰 자동 적용(2026-12-16, 인수인계 B8) — 받은 쿠폰 중 이 결제에 가장 많이 깎이는 쿠폰을 먼저 적용해 둔다.
  // 구매자가 쿠폰을 직접 빼면(X) 다시 자동으로 넣지 않는다. 수량이 바뀌면 할인액을 다시 계산한다.
  type OwnedCoupon = { code: string; label: string; valid: boolean; discountAmount: number; error: string | null };
  const [ownedCoupons, setOwnedCoupons] = useState<OwnedCoupon[]>([]);
  const [couponAuto, setCouponAuto] = useState(false);
  const couponClearedRef = useRef(false);
  const appliedCouponRef = useRef<string | null>(null);
  appliedCouponRef.current = appliedCouponCode;

  useEffect(() => {
    fetch(`/api/buyer/discount-info?discountOnly=1&sellerId=${item.sellerId}`)
      .then((r) => r.json())
      .then((d) => setCartDiscount(d.cartDiscount || null))
      .catch(() => {});
  }, [item.sellerId]);

  useEffect(() => {
    loadSeedpayScript(SEEDPAY_PG_JS_URL).catch(() => {});
  }, []);


  // 결제 미완료 상태로 페이지를 이탈(브라우저 뒤로가기·탭 닫기·SPA 라우팅 등)하면
  // 주문 생성 시 차감된 일반상품(DirectProduct) 재고가 PENDING 주문에 묶여 "품절"이 된다.
  // 이탈 시점에 자동으로 abort 를 호출해 재고를 즉시 복원한다.
  // - exitAbortArmedRef 가 true(같은 페이지 모달/팝업 결제 진행 중)인 경우에만 동작.
  // - 결제 성공 콜백에서 disarm 하므로 완료될 결제를 취소하지 않는다.
  // - 30분 뒤 서버 스위퍼(cleanupStalePendingOrders)도 동일하게 재고를 복원하는 최종 안전망이다.
  useEffect(() => {
    const abortPending = (useBeacon: boolean) => {
      if (!exitAbortArmedRef.current) return;
      const oid = pendingOrderIdRef.current;
      if (!oid) return;
      exitAbortArmedRef.current = false;
      pendingOrderIdRef.current = null;
      const url = `/api/orders/${oid}/abort`;
      // 페이지 언로드(하드 내비게이션) 중에는 fetch 가 취소될 수 있어 sendBeacon 사용.
      if (useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        try {
          navigator.sendBeacon(url);
          return;
        } catch {
          /* fallthrough to fetch */
        }
      }
      fetch(url, { method: "POST", keepalive: true }).catch(() => {});
    };
    const onPageHide = () => abortPending(true);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      // SPA 소프트 내비게이션(뒤로가기)으로 컴포넌트가 언마운트될 때 복원.
      abortPending(false);
    };
  }, []);

  const totalPrice = lines.reduce((s, l) => s + l.price * l.quantity, 0);
  // 장바구니 할인 — 소계가 기준금액 이상이면 적용 (확정 계산은 서버 api/orders)
  const cartDiscountEligible = !!cartDiscount && totalPrice >= cartDiscount.threshold;
  const discountAmount =
    cartDiscount && cartDiscountEligible ? Math.round(totalPrice * cartDiscount.rate / 100) : 0;
  const appliedDiscount = Math.max(0, Math.min(couponDiscountAmount, totalPrice - discountAmount));
  const fullAddress = [shipping.address.trim(), shipping.addressDetail.trim()].filter(Boolean).join(" ");
  const orderData = {
    sellerId: item.sellerId,
    items: lines.map((l) => ({
      cartItemId: l.cartItemId,
      itemType: l.itemType,
      productId: l.productId,
      variantId: l.variantId,
      productName: l.name,
      variantName: l.variantName,
      selectedOptions: l.selectedOptions,
      price: l.price,
      quantity: l.quantity,
      ...(l.shortFormItemId ? { shortFormItemId: l.shortFormItemId } : {}),
      ...(l.liveStreamId ? { liveStreamId: l.liveStreamId, livePrice: l.livePrice } : {}),
    })),
    shippingAddress: fullAddress,
    couponCode: appliedCouponCode || undefined,
  };
  const payload = shipping.address.trim() ? JSON.stringify({ ...orderData, quoteOnly: true }) : "";
  const { quote: shippingPlan, pending, error: quoteError, retry } = useShippingQuote(payload, totalPrice, discountAmount + appliedDiscount);
  const shippingFee = shippingPlan?.shippingFee ?? 0;
  const finalTotal = shippingPlan?.total ?? 0;
  const submitting = useRef(false);
  const activePayload = useRef(payload);
  activePayload.current = payload;

  // 모바일 결제창에서 뒤로 돌아오면 브라우저가 이전 React 상태를 그대로 복구할 수 있다.
  useEffect(() => {
    const resume = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setOrdering(false);
      retry();
    };
    window.addEventListener("pageshow", resume);
    return () => window.removeEventListener("pageshow", resume);
  }, [retry]);

  // SeedPay 결제창 콜백 — 함수명 변경 불가.
  useEffect(() => {
    const w = window as any;
    w.pay_result_submit = function pay_result_submit() {
      // 결제 성공 진행 → 이탈 abort 해제(완료될 주문을 취소하지 않도록).
      exitAbortArmedRef.current = false;
      pendingOrderIdRef.current = null;
      try {
        w.payResultSubmit?.();
      } catch (e) {
        console.error("[seedpay] payResultSubmit threw", e);
      }
    };
    w.pay_result_close = function pay_result_close() {
      exitAbortArmedRef.current = false;
      const oid = pendingOrderIdRef.current;
      pendingOrderIdRef.current = null;
      setOrdering(false);
      closePgModal();
      if (oid) {
        fetch(`/api/orders/${oid}/abort`, { method: "POST" }).catch(() => {}).finally(retry);
      }
    };
    return () => {
      try {
        delete w.pay_result_submit;
        delete w.pay_result_close;
      } catch {}
    };
  }, [appAlert, retry]);

  async function cancelPending() {
    if (!pending?.canAbort || !await appConfirm(pending.opened
      ? "이미 입금했거나 결제를 마쳤다면 취소하지 말고 기다려 주세요. 아직 결제하지 않았다면 취소하고 새로 주문할까요?"
      : "이 주문의 결제를 취소하고 배송비를 다시 계산할까요?")) return;
    try {
      const response = await fetch("/api/orders/" + pending.id + "/abort", { method: "POST" });
      if (!response.ok) await appAlert((await response.json()).error || "주문 상태를 확인해 주세요.");
    } catch { await appAlert("취소 여부를 확인하지 못했어요. 주문 상태를 다시 확인해 주세요."); }
    retry();
  }

  const handleApplyCoupon = async () => {
    if (!couponInput.trim()) return;
    setCouponLoading(true);
    setCouponError(null);
    try {
      // 2026-12-09 할인권(지정 상품 전용)을 확인할 수 있게 담은 상품·단가도 함께 보낸다 — 상품id:단가:수량
      const linesParam = lines.map((l) => `${l.productId}:${Math.round(l.price)}:${l.quantity}`).join(",");
      const res = await fetch(`/api/coupons/validate?code=${encodeURIComponent(couponInput.trim())}&totalAmount=${totalPrice}&sellerId=${encodeURIComponent(item.sellerId)}&lines=${encodeURIComponent(linesParam)}`);
      const data = await res.json();
      if (data.valid) {
        setCouponAuto(false);
        setAppliedCouponCode(couponInput.trim().toUpperCase());
        setCouponDiscountAmount(data.discountAmount);
        setCouponError(null);
      } else {
        setAppliedCouponCode(null);
        setCouponDiscountAmount(0);
        setCouponError(data.error || "쿠폰 적용에 실패했습니다.");
      }
    } catch {
      setCouponError("쿠폰 확인 중 오류가 발생했습니다.");
    } finally {
      setCouponLoading(false);
    }
  };

  const applyOwnedCoupon = (c: OwnedCoupon) => {
    setAppliedCouponCode(c.code);
    setCouponDiscountAmount(c.discountAmount);
    setCouponInput("");
    setCouponError(null);
    setCouponAuto(false);
  };

  const couponLinesKey = lines.map((l) => `${l.productId}:${Math.round(l.price)}:${l.quantity}`).join(",");
  useEffect(() => {
    if (isGuest) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/coupons/owned?totalAmount=${totalPrice}&sellerId=${encodeURIComponent(item.sellerId)}&lines=${encodeURIComponent(couponLinesKey)}`, { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        const list: OwnedCoupon[] = Array.isArray(data.coupons) ? data.coupons : [];
        setOwnedCoupons(list);
        const applied = appliedCouponRef.current;
        if (applied) {
          const mine = list.find((c) => c.code === applied);
          if (mine?.valid) setCouponDiscountAmount(mine.discountAmount);
          else if (mine && !mine.valid) {
            // 수량을 줄여 최소 주문금액 아래로 내려가는 등 더는 쓸 수 없게 되면 빼고 알려 준다
            setAppliedCouponCode(null);
            setCouponDiscountAmount(0);
            setCouponAuto(false);
            setCouponError(mine.error || "이 쿠폰은 지금 주문에 쓸 수 없어요.");
          }
          return;
        }
        if (!couponClearedRef.current && data.best?.valid) {
          setAppliedCouponCode(data.best.code);
          setCouponDiscountAmount(data.best.discountAmount);
          setCouponAuto(true);
          setCouponError(null);
        }
      } catch { /* 쿠폰 목록은 없어도 결제는 된다 */ }
    }, 350);
    return () => { cancelled = true; clearTimeout(t); };
  }, [isGuest, totalPrice, item.sellerId, couponLinesKey]);

  const handleRemoveCoupon = () => {
    couponClearedRef.current = true;
    setCouponAuto(false);
    setAppliedCouponCode(null);
    setCouponDiscountAmount(0);
    setCouponInput("");
    setCouponError(null);
  };

  const handleOrder = async () => {
    if (!shippingPlan || submitting.current || ordering) return;
    if (!shipping.name || !shipping.phone || !shipping.address) {
      appAlert("배송 정보를 모두 입력해주세요.");
      return;
    }
    if(shortage){void appAlert("남은 수량과 옵션을 다시 확인해 주세요.");return;}
    if (!payMethod) {
      appAlert("결제 수단을 선택해주세요.");
      return;
    }

    const isMobile = /Mobi|Android|iPhone|iPad|iPod|BlackBerry|Windows Phone/i.test(
      navigator.userAgent,
    );

    submitting.current = true;
    setOrdering(true);
    try {
      // 배송지 자동 저장은 회원 전용 (/api/addresses 는 로그인 필요)
      if (!isGuest && (window as any).__saveShippingAddress) {
        await (window as any).__saveShippingAddress();
      }

      const token = await checkoutAttempt(payload);
      if (activePayload.current !== payload) { setOrdering(false); return; }
      const orderRes = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...orderData, shippingName: shipping.name, shippingPhone: shipping.phone, shippingMemo: shipping.memo,
          expectedTotal: finalTotal, expectedQuote: shippingPlan, attempt: token.attempt,
        }),
      });

      if (!orderRes.ok) {
        const data = await orderRes.json().catch(() => ({}));
        if (orderRes.status < 500) token.clear();
        retry();
        if (data.code === "REPLAY" && data.prior?.paymentStatus === "COMPLETED") {
          router.replace("/checkout/complete?orderId=" + encodeURIComponent(data.prior.id));
          return;
        }
        // 방송 특가가 끝났거나 바뀐 경우 — 주문은 만들어지지 않았다. 바뀐 가격을 다시 보여 주고 구매자가 직접 다시 누르게 한다.
        if (data.code === "LIVE_PRICE_ENDED" || data.code === "LIVE_PRICE_CHANGED" || data.code === "COUPON_CHANGED" || data.code === "TOTAL_CHANGED") {
          await appAlert(data.error || "가격이 바뀌었어요. 다시 확인해 주세요.");
          if (data.code === "COUPON_CHANGED") handleRemoveCoupon();
          const discounts = await fetch("/api/buyer/discount-info?discountOnly=1&sellerId=" + encodeURIComponent(item.sellerId), { cache: "no-store" });
          if (discounts.ok) setCartDiscount((await discounts.json()).cartDiscount ?? null);
          router.refresh();
          setOrdering(false);
          return;
        }
        window.dispatchEvent(new Event("klb:stock"));
        appAlert(data.error || "주문 생성에 실패했습니다.");
        setOrdering(false);
        return;
      }
      const { order } = await orderRes.json();
      token.clear();
      const orderId: string = order.id;
      pendingOrderIdRef.current = orderId;

      // 결제 분기: BANK → ONGI(계좌), CARD → SeedPay(카드·네이버페이).
      if (payMethod === "BANK") {
        const prepRes = await fetch("/api/payments/ongi/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId }),
        });
        if (!prepRes.ok) {
          const data = await prepRes.json().catch(() => ({}));
          await fetch(`/api/orders/${orderId}/abort`, { method: "POST" }).catch(() => {}).finally(retry);
          pendingOrderIdRef.current = null;
          appAlert(data.error || "결제 준비에 실패했습니다.");
          setOrdering(false);
          return;
        }
        const { checkoutUrl } = (await prepRes.json()) as { checkoutUrl: string };
        // ONGI 결제창은 같은 창에서 이동(앱 웹뷰 호환). 완료 후 return_url 로 복귀한다.
        window.location.href = checkoutUrl;
        return;
      }

      // ALIPAY·UNIONPAY → 아론(위안화·달러 결제). ONGI 와 같이 같은 창에서 결제창으로 이동하고,
      // 끝나면 /api/payments/aron/return → /checkout/complete 로 돌아와 상태를 폴링한다.
      if (payMethod === "ALIPAY" || payMethod === "UNIONPAY") {
        const prepRes = await fetch("/api/payments/aron/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId, method: payMethod, currency: foreignCurrency }),
        });
        if (!prepRes.ok) {
          const data = await prepRes.json().catch(() => ({}));
          await fetch(`/api/orders/${orderId}/abort`, { method: "POST" }).catch(() => {}).finally(retry);
          pendingOrderIdRef.current = null;
          appAlert(data.error || "결제 준비에 실패했습니다.");
          setOrdering(false);
          return;
        }
        const { payUrl } = (await prepRes.json()) as { payUrl: string };
        window.location.href = payUrl;
        return;
      }

      // CARD → SeedPay.
      // 모바일 SeedPay 결제창은 리다이렉트 기반(pgAsistant.js 모바일 분기)이라, iframe 으로 띄우면
      // 결제창 닫기 시 SeedPay 도메인 상대경로로 이동해 Whitelabel Error Page 가 뜬다.
      // → 모바일은 벤더 기본 동작과 동일하게 launch 엔드포인트로 전체 페이지 이동(top-level POST)한다.
      if (isMobile) {
        window.location.href =
          `/api/payments/seedpay/launch?orderId=${encodeURIComponent(orderId)}` +
          `&payMethod=${encodeURIComponent(payMethod)}&full=1`;
        return;
      }

      const prepRes = await fetch("/api/payments/seedpay/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, payMethod }),
      });
      if (!prepRes.ok) {
        const data = await prepRes.json().catch(() => ({}));
        await fetch(`/api/orders/${orderId}/abort`, { method: "POST" }).catch(() => {}).finally(retry);
        pendingOrderIdRef.current = null;
        appAlert(data.error || "결제 준비에 실패했습니다.");
        setOrdering(false);
        return;
      }
      const prep: SeedpayPrepareResponse = await prepRes.json();

      try {
        await loadSeedpayScript(SEEDPAY_PG_JS_URL);
      } catch (e: any) {
        await fetch(`/api/orders/${orderId}/abort`, { method: "POST" }).catch(() => {}).finally(retry);
        pendingOrderIdRef.current = null;
        appAlert(e?.message || "결제 모듈 로드 실패");
        setOrdering(false);
        return;
      }

      // pgAsistant.js 의 message listener (returnData) 와 payResultSubmit 함수가 부모에서
      // 활성 상태여야 SeedPay 결제 완료 후 콜백이 처리된다.
      if (typeof (window as any).payResultSubmit !== "function") {
        appAlert("결제 모듈이 초기화되지 않았습니다. 새로고침 후 다시 시도해주세요.");
        await fetch(`/api/orders/${orderId}/abort`, { method: "POST" }).catch(() => {}).finally(retry);
        pendingOrderIdRef.current = null;
        setOrdering(false);
        return;
      }
      // 모달 닫기 핸들러 — X 버튼·mask 클릭·ESC 시 발동.
      // 이중 클릭 가드: 한번 트리거되면 즉시 비활성화.
      let closeArmed = true;
      const handleClose = async () => {
        if (!closeArmed) return;
        const ok = await appConfirm("결제를 취소하시겠습니까?");
        if (!ok) return;
        closeArmed = false;
        exitAbortArmedRef.current = false;
        closePgModal();
        const oid = pendingOrderIdRef.current;
        pendingOrderIdRef.current = null;
        setOrdering(false);
        if (oid) {
          fetch(`/api/orders/${oid}/abort`, { method: "POST" }).catch(() => {}).finally(retry);
        }
      };
      // 데스크톱 SeedPay 는 같은 페이지 위 모달(iframe)로 결제한다. 이 상태로 브라우저 뒤로가기
      // 등으로 이탈하면 handleClose 가 발동하지 않아 재고가 묶이므로 이탈 abort 를 arm.
      exitAbortArmedRef.current = true;
      openSeedpayModal(orderId, payMethod, handleClose);
    } catch (err) {
      retry();
      appAlert(`주문 처리 중 오류: ${(err as any)?.message || "알 수 없는 오류"}`);
      setOrdering(false);
    } finally {
      submitting.current = false;
    }
  };

  return (
    <>
      {discountAmount > 0 && (
        <div className="mx-4 mt-4">
          <div className="bg-gradient-to-r from-brand-50 to-purple-50 rounded-xl border border-brand-100 p-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-gray-600 flex items-center gap-1">
                <Icon name="Cart" size={10} className="text-brand-500" />장바구니 할인 ({cartDiscount!.rate}%)
              </span>
              <span className="text-brand-600 font-semibold">-{formatPrice(discountAmount)}</span>
            </div>
          </div>
        </div>
      )}

      <div className="px-4 pt-4 space-y-2">
        {item.sessionInfo && <h2 className="text-sm font-bold text-brand-800"><SessionLabel session={item.sessionInfo}/></h2>}
        {lines.map((item, lineIdx) => (
        <div key={`${item.productId}-${item.variantId ?? ""}-${lineIdx}`} className="bg-white rounded-xl border border-gray-100 p-3" data-testid="checkout-line">
          <div className="flex gap-3">
            <Link href={`/products/${item.productId}?`+new URLSearchParams({sellerId:item.sellerId,...(item.liveStreamId?{live:item.liveStreamId}:{})})} className="flex-shrink-0">
              <div className="w-20 h-20 rounded-lg overflow-hidden bg-gray-100">
                <SafeImage placeholder={NO_IMAGE} src={item.thumbnail} alt={item.name} width={80} height={80} fallbackText="No Img" />
              </div>
            </Link>
            <div className="flex-1 min-w-0">
              <p className="text-xs text-gray-400 mb-0.5">{item.sellerName}</p>
              <div className="flex items-start gap-1">
                <p className="text-sm font-medium text-gray-900 truncate flex-1">{item.name}</p>
              </div>
              <p role="status" className="text-xs text-gray-700">{stockMessage(available(item))}{available(item)!==item.stock && " · 재고 변경"}</p>
              {requested(lines,item)>available(item) && <div className="text-sm font-bold text-red-700">
                주문 가능 수량을 초과했어요.{" "}
                <a className="underline" href={isCart ? "/cart" : "/products/"+encodeURIComponent(item.productId)+"?"+new URLSearchParams({sellerId:item.sellerId,...(item.liveStreamId?{live:item.liveStreamId,from:"live"}:{})})}>수량·옵션 다시 선택</a>
              </div>}
              {item.variantName && (
                <p className="text-[11px] text-gray-400 mt-0.5">{item.variantName}</p>
              )}
              <div className="flex flex-wrap items-center gap-1.5 mt-1 [&>*]:whitespace-nowrap">
                {item.shortformRate && item.listPrice ? (
                  <>
                    <span className="text-[11px] text-gray-400 line-through">{formatPrice(item.listPrice)}</span>
                    <span className="text-[10px] bg-rose-50 text-rose-600 px-1.5 py-0.5 rounded-full font-bold">숏폼 {item.shortformRate}%</span>
                  </>
                ) : null}
                {item.liveStreamId && item.listPrice ? (
                  <>
                    <span className="text-[11px] text-gray-400 line-through">{formatPrice(item.listPrice)}</span>
                    <span className="text-[10px] bg-rose-50 text-rose-600 px-1.5 py-0.5 rounded-full font-bold">방송 특가</span>
                  </>
                ) : null}
                <p className="text-sm font-bold text-gray-900">{formatPrice(item.price)}</p>
                {discountAmount > 0 && (
                  <span className="text-[9px] bg-brand-50 text-brand-600 px-1.5 py-0.5 rounded-full font-medium">
                    장바구니 할인 {cartDiscount!.rate}%
                  </span>
                )}
              </div>
              {isCart ? (
                <p className="text-[11px] text-gray-500 mt-2">수량 {item.quantity}개</p>
              ) : (
              <div className="flex min-h-12 items-center">
                <QuantityStepper name={item.name} quantity={quantity} onChange={setQuantity}
                  disabled={ordering} canIncrease={quantity<available(item)}/>
              </div>
              )}
            </div>
          </div>
        </div>
        ))}
      </div>

      {isGuest && (
        <div className="mx-4 mt-4">
          <div className="bg-brand-50 border border-brand-200 rounded-xl p-3">
            <p className="text-xs font-bold text-brand-800 mb-1">비회원 주문으로 진행합니다</p>
            <p className="text-[11px] text-brand-700 leading-relaxed">
              결제 완료 후 표시되는 <b>주문번호</b>를 꼭 보관해 주세요.
              주문번호와 주문 시 입력한 연락처로{" "}
              <Link href="/guest/orders" className="underline font-semibold">비회원 주문 조회</Link>
              에서 배송 상태를 확인할 수 있습니다.
            </p>
          </div>
        </div>
      )}

      <div className="px-4 mt-4">
        <ShippingForm value={shipping} onChange={setShipping} isGuest={isGuest} />
      </div>

      {/* 쿠폰 입력 — 쿠폰은 수령/사용 이력이 계정에 묶여 있어 회원 전용 */}
      {!isGuest && (
      <div className="px-4 mt-4">
        <div className="bg-white rounded-xl border border-gray-100 p-4">
          <h3 className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-1.5">
            <Icon name="Coupon" size={15} className="text-brand-500" /> 쿠폰
            <span className="text-[11px] font-normal text-gray-400">라이브·게임 당첨 쿠폰</span>
          </h3>
          {appliedCouponCode ? (
            <div className="flex items-center gap-2 bg-brand-50 border border-brand-100 rounded-lg px-3 py-2.5">
              <Icon name="Check" size={15} className="text-brand-500 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-[12px] font-bold text-brand-700">{ownedCoupons.find((c) => c.code === appliedCouponCode)?.label ?? appliedCouponCode}</p>
                <p className="text-[11px] text-brand-500">-{formatPrice(appliedDiscount)} 할인 적용{couponAuto ? " · 보유 쿠폰 중 할인이 가장 큰 쿠폰을 자동으로 적용했어요" : ""}</p>
              </div>
              <button onClick={handleRemoveCoupon} className="text-gray-400 hover:text-gray-600 flex-shrink-0">
                <X size={16} />
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={couponInput}
                  onChange={e => { setCouponInput(e.target.value.toUpperCase()); setCouponError(null); }}
                  onKeyDown={e => e.key === "Enter" && handleApplyCoupon()}
                  placeholder="쿠폰 코드를 입력해주세요"
                  className="min-w-0 flex-1 text-sm border border-gray-200 rounded-lg px-3 py-2.5 focus:outline-none focus:ring-1 focus:ring-brand-400"
                />
                <button
                  onClick={handleApplyCoupon}
                  disabled={couponLoading || !couponInput.trim()}
                  className="px-4 py-2.5 bg-brand-500 text-white text-sm font-medium rounded-lg hover:bg-brand-600 disabled:opacity-50 flex-shrink-0"
                >
                  {couponLoading ? "확인 중..." : "적용"}
                </button>
              </div>
              {couponError && (
                <p className="text-[11px] text-red-500">{couponError}</p>
              )}
            </div>
          )}
          {ownedCoupons.some((c) => c.valid && c.code !== appliedCouponCode) && (
            <div className="mt-2.5 space-y-1.5" data-testid="owned-coupons">
              <p className="text-[11px] font-semibold text-gray-500">{appliedCouponCode ? "다른 보유 쿠폰" : "보유 쿠폰"}</p>
              {ownedCoupons.filter((c) => c.valid && c.code !== appliedCouponCode).map((c) => (
                <button key={c.code} type="button" onClick={() => applyOwnedCoupon(c)}
                  className="flex w-full items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-left hover:border-brand-300 hover:bg-brand-50/40">
                  <Icon name="Coupon" size={13} className="flex-shrink-0 text-brand-500" />
                  <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-gray-800">{c.label}</span>
                  <span className="flex-shrink-0 text-[12px] font-bold text-brand-600">-{formatPrice(c.discountAmount)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      )}

      <div className="px-4 mt-4">
        <div className="bg-white rounded-xl border border-gray-100 p-4">
          <h3 className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-1.5"><Icon name="CreditCard_icon" size={15} /> 결제 수단</h3>
          <div className={`grid gap-2 ${payMethodOptions.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
            {payMethodOptions.map((m) => {
              const Icon = PAY_METHOD_ICONS[m.value];
              const selected = payMethod === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setPayMethod(m.value)}
                  className={`flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-lg border transition ${
                    selected
                      ? "border-brand-500 bg-brand-50 text-brand-600"
                      : "border-gray-200 bg-white text-gray-600 hover:border-gray-300"
                  }`}
                >
                  <Icon size={20} strokeWidth={1.5} />
                  <span className="text-xs font-medium">{m.label}</span>
                  <span className="text-[10px] text-gray-400">{m.description}</span>
                </button>
              );
            })}
          </div>
          {(payMethod === "ALIPAY" || payMethod === "UNIONPAY") && foreignCurrency && foreignRates[foreignCurrency] && (
            <div className="mt-3 bg-gray-50 rounded-lg px-3 py-2">
              {foreignCurrencies.length > 1 && (
                <div className="flex gap-1.5 mb-2">
                  {foreignCurrencies.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setForeignCurrency(c)}
                      className={`flex-1 py-1.5 rounded-md border text-[11px] font-medium transition ${
                        foreignCurrency === c
                          ? "border-brand-500 bg-white text-brand-600"
                          : "border-gray-200 bg-white text-gray-500 hover:border-gray-300"
                      }`}
                    >
                      {ARON_CURRENCY_LABEL[c]} ({c})
                    </button>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-gray-500">
                {ARON_CURRENCY_LABEL[foreignCurrency]}로 결제됩니다 · 약{" "}
                <b className="text-gray-800">
                  {shippingPlan ? ARON_CURRENCY_SYMBOL[foreignCurrency] + krwToForeign(finalTotal, foreignRates[foreignCurrency]!) : "배송비 확인 후 표시"}
                </b>
                <span className="text-gray-400">
                  {" "}(1 {foreignCurrency} = {foreignRates[foreignCurrency]!.toLocaleString("ko-KR")}원)
                </span>
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="px-4 mt-4">
        <div className="bg-white rounded-xl border border-gray-100 p-4">
          <h3 className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-1.5"><Icon name="Receipt_icon" size={15} /> 결제 요약</h3>
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">상품 금액</span>
              <span className="font-medium">{formatPrice(totalPrice)}</span>
            </div>
            {discountAmount > 0 && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-brand-600 flex items-center gap-1"><Icon name="Tag" size={12} />할인</span>
                <span className="font-medium text-brand-600">-{formatPrice(discountAmount)}</span>
              </div>
            )}
            {couponDiscountAmount > 0 && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-brand-600 flex items-center gap-1"><Icon name="Coupon" size={12} />쿠폰 할인</span>
                <span className="font-medium text-brand-600">-{formatPrice(appliedDiscount)}</span>
              </div>
            )}
            {cartDiscount && !cartDiscountEligible && (
              <p className="text-[10px] text-gray-400">
                {formatPrice(cartDiscount.threshold - totalPrice)} 더 구매하면 {cartDiscount.rate}% 장바구니 할인
              </p>
            )}
            {!shippingPlan ? (
              <div role="status" className="space-y-2 rounded-xl bg-gray-50 p-3 text-sm text-gray-700">
                {pending ? <>
                  <p>같은 배송지에서 진행 중인 결제가 있어요.</p>
                  <a className="block break-all underline" href={"/my/orders/" + pending.id}>내 주문 확인 · {pending.orderNumber}</a>
                  {pending.canAbort ?
                    <button type="button" className="mr-3 py-2 font-semibold text-brand-700" onClick={cancelPending}>결제 취소 후 다시 시도</button>
                    : <p>승인 여부를 확인하고 있어요. 결과가 확인되면 다시 계산합니다.</p>}
                  <button type="button" className="py-2 underline" onClick={retry}>결제 상태 확인</button>
                </> : !payload ? "배송지 입력 후 배송비와 결제 금액을 확인할 수 있어요." : quoteError ? <>
                  <p>{quoteError}</p>
                  <button type="button" className="py-2 font-semibold text-brand-700" onClick={() => {
                    retry();
                    router.refresh();
                    if (appliedCouponCode && quoteError.includes("쿠폰")) handleRemoveCoupon();
                    window.dispatchEvent(new Event("klb:stock"));
                    fetch("/api/buyer/discount-info?discountOnly=1&sellerId=" + encodeURIComponent(item.sellerId), { cache: "no-store" })
                      .then(r => r.json()).then(data => setCartDiscount(data.cartDiscount ?? null)).catch(() => {});
                  }}>배송비 다시 조회</button>
                </> : "배송비 조회 중…"}
              </div>
            ) : <>
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">배송비</span>
              <span className="font-medium">
                {shippingFee === 0 ? <span className="text-brand-600">{shippingPlan.alreadyPaid > 0 && !shippingPlan.freeApplied ? "0원" : "무료"}</span> : formatPrice(shippingFee)}
              </span>
            </div>
            {shippingPlan.shippingAdjust > 0 && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-brand-600">앞서 낸 배송비 빼기</span>
                <span className="font-medium text-brand-600">-{formatPrice(shippingPlan.shippingAdjust)}</span>
              </div>
            )}
            {shippingPlan.remainForFree > 0 && (
              <p className="text-[10px] text-gray-400">{formatPrice(shippingPlan.remainForFree)} 더 구매하면 무료 배송</p>
            )}
            {shippingPlan.freeApplied && <p className="text-xs font-bold text-brand-700">무료배송 달성</p>}
            {shippingPlan.leftover > 0 && <p className="text-xs text-brand-700">다음 결제에서 차감할 배송비 {formatPrice(shippingPlan.leftover)}</p>}
            {shippingPlan.otherAddress && <p className="text-xs text-gray-600">이전 주문과 배송지가 달라 별도로 발송돼요.</p>}
            <ShippingNotice plan={shippingPlan} />
            {shippingPlan.freeApplied && shippingPlan.bundled && (
              <dl className="space-y-1 rounded-xl bg-brand-50 p-3 text-xs text-gray-700">
                {([["이전 구매액", shippingPlan.previousAmount], ["이번 구매액", totalPrice],
                  ["합계", shippingPlan.previousAmount + totalPrice], ["차감 배송비", shippingPlan.shippingAdjust],
                  ["최종 결제액", finalTotal]] as const).map(([label, value]) => (
                  <div key={label} className="flex justify-between"><dt>{label}</dt><dd>{formatPrice(value)}</dd></div>
                ))}
              </dl>
            )}
            <div className="border-t border-gray-100 pt-2 mt-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-gray-900">총 결제금액</span>
                <div className="text-right">
                  {(discountAmount > 0 || couponDiscountAmount > 0) && (
                    <p className="text-[10px] text-gray-400 line-through">{formatPrice(totalPrice + shippingFee)}</p>
                  )}
                  <span className="text-lg font-bold text-brand-600">{formatPrice(finalTotal)}</span>
                </div>
              </div>
            </div>
            </>}
          </div>
        </div>
      </div>

      <div className="px-4 mt-4 pb-4">
        <button data-strong
          onClick={handleOrder}
          disabled={ordering || !payMethod || shortage || !shippingPlan || couponLoading}
          className="btn-primary w-full py-4 text-base disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {ordering ? (
            <span className="flex items-center justify-center gap-2">
              <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              결제창 호출 중...
            </span>
          ) : !shippingPlan ? (
            pending ? "결제 상태 확인 필요" : "배송비 확인 후 결제 가능"
          ) : !payMethod ? (
            <>결제 수단을 선택해주세요</>
          ) : (
            <><Icon name="Cart" size={18} strokeWidth={1.5} className="mr-2" />{formatPrice(finalTotal)} 결제하기</>
          )}
        </button>
      </div>
    </>
  
  );
}
