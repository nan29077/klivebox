"use client";

import { roomFetch } from "@/lib/live/roomClient";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Button } from "@/components/ui/Button";
import { formatPrice, fmtDateTime } from "@/lib/format";
import PartialCancelSummary from "@/components/shared/PartialCancelSummary";
import { X, Loader2, Copy, Check, CreditCard, Landmark, ArrowUp, Hourglass, Truck, ExternalLink } from "lucide-react";
import { Icon } from "@/components/shared/Icon";
import {
  ORDER_TYPE,
  SHIPPING_STATUS_AWAITING,
  SHIPPING_STATUS_OPTIONS,
  SHIPPING_STATUS_PAID,
  canAutoMarkShippingPaid,
  isAutoOnlyShippingStatus,
  shippingStatusLabel,
} from "@/lib/shopOrderForm";
import { isWaitingOrder, orderStatusOf } from "@/lib/shopOrderFilter";
import {
  parseQuickProductItems,
  sumQuickProductItems,
  type QuickProductItem,
} from "@/lib/quickProduct";
import { planShipping } from "@/lib/quickProductShipping";
import { CANCEL_STATUS, cancelStatusLabel } from "@/lib/socialOrderCancel";
import { COURIERS, COURIER_OTHER, courierLabel, courierTrackUrl, findCourier, normalizeTracking } from "@/lib/courier";
import { useAppDialog } from "@/components/shared/AppDialog";
import { fetchCancelImpactMessage, withImpactNote } from "@/lib/cancelImpactClient";

export interface ManageOrder {
  id: string;
  title?: string | null;
  orderType?: string | null;
  name: string;
  phone: string;
  address: string;
  depositorName?: string | null;
  snsPlatform?: string | null;
  snsNickname?: string | null;
  /** QUICK 모드 — 구매자가 고른 간편 상품 (주문 시점 스냅샷) */
  quickProductItems?: QuickProductItem[] | string | null;
  /** TEXT 모드 — 구매자가 직접 적은 상품명 */
  productNameText?: string | null;
  amount?: number | null;
  /** 청구 총액 중 상품금액 — 옛 주문서는 없다 */
  productAmount?: number | null;
  /** 청구 총액 중 배송비 — 옛 주문서는 없다 */
  shippingFee?: number | null;
  /** 앞 주문서에서 받은 배송비를 이번에 빼 준 금액 */
  shippingAdjust?: number | null;
  /** 이미 승인된 부분취소 누적액 (카드결제 주문서) */
  partialCancelledAmount?: number | null;
  /** 승인을 기다리는 부분취소 요청 */
  pendingPartialCancel?: { amount: number; reason?: string | null } | null;
  /** 셀러 메모(주문 내역) — 카드는 구매자 결제창에, 계좌는 구매자 주문서(입금 안내)에 보인다 */
  sellerMemo?: string | null;
  paymentStatus?: string | null;
  shippingStatus?: string | null;
  /** 택배사 — 코드표(lib/courier) 코드 또는 '기타' 로 직접 적은 이름 */
  deliveryCourier?: string | null;
  /** 운송장 번호 (공백·하이픈 제거 저장) */
  deliveryTracking?: string | null;
  /** 송장을 처음 넣은 시각 = 발송일 */
  shippedAt?: string | null;
  payToken?: string | null;
  cancelStatus?: string | null;
  cancelReason?: string | null;
  cancelRejectReason?: string | null;
  /** 대기 주문서 — 재고 마감 상태로 접수만 된 건 (재고를 잡고 있지 않다) */
  isWaiting?: boolean | null;
  createdAt: string;
}

const won = (n: number) => formatPrice(Number(n) || 0);

/**
 * 셀러 주문관리 — 주문서 상세 + 처리.
 *  - 계좌 입금 주문서: 청구 금액·주문 내역(메모)을 저장하고 [입금요청 알림톡] 으로 계좌·금액을 안내
 *                      → 실제 입금을 확인한 뒤 [입금 확인] → '입금 완료'
 *  - 카드 결제 주문서: 금액을 입력해 결제창(링크) 생성 → 복사해서 구매자에게 직접 전달
 *  - 공통: 배송 정보 수정, 배송 상태 변경
 */
export default function ShopOrderManageModal({
  order,
  onClose,
  onUpdated,
  shippingAlimtalkEnabled,
  orderNo,
  onSendDepositRequest,
}: {
  order: ManageOrder;
  onClose: () => void;
  onUpdated: (patch: Partial<ManageOrder>) => void;
  /** 송장 입력 시 구매자 배송 시작 알림톡을 보내는지 (주문 관리 상단 스위치). 안 넘기면 안내를 띄우지 않는다. */
  shippingAlimtalkEnabled?: boolean;
  /** 목록의 #번호 — 넘기면 제목 앞에 "#N ·" 로 보여 준다(목록·인쇄와 같은 번호) */
  orderNo?: number;
  /**
   * 계좌 입금 주문서 — 금액·내역을 저장한 뒤 입금요청 알림톡을 보내는 함수.
   * 주문관리 목록의 개별·일괄 발송과 같은 함수를 넘긴다(준비 상태·비용 확인은 그쪽에서 한다).
   * 안 넘기면 [입금요청 알림톡] 버튼이 생기지 않는다.
   */
  onSendDepositRequest?: (order: ManageOrder) => Promise<void> | void;
}) {
  const isCard = String(order.orderType || "").toUpperCase() === ORDER_TYPE.CARD;
  // 결제 상태는 화면 안에서 바뀐다(입금 확인 / 취소). 로컬 상태로 들고 있어야
  // 배송 단계 잠금·표시가 즉시 따라온다.
  const [paymentStatus, setPaymentStatus] = useState(order.paymentStatus ?? "PENDING");
  const paid = paymentStatus === "PAID";

  const [amount, setAmount] = useState(order.amount != null ? String(order.amount) : "");
  // 표시용 금액 — 입력 상태(amount)는 숫자 문자열만 유지하고, 화면에는 천 단위 쉼표를 붙인다.
  // (저장 로직의 Math.round(Number(amount)) 는 그대로 동작한다)
  const amountDisplay = amount ? Number(amount).toLocaleString("ko-KR") : "";
  const handleAmountChange = (raw: string) => {
    // 쉼표·문자 제거 → 숫자만, 앞자리 0 정리, 최대 10자리
    const digits = raw.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "").slice(0, 10);
    setAmount(digits);
  };
  const [memo, setMemo] = useState(order.sellerMemo ?? "");
  const [memoSaved, setMemoSaved] = useState(false);
  const [name, setName] = useState(order.name || "");
  const [phone, setPhone] = useState(order.phone || "");
  const [address, setAddress] = useState(order.address || "");
  const [shippingStatus, setShippingStatus] = useState(order.shippingStatus || SHIPPING_STATUS_AWAITING);

  // ── 택배 송장 ─────────────────────────────────────────────
  // 저장된 택배사가 코드표에 있으면 그 코드, 없으면 '기타' + 직접 적은 이름으로 복원한다.
  const initialCourier = String(order.deliveryCourier ?? "").trim();
  const [courierCode, setCourierCode] = useState<string>(
    !initialCourier ? "" : findCourier(initialCourier) ? initialCourier : COURIER_OTHER,
  );
  const [courierOther, setCourierOther] = useState<string>(
    initialCourier && !findCourier(initialCourier) ? initialCourier : "",
  );
  const [tracking, setTracking] = useState(order.deliveryTracking ?? "");
  // 마지막으로 저장된 값 — 변경 여부 판단과 '배송조회' 링크에 쓴다
  const [savedCourier, setSavedCourier] = useState(initialCourier);
  const [savedTracking, setSavedTracking] = useState(order.deliveryTracking ?? "");

  const [payUrl, setPayUrl] = useState<string | null>(
    order.payToken ? `${origin()}/pay/form/${order.payToken}` : null,
  );
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<
    null | "confirm" | "link" | "save" | "status" | "cancel" | "memo" | "tracking" | "deposit" | "request"
  >(null);
  const [cancelStatus, setCancelStatus] = useState<string | null>(order.cancelStatus ?? null);
  const { appAlert, appConfirm, appPrompt } = useAppDialog();
  const [error, setError] = useState<string | null>(null);

  // ── 파생 상태 ─────────────────────────────────────────────
  // 목록·검색 필터와 똑같은 판정(orderStatusOf)을 써서 화면이 어긋나지 않게 한다.
  const cancelled = cancelStatus === CANCEL_STATUS.COMPLETED;
  /** 지금 이 주문서가 속한 단계 (결제 대기 / 결제 완료 / 배송 … / 취소됨) */
  const stage = orderStatusOf({
    id: order.id,
    shippingStatus,
    paymentStatus,
    cancelStatus,
    isWaiting: order.isWaiting ?? false,
  });
  /** 재고 마감으로 대기 접수만 된 건 (품절주문대기)
   *  진행 단계와는 별개다 — 품절주문대기이면서 '결제 대기' 일 수 있다.
   *  그래서 단계(stage)가 아니라 성질을 직접 본다. */
  const waiting = isWaitingOrder({
    id: order.id,
    paymentStatus,
    cancelStatus,
    isWaiting: order.isWaiting ?? false,
  });
  /** 배송 단계를 고를 수 있는가 — 입금·결제가 끝나야 한다 */
  const canDeliver = paid && !cancelled;

  // 구매자가 고른 간편 상품 — API 가 배열로 주지만, 문자열(JSON)로 들어와도 읽히게 한다.
  const quickItems = parseQuickProductItems(order.quickProductItems);
  // 상품금액과 배송비를 나눠 본다.
  // ★ 주문서에 저장된 배송비(order.shippingFee)가 있으면 그것이 실제 청구된 값이므로 우선한다.
  //   없으면(옛 주문서) 상품 스냅샷의 배송비로 다시 계산해 본다.
  const quickPlan = planShipping(quickItems, {});
  const savedFee = order.shippingFee != null ? Number(order.shippingFee) : null;
  const quickShipFee = savedFee != null ? savedFee : quickPlan.shippingFee;
  const quickProductAmount =
    order.productAmount != null ? Number(order.productAmount) : quickPlan.productAmount;
  // 같은 방송에서 앞 주문서의 배송비를 빼 준 금액(있으면)
  const quickAdjust = order.shippingAdjust != null ? Number(order.shippingAdjust) : 0;
  // '금액에 적용' 이 채워 넣을 값 — 배송비를 더하고 조정액을 뺀 청구 총액이다.
  const quickTotal = Math.max(0, quickProductAmount + quickShipFee - quickAdjust);
  // 금액을 바꿀 수 있는 상태인가 — 서버 PATCH 의 잠금 가드와 같은 판정.
  // (결제·입금이 끝났거나 취소된 주문서의 금액은 정산이 어긋나므로 바꿀 수 없다)
  const canEditAmount = !paid && !cancelled;
  // 택배사 입력값(코드 또는 '기타' 직접 입력) — 저장할 값
  const courierValue = courierCode === COURIER_OTHER ? courierOther.trim() : courierCode;
  // 송장 입력이 저장된 값과 달라졌는가 — 같으면 저장 버튼을 끈다
  const trackingChanged =
    courierValue !== savedCourier ||
    (normalizeTracking(tracking) ?? tracking.trim()) !== savedTracking;
  const trackUrl = courierTrackUrl(savedCourier, savedTracking);
  // 배송 정보가 처음 값과 달라졌는가 — 같으면 저장 버튼을 끈다
  const infoChanged =
    name.trim() !== (order.name || "").trim() ||
    phone.trim() !== (order.phone || "").trim() ||
    address.trim() !== (order.address || "").trim();

  // 처리 결과 알림 — 공용 토스트(상단 가운데). 오류는 아래처럼 모달 머리 아래에 고정해 보여 준다.
  const toast = useToast();
  const flash = (m: string) => toast.success(m);

  // ESC 로 닫기 — 공용 Modal 과 같은 규칙(한글 입력 조합 중·위에 확인창이 떠 있을 때는 무시)
  //  저장·처리 중(busy)에는 닫지 않는다 — 공용 Modal 의 closeOnEsc={!saving} 과 같은 규칙(결과·오류 안내를 놓치지 않게)
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
      if (busyRef.current !== null) return;
      onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // 계좌 입금 확인 — 실제 입금액을 입력하고 주문 확정
  const confirmDeposit = async () => {
    const n = Math.round(Number(amount));
    if (!Number.isFinite(n) || n <= 0) {
      setError("실제 입금된 금액을 입력해 주세요.");
      return;
    }
    setError(null);
    setBusy("confirm");
    try {
      const res = await roomFetch(`/api/social-orders/${encodeURIComponent(order.id)}/confirm-payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: n }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "입금 확인에 실패했습니다.");
      // 입금이 확인되면 배송 상태가 '결제 완료' 로 올라간다(서버에서 처리).
      const nextShipping =
        typeof data.shippingStatus === "string" && data.shippingStatus
          ? data.shippingStatus
          : canAutoMarkShippingPaid(shippingStatus)
            ? SHIPPING_STATUS_PAID
            : shippingStatus;
      setPaymentStatus("PAID");
      setShippingStatus(nextShipping);
      onUpdated({ paymentStatus: "PAID", amount: n, shippingStatus: nextShipping });
      flash("입금 확인이 완료되었습니다. 배송 상태가 '입금 완료' 로 바뀌었어요.");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  // ── 계좌 입금 주문서 — 청구 금액·주문 내역 저장 / 입금요청 알림톡 ──────
  // 카드 주문서의 '금액+메모 → 결제 링크' 와 같은 자리다. 계좌 주문서는 링크 대신
  // 입금요청 알림톡(계좌·금액)을 보내고, 구매자는 마이페이지 주문서에서 내역(메모)을 본다.
  // 입금 확인(주문 확정)은 하지 않는다 — 실제 입금을 보고 따로 [입금 확인] 을 눌러야 한다.
  const [savedDeposit, setSavedDeposit] = useState({
    amount: order.amount != null && order.amount > 0 ? String(order.amount) : "",
    memo: order.sellerMemo ?? "",
  });
  const depositDirty = amount !== savedDeposit.amount || memo !== savedDeposit.memo;

  /** 금액·내역을 저장한다. 성공하면 저장한 금액(원)을, 실패하면 null 을 돌려준다. */
  const saveDepositInfo = async (kind: "deposit" | "request"): Promise<number | null> => {
    const n = Math.round(Number(amount));
    if (!Number.isFinite(n) || n <= 0) {
      setError("청구할 금액을 입력해 주세요.");
      return null;
    }
    setError(null);
    setBusy(kind);
    try {
      const res = await roomFetch(`/api/social-orders/${encodeURIComponent(order.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: n, sellerMemo: memo }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "저장에 실패했습니다.");
      onUpdated({ amount: n, sellerMemo: memo.trim() || null });
      setSavedDeposit({ amount: String(n), memo });
      return n;
    } catch (e: any) {
      setError(e.message);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const saveDeposit = async () => {
    const n = await saveDepositInfo("deposit");
    if (n != null) flash("금액과 주문 내역이 저장되었습니다. 구매자 주문서에 바로 보입니다.");
  };

  /** 저장한 뒤(바뀐 게 있으면) 입금요청 알림톡 발송으로 넘긴다 — 발송 확인·비용 안내는 넘겨받은 함수가 한다 */
  const requestDeposit = async () => {
    if (!onSendDepositRequest) return;
    let n = Math.round(Number(savedDeposit.amount));
    if (depositDirty || !(n > 0)) {
      const saved = await saveDepositInfo("request");
      if (saved == null) return;
      n = saved;
    }
    await onSendDepositRequest({ ...order, amount: n, sellerMemo: memo.trim() || null });
  };

  // 카드 결제창(링크) 생성
  const createLink = async () => {
    const n = Math.round(Number(amount));
    if (!Number.isFinite(n) || n <= 0) {
      setError("결제 금액을 입력해 주세요.");
      return;
    }
    setError(null);
    setBusy("link");
    try {
      const res = await roomFetch(`/api/social-orders/${encodeURIComponent(order.id)}/payment-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: n, sellerMemo: memo }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "결제창 생성에 실패했습니다.");
      setPayUrl(data.payUrl);
      onUpdated({ amount: n, payToken: data.payToken, sellerMemo: memo });
      flash("결제창이 생성되었습니다. 링크를 복사해 구매자에게 보내주세요.");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  // 메모만 저장 — 결제 링크는 그대로 살아 있고 내용만 바뀐다.
  // (금액을 바꿀 때만 토큰이 새로 발급된다)
  const saveMemo = async () => {
    setError(null);
    setBusy("memo");
    try {
      const res = await roomFetch(`/api/social-orders/${encodeURIComponent(order.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sellerMemo: memo }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "메모 저장에 실패했습니다.");
      onUpdated({ sellerMemo: memo });
      setMemoSaved(true);
      setTimeout(() => setMemoSaved(false), 2000);
      flash(
        isCard
          ? "메모가 저장되었습니다. 이미 보낸 링크에도 바로 반영됩니다."
          : "주문 내역이 저장되었습니다. 구매자 주문서에 바로 반영됩니다.",
      );
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async () => {
    if (!payUrl) return;
    try {
      await navigator.clipboard.writeText(payUrl);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = payUrl;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {}
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // 배송 정보 수정
  const saveInfo = async () => {
    setError(null);
    setBusy("save");
    try {
      const res = await roomFetch(`/api/social-orders/${encodeURIComponent(order.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), phone: phone.trim(), address: address.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "수정에 실패했습니다.");
      const saved = {
        name: data.order?.name ?? name,
        phone: data.order?.phone ?? phone,
        address: data.order?.address ?? address,
      };
      // 서버는 빈 값을 무시하고 기존 값을 돌려준다 — 입력칸도 실제 저장된 값으로 맞춘다
      setName(saved.name);
      setPhone(saved.phone);
      setAddress(saved.address);
      onUpdated({ ...saved, title: data.order?.title });
      flash("배송 정보가 수정되었습니다.");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  // 취소 처리 — 계좌는 셀러가 직접, 카드는 요청 후 관리자 승인
  const runCancel = async (action: "cancel" | "request" | "withdraw") => {
    let reason = "";

    if (action === "cancel") {
      const ok = await appConfirm({
        title: "취소 처리하시겠습니까?",
        message:
          "구매자에게 환불(송금)을 이미 완료하셨는지 확인해 주세요.\n" +
          "취소로 기록하면 되돌릴 수 없습니다.",
        type: "confirm",
        confirmText: "환불 완료 · 취소 처리",
        cancelText: "닫기",
      });
      if (!ok) return;
      const input = await appPrompt({
        title: "취소 사유 (선택)",
        message: "기록용입니다. 비워두셔도 됩니다.",
        placeholder: "예: 구매자 요청으로 환불",
        maxLength: 500,
        confirmText: "취소 처리",
      });
      if (input === null) return;
      reason = input.trim();
    }

    if (action === "request") {
      // 이 취소로 출금 가능 금액이 모자라지면(이미 출금 신청한 경우 등) 안내만 덧붙인다 — 취소는 막지 않는다.
      const impactNote = await fetchCancelImpactMessage("SOCIAL", order.id);
      const input = await appPrompt({
        title: "취소 요청 사유",
        message: withImpactNote("관리자가 확인 후 승인하면 카드 결제가 취소됩니다.", impactNote),
        placeholder: "예: 구매자 변심으로 취소 요청",
        required: true,
        maxLength: 500,
        confirmText: "취소 요청",
      });
      if (!input || !input.trim()) return;
      reason = input.trim();
    }

    if (action === "withdraw") {
      const ok = await appConfirm({
        title: "취소 요청을 철회하시겠습니까?",
        message: "관리자에게 접수된 취소 요청이 사라집니다.",
        type: "confirm",
        confirmText: "철회",
        cancelText: "닫기",
      });
      if (!ok) return;
    }

    setError(null);
    setBusy("cancel");
    try {
      const res = await roomFetch(`/api/social-orders/${encodeURIComponent(order.id)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "처리에 실패했습니다.");

      const next = data.cancelStatus ?? null;
      setCancelStatus(next);
      if (typeof data.paymentStatus === "string") setPaymentStatus(data.paymentStatus);
      onUpdated({
        cancelStatus: next,
        ...(data.paymentStatus ? { paymentStatus: data.paymentStatus } : {}),
      });
      flash(
        action === "cancel"
          ? "취소 처리되었습니다."
          : action === "request"
            ? "취소 요청이 접수되었습니다. 관리자 승인을 기다려 주세요."
            : "취소 요청을 철회했습니다.",
      );
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  // 배송 상태 변경
  const changeShipping = async (value: string) => {
    // '결제 대기'·'결제 완료' 는 결과로만 정해진다 — 화면에서도 호출하지 않는다.
    // (서버도 같은 규칙으로 거부하므로 우회할 수 없다)
    if (isAutoOnlyShippingStatus(value)) return;

    // ★ 결제(입금) 전에는 배송 단계로 넘어갈 수 없다.
    if (!canDeliver) {
      await appAlert({
        type: cancelled ? "warning" : "highlight",
        title: cancelled
          ? "취소된 주문서입니다"
          : isCard
            ? "아직 결제 전입니다"
            : "아직 입금 전입니다",
        message: cancelled
          ? "취소된 주문서는 배송 상태를 바꿀 수 없습니다."
          : isCard
            ? "구매자가 카드 결제를 마치면 배송 단계로 넘어갈 수 있어요.\n결제 금액을 입력하고 결제창을 만들어 보내주세요."
            : "실제 입금된 금액을 입력하고 [입금 확인] 을 누르면\n배송 단계로 넘어갈 수 있어요.",
        confirmText: "알겠습니다",
      });
      return;
    }

    const prevShipping = shippingStatus;
    setShippingStatus(value);
    setBusy("status");
    try {
      const res = await roomFetch(`/api/social-orders/${encodeURIComponent(order.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shippingStatus: value }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "배송 상태 변경에 실패했습니다.");
      }
      onUpdated({ shippingStatus: value });
    } catch (e: any) {
      // 저장에 실패했으면 화면도 원래 단계로 되돌린다
      setShippingStatus(prevShipping);
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  // 택배사·송장 저장 — 송장을 처음 넣으면 서버가 발송일을 찍고 '배송중' 으로 올린다(배송 전 단계일 때).
  // 송장을 비워서 저장하면 지워진다.
  const saveTracking = async () => {
    if (!canDeliver || busy !== null) return;
    const raw = tracking.trim();
    if (raw && !normalizeTracking(raw)) {
      setError("운송장 번호 형식을 확인해 주세요. 숫자·영문 6~30자리만 입력할 수 있어요.");
      return;
    }
    if (raw && !courierValue) {
      setError(courierCode === COURIER_OTHER ? "택배사 이름을 적어 주세요." : "택배사를 선택해 주세요.");
      return;
    }
    setError(null);
    setBusy("tracking");
    try {
      const res = await roomFetch(`/api/social-orders/${encodeURIComponent(order.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryCourier: courierValue, deliveryTracking: raw }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "송장 저장에 실패했습니다.");
      const o = data.order ?? {};
      const nextCourier = String(o.deliveryCourier ?? courierValue ?? "");
      const nextTracking = String(o.deliveryTracking ?? "");
      const nextShipping =
        typeof o.shippingStatus === "string" && o.shippingStatus ? o.shippingStatus : shippingStatus;
      const nextShippedAt = (o.shippedAt ?? order.shippedAt ?? null) as string | null;
      setSavedCourier(nextCourier);
      setSavedTracking(nextTracking);
      setTracking(nextTracking);
      setShippingStatus(nextShipping);
      onUpdated({
        deliveryCourier: nextCourier || null,
        deliveryTracking: nextTracking || null,
        shippedAt: nextShippedAt,
        shippingStatus: nextShipping,
      });
      flash(
        !nextTracking
          ? "송장이 지워졌습니다."
          : nextShipping !== shippingStatus && nextShipping === "SHIPPING"
            ? "송장이 저장되었습니다. 배송 상태가 '배송중' 으로 바뀌었어요."
            : "송장이 저장되었습니다.",
      );
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    // 바깥 클릭으로는 닫지 않는다 — 금액·송장·배송지 입력 중 실수로 닫히지 않게 (공용 Modal 규칙)
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={order.title || "주문서 상세"}>
      <div className="absolute inset-0 bg-black/50" />
      <div className="relative w-full max-w-[460px] bg-white rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[90dvh] overflow-y-auto">
        {/* 헤더 (+ 처리 결과 안내) — 함께 위에 고정 */}
        <div className="sticky top-0 z-10 bg-white">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {isCard ? (
                <CreditCard size={15} className="text-brand-500 shrink-0" />
              ) : (
                <Landmark size={15} className="text-brand-500 shrink-0" />
              )}
              <span className="text-[11.5px] font-bold text-brand-600">
                {isCard ? "카드 결제 주문서" : "계좌 입금 주문서"}
              </span>
            </div>
            <h2 className="text-[15px] font-bold text-gray-900 mt-0.5 break-words">
              {orderNo ? `#${orderNo} · ` : ""}{order.title || order.name || "주문서"}
            </h2>
          </div>
          <button onClick={onClose} aria-label="닫기" className="p-1 text-gray-400 hover:text-gray-700 shrink-0">
            <X size={20} />
          </button>
        </div>

        {/* 처리 결과 안내 — 긴 모달 맨 아래에 두면 눌러도 반응이 없는 것처럼 보여
            스크롤 위치와 상관없이 보이도록 헤더 바로 아래(고정)에 띄운다 */}
        {error && (
          <div className="px-5 py-2 border-b border-gray-100" role="alert">
            {error ? (
              <p className="flex items-start gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-600 shadow-sm">
                <span className="min-w-0 flex-1 break-words">{error}</span>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  aria-label="안내 닫기"
                  className="shrink-0 text-red-400 hover:text-red-600"
                >
                  <X size={14} />
                </button>
              </p>
            ) : (
              null
            )}
          </div>
        )}
        </div>

        <div className="px-5 py-4 space-y-5">
          {/* 상태 */}
          <div className="flex items-center gap-2">
            <StatusBadge tone={paid ? "success" : "pending"} icon={paid ? <Check size={12} /> : undefined}>
              {paid ? (isCard ? "결제 완료" : "입금 완료") : isCard ? "결제 대기" : "입금 대기"}
            </StatusBadge>
            {order.amount != null && order.amount > 0 && (
              <span className="text-[13px] font-bold text-brand-700">{won(order.amount)}</span>
            )}
          </div>

          {/* 결제 처리 — 취소된 주문서는 더 이상 조작하지 않는다 */}
          <section
            className={`rounded-xl border border-brand-200 bg-brand-50/60 p-4 ${
              cancelStatus === CANCEL_STATUS.COMPLETED ? "opacity-50 pointer-events-none" : ""
            }`}
          >
            <p className="text-[12px] font-bold text-brand-800 mb-2.5">
              {isCard ? "카드 결제창 생성" : "입금 확인"}
            </p>

            {paid ? (
              <>
                <p className="text-[13px] text-emerald-700 font-semibold">
                  {isCard
                    ? "구매자 결제가 완료되었습니다."
                    : `입금 완료 · ${order.amount != null ? won(order.amount) : "-"}`}
                </p>
                {/* 부분취소가 있으면 '결제 얼마 중 얼마 취소 · 실결제 얼마' 를 함께 보여 준다 */}
                {isCard && (
                  <PartialCancelSummary
                    tone="seller"
                    className="mt-2"
                    source={{
                      amount: order.amount,
                      partialCancelledAmount: order.partialCancelledAmount,
                      pendingAmount: order.pendingPartialCancel?.amount ?? null,
                    }}
                    reason={order.pendingPartialCancel?.reason ?? null}
                  />
                )}
              </>
            ) : (
              <>
                <label className="block text-[12px] font-semibold text-gray-600 mb-1.5">
                  {isCard ? "결제 금액" : "청구 금액 (입금 요청 금액)"}
                </label>
                <div className="flex gap-2">
                  <input
                    value={amountDisplay}
                    onChange={(e) => handleAmountChange(e.target.value)}
                    placeholder="0"
                    inputMode="numeric"
                    autoComplete="off"
                    className="flex-1 h-11 px-3 rounded-xl border border-gray-200 text-sm text-right font-bold focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
                  />
                  <span className="self-center text-[13px] text-gray-500">원</span>
                </div>

                {/* 주문 내역(메모) — 카드는 구매자 결제창에, 계좌는 구매자 주문서(입금 안내)에 그대로 보인다 */}
                <div className="mt-3">
                  <label className="block text-[12px] font-semibold text-gray-600 mb-1.5">
                    {isCard ? "메모" : "주문 내역 (메모)"}{" "}
                    <span className="font-normal text-gray-400">
                      {isCard ? "· 구매자 결제창에 보입니다" : "· 구매자 주문서에 보입니다"}
                    </span>
                  </label>
                  <textarea
                    value={memo}
                    onChange={(e) => setMemo(e.target.value.slice(0, 300))}
                    rows={3}
                    placeholder="예) 블라우스 2장 + 니트 1장, 사은품 스카프 포함했어요"
                    className="w-full rounded-xl border border-gray-200 p-3 text-[13px] leading-relaxed focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
                  />
                  <p className="text-[11px] text-gray-400 mt-1 text-right tabular-nums">
                    {memo.length} / 300
                  </p>
                </div>

                {isCard ? (
                  <>
                    <button
                      onClick={createLink}
                      disabled={busy !== null}
                      className="mt-3 w-full h-11 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-[14px] font-bold transition-colors flex items-center justify-center gap-2"
                    >
                      {busy === "link" ? <Loader2 size={16} className="animate-spin" /> : null}
                      카드 결제창 생성
                    </button>
                    {/* 해외 구매자 등은 카드결제가 안 돼 계좌로 입금한다 — 입금을 확인했으면 여기서 결제 완료 처리 */}
                    <button
                      onClick={async () => {
                        const n = Math.round(Number(amount));
                        if (!Number.isFinite(n) || n <= 0) {
                          setError("입금받은 금액을 위에 입력해 주세요.");
                          return;
                        }
                        const ok = await appConfirm({
                          type: "confirm",
                          title: "계좌로 입금받은 주문서로 처리할까요?",
                          message:
                            `${won(n)} 입금을 확인하셨나요?\n` +
                            "확인하면 이 카드 결제 주문서가 '결제 완료' 로 바뀌고 배송 단계로 넘어갑니다.\n" +
                            "(해외 구매자처럼 카드결제가 안 되는 경우에만 사용해 주세요)",
                          confirmText: "입금 확인",
                          cancelText: "취소",
                        });
                        if (ok) await confirmDeposit();
                      }}
                      disabled={busy !== null}
                      className="mt-2 w-full h-10 rounded-xl bg-white border border-gray-200 hover:bg-gray-50 disabled:opacity-50 text-gray-600 text-[12.5px] font-semibold transition-colors flex items-center justify-center gap-1.5"
                    >
                      {busy === "confirm" ? <Loader2 size={14} className="animate-spin" /> : <Landmark size={14} />}
                      계좌로 입금받았어요 · 입금 확인
                    </button>
                    <p className="text-[11px] text-gray-400 mt-1.5 text-center leading-relaxed">
                      해외 접속 구매자에게는 결제 페이지에서 카드 대신 계좌이체가 안내됩니다
                    </p>
                  </>
                ) : (
                  <>
                    {/* 1단계 — 금액·내역 저장 / 입금요청 알림톡 (계좌·금액이 구매자에게 간다) */}
                    <div className={`mt-3 grid gap-2 ${onSendDepositRequest ? "grid-cols-2" : "grid-cols-1"}`}>
                      <button
                        onClick={saveDeposit}
                        disabled={busy !== null || !depositDirty}
                        className="h-11 rounded-xl bg-white border border-brand-300 hover:bg-brand-50 disabled:opacity-50 text-brand-800 text-[13px] font-bold transition-colors flex items-center justify-center gap-1.5"
                      >
                        {busy === "deposit" ? <Loader2 size={15} className="animate-spin" /> : null}
                        {depositDirty ? "금액·내역 저장" : "저장됨"}
                      </button>
                      {onSendDepositRequest && (
                        <button
                          onClick={requestDeposit}
                          disabled={busy !== null}
                          title="저장한 금액과 등록된 입금 계좌를 구매자에게 알림톡으로 보냅니다"
                          className="h-11 rounded-xl bg-[#FEE500] hover:brightness-95 border border-brand-300 disabled:opacity-50 text-[#3C1E1E] text-[13px] font-bold transition-colors flex items-center justify-center gap-1.5"
                        >
                          {busy === "request" ? <Loader2 size={15} className="animate-spin" /> : null}
                          입금요청 알림톡
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-400 mt-1.5 leading-relaxed">
                      {onSendDepositRequest
                        ? "입금요청 알림톡에는 등록하신 입금 계좌와 위 금액이 나가고, 주문 내역은 구매자 주문서에서 볼 수 있습니다."
                        : "저장한 금액과 주문 내역은 구매자 주문서에 바로 보입니다."}
                    </p>

                    {/* 2단계 — 실제 입금을 확인한 뒤 주문 확정 */}
                    <button
                      onClick={confirmDeposit}
                      disabled={busy !== null}
                      className="mt-3 w-full h-11 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-[14px] font-bold transition-colors flex items-center justify-center gap-2"
                    >
                      {busy === "confirm" ? <Loader2 size={16} className="animate-spin" /> : null}
                      입금 확인
                    </button>
                    <p className="text-[11px] text-gray-400 mt-1.5 text-center leading-relaxed">
                      실제 입금을 확인한 뒤 눌러주세요. 위 금액이 입금액으로 기록되고 &lsquo;입금 완료&rsquo; 가 됩니다.
                    </p>
                  </>
                )}
              </>
            )}

            {/* 계좌 입금 완료 뒤에도 주문 내역(메모)은 고칠 수 있다 — 구매자 주문서에 그대로 보인다 */}
            {!isCard && paid && (
              <div className="mt-3 rounded-xl bg-white border border-brand-200 p-3">
                <label className="block text-[11.5px] font-bold text-brand-700 mb-1.5">
                  주문 내역 (메모) <span className="font-normal text-gray-400">· 구매자 주문서에 보입니다</span>
                </label>
                <textarea
                  value={memo}
                  onChange={(e) => setMemo(e.target.value.slice(0, 300))}
                  rows={3}
                  placeholder="예) 블라우스 2장 + 니트 1장, 사은품 스카프 포함했어요"
                  className="w-full rounded-lg border border-gray-200 p-2.5 text-[12.5px] leading-relaxed focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
                />
                <button
                  onClick={saveMemo}
                  disabled={busy !== null}
                  className="mt-2 w-full h-10 rounded-lg bg-brand-100 hover:bg-brand-200 disabled:opacity-60 text-brand-800 text-[12.5px] font-bold transition-colors flex items-center justify-center gap-1.5"
                >
                  {busy === "memo" ? <Loader2 size={13} className="animate-spin" /> : null}
                  {memoSaved ? <Check size={13} /> : null}
                  {memoSaved ? "저장되었습니다" : "메모 저장"}
                </button>
              </div>
            )}

            {/* 생성된 결제 링크 */}
            {isCard && payUrl && (
              <div className="mt-3 rounded-xl bg-white border border-brand-200 p-3">
                <p className="text-[11.5px] font-bold text-brand-700 mb-1.5">결제 링크</p>
                <p className="text-[12px] text-gray-600 break-all leading-relaxed">{payUrl}</p>
                <button
                  onClick={copyLink}
                  className="mt-2.5 w-full h-10 rounded-lg bg-brand-100 hover:bg-brand-200 text-brand-800 text-[12.5px] font-bold transition-colors flex items-center justify-center gap-1.5"
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                  {copied ? "복사되었습니다" : "링크 복사하기"}
                </button>
                <p className="text-[11px] text-gray-400 mt-2 text-center">
                  {order.phone} 로 문자 등으로 보내주세요
                </p>
              </div>
            )}

            {/* 링크를 이미 만든 뒤에도 메모는 고칠 수 있다 — 링크는 그대로 쓰면 된다 */}
            {isCard && payUrl && (
              <div className="mt-3 rounded-xl bg-white border border-brand-200 p-3">
                <label className="block text-[11.5px] font-bold text-brand-700 mb-1.5">
                  메모 <span className="font-normal text-gray-400">· 구매자 결제창에 보입니다</span>
                </label>
                <textarea
                  value={memo}
                  onChange={(e) => setMemo(e.target.value.slice(0, 300))}
                  rows={3}
                  placeholder="예) 블라우스 2장 + 니트 1장, 사은품 스카프 포함했어요"
                  className="w-full rounded-lg border border-gray-200 p-2.5 text-[12.5px] leading-relaxed focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
                />
                <button
                  onClick={saveMemo}
                  disabled={busy !== null}
                  className="mt-2 w-full h-10 rounded-lg bg-brand-100 hover:bg-brand-200 disabled:opacity-60 text-brand-800 text-[12.5px] font-bold transition-colors flex items-center justify-center gap-1.5"
                >
                  {busy === "memo" ? <Loader2 size={13} className="animate-spin" /> : null}
                  {memoSaved ? <Check size={13} /> : null}
                  {memoSaved ? "저장되었습니다" : "메모 저장"}
                </button>
                <p className="text-[11px] text-gray-400 mt-1.5 text-center leading-relaxed">
                  메모만 고칠 때는 링크를 다시 보내지 않아도 됩니다
                </p>
              </div>
            )}
          </section>

          {/* 진행 상태 — 앞의 두 단계는 결과로 정해지고, 배송 단계부터 셀러가 고른다 */}
          <section>
            <p className="text-[12px] font-bold text-gray-500 mb-2">진행 상태</p>

            {/* 결제 대기 / 결제 완료 — 표시 전용 (누를 수 없다) */}
            <div className="grid grid-cols-2 gap-2">
              {SHIPPING_STATUS_OPTIONS.filter((s) => isAutoOnlyShippingStatus(s.value)).map((s) => {
                const active = !cancelled && stage === s.value;
                const done = s.value === SHIPPING_STATUS_PAID;
                return (
                  <div
                    key={s.value}
                    aria-current={active ? "step" : undefined}
                    className={`h-10 rounded-xl text-[12.5px] font-bold border flex items-center justify-center gap-1.5 select-none ${
                      active
                        ? done
                          ? "bg-emerald-500 border-emerald-500 text-white"
                          : "bg-gray-700 border-gray-700 text-white"
                        : "bg-gray-50 border-gray-100 text-gray-300"
                    }`}
                  >
                    {active && done ? <Check size={13} /> : null}
                    {shippingStatusLabel(s.value, isCard)}
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-gray-400 mt-1.5 leading-relaxed">
              {isCard
                ? "구매자가 카드 결제를 마치면 자동으로 '결제 완료' 가 됩니다."
                : "위 금액을 입력하고 [입금 확인] 을 누르면 '입금 완료' 가 됩니다."}{" "}
              직접 누를 수는 없습니다.
            </p>

            {/* 배송 단계 — 결제(입금)가 끝나야 고를 수 있다 */}
            <div className={`grid grid-cols-2 gap-2 mt-3 ${canDeliver ? "" : "opacity-50"}`}>
              {SHIPPING_STATUS_OPTIONS.filter((s) => !isAutoOnlyShippingStatus(s.value)).map((s) => {
                const active = canDeliver && stage === s.value;
                return (
                  <button
                    key={s.value}
                    onClick={() => changeShipping(s.value)}
                    disabled={busy === "status"}
                    aria-disabled={!canDeliver}
                    title={canDeliver ? undefined : isCard ? "카드 결제 후 선택할 수 있습니다" : "입금 확인 후 선택할 수 있습니다"}
                    className={`h-10 rounded-xl text-[12.5px] font-bold border transition-colors ${
                      active
                        ? "bg-brand-600 border-brand-500 text-white tone-on"
                        : canDeliver
                          ? "bg-white border-gray-200 text-gray-500 hover:bg-brand-50"
                          : "bg-gray-50 border-gray-100 text-gray-400 cursor-not-allowed"
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] mt-1.5 leading-relaxed text-gray-400">
              {cancelled
                ? "취소된 주문서는 배송 상태를 바꿀 수 없습니다."
                : canDeliver
                  ? "배송 진행에 맞춰 직접 바꿔 주세요."
                  : isCard
                    ? "카드 결제가 완료되면 선택할 수 있습니다."
                    : "입금 확인을 마치면 선택할 수 있습니다."}
            </p>

            {/* 택배 송장 — 결제(입금)가 끝난 주문서에만 보여 준다(미결제 건은 송장이 있을 수 없다).
                송장을 처음 저장하면 서버가 '배송중' 으로 올린다. */}
            {canDeliver && (
              <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50/60 p-3">
                <p className="flex items-center gap-1.5 text-[12px] font-bold text-gray-600 mb-2">
                  <Truck size={13} className="text-brand-500" /> 택배 송장
                </p>
                <div className="flex gap-2">
                  <select
                    value={courierCode}
                    onChange={(e) => setCourierCode(e.target.value)}
                    aria-label="택배사"
                    className="h-10 w-[128px] shrink-0 rounded-xl border border-gray-200 bg-white px-2 text-[12.5px] font-semibold text-gray-700 focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
                  >
                    <option value="">택배사 선택</option>
                    {COURIERS.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <input
                    value={tracking}
                    onChange={(e) => setTracking(e.target.value)}
                    placeholder="운송장 번호"
                    autoComplete="off"
                    aria-label="운송장 번호"
                    className="min-w-0 flex-1 h-10 px-3 rounded-xl border border-gray-200 bg-white text-[13px] font-semibold tabular-nums focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
                  />
                </div>
                {courierCode === COURIER_OTHER && (
                  <input
                    value={courierOther}
                    onChange={(e) => setCourierOther(e.target.value.slice(0, 50))}
                    placeholder="택배사 이름을 적어 주세요"
                    autoComplete="off"
                    aria-label="택배사 이름"
                    className="mt-2 w-full h-10 px-3 rounded-xl border border-gray-200 bg-white text-[13px] focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
                  />
                )}
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={saveTracking}
                    disabled={busy !== null || !trackingChanged}
                    className="h-10 flex-1 rounded-xl bg-gray-900 hover:bg-gray-800 disabled:opacity-60 text-white text-[13px] font-bold transition-colors flex items-center justify-center gap-1.5"
                  >
                    {busy === "tracking" ? <Loader2 size={14} className="animate-spin" /> : null}
                    {trackingChanged ? "송장 저장" : savedTracking ? "저장됨" : "송장 저장"}
                  </button>
                  {savedTracking && trackUrl && (
                    <a
                      href={trackUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-10 items-center gap-1 rounded-xl border border-brand-200 bg-white px-3 text-[12.5px] font-bold text-brand-700 hover:bg-brand-50 transition-colors whitespace-nowrap"
                    >
                      <ExternalLink size={12} /> 배송조회
                    </a>
                  )}
                </div>
                {savedTracking && (
                  <p className="mt-1.5 text-[11px] text-gray-500">
                    저장된 송장: {courierLabel(savedCourier) || "택배사 미지정"} · <span className="select-all tabular-nums">{savedTracking}</span>
                  </p>
                )}
                <p className="mt-1.5 text-[11px] text-gray-400 leading-relaxed">
                  {order.shippedAt
                    ? "이 주문서는 이미 발송 처리되어, 송장을 고쳐도 알림톡을 다시 보내지 않습니다."
                    : shippingAlimtalkEnabled === false
                    ? "배송 알림톡은 주문 관리 상단 스위치에서 켤 수 있어요."
                    : shippingAlimtalkEnabled === true
                      ? "송장을 처음 저장하면 구매자에게 배송 시작 알림톡이 한 번 나갑니다."
                      : "송장을 처음 저장하면 아직 배송 전 단계인 주문서는 '배송중' 으로 바뀝니다."}
                </p>
              </div>
            )}
          </section>

          {/* 배송 정보 수정 */}
          <section>
            <p className="text-[12px] font-bold text-gray-500 mb-2">배송 정보</p>
            <div className="space-y-2">
              <LabeledInput label="이름" value={name} onChange={setName} />
              <LabeledInput label="연락처" value={phone} onChange={setPhone} />
              <LabeledInput label="배송지" value={address} onChange={setAddress} />
            </div>
            <button
              onClick={saveInfo}
              disabled={busy !== null || !infoChanged}
              className="mt-2.5 w-full h-10 rounded-xl bg-gray-900 hover:bg-gray-800 disabled:opacity-60 text-white text-[13px] font-bold transition-colors flex items-center justify-center gap-2"
            >
              {busy === "save" ? <Loader2 size={14} className="animate-spin" /> : null}
              {infoChanged ? "배송 정보 수정" : "변경된 내용이 없습니다"}
            </button>
          </section>

          {/* 취소 처리 */}
          <section className="rounded-xl border border-gray-200 p-4">
            <p className="text-[12px] font-bold text-gray-500 mb-2">취소</p>

            {cancelStatus === CANCEL_STATUS.COMPLETED ? (
              <p className="text-[13px] font-semibold text-gray-600">
                {cancelStatusLabel(cancelStatus)}
                {order.cancelReason ? ` · ${order.cancelReason}` : ""}
              </p>
            ) : cancelStatus === CANCEL_STATUS.REQUESTED ? (
              <div className="space-y-2.5">
                <p className="text-[13px] font-semibold text-red-600">
                  취소 요청중 — 관리자 승인을 기다리고 있습니다
                </p>
                <button
                  onClick={() => runCancel("withdraw")}
                  disabled={busy !== null}
                  className="w-full h-10 rounded-xl bg-white border border-gray-300 hover:bg-gray-50 disabled:opacity-60 text-gray-600 text-[13px] font-bold transition-colors"
                >
                  요청 철회
                </button>
              </div>
            ) : isCard ? (
              <div className="space-y-2">
                {cancelStatus === CANCEL_STATUS.REJECTED && (
                  <p className="text-[12.5px] text-red-600">
                    취소 반려{order.cancelRejectReason ? ` · ${order.cancelRejectReason}` : ""}
                  </p>
                )}
                <p className="text-[12px] text-gray-500 leading-relaxed">
                  카드 결제는 <b>관리자 승인 후</b> 실제 결제가 취소됩니다.
                </p>
                <button
                  onClick={() => runCancel("request")}
                  disabled={busy !== null || !paid}
                  className="w-full h-11 rounded-xl bg-white border border-red-300 hover:bg-red-50 disabled:opacity-40 text-red-600 text-[13px] font-bold transition-colors inline-flex items-center justify-center gap-2"
                >
                  {busy === "cancel" ? <Loader2 size={14} className="animate-spin" /> : null}
                  결제 취소 요청
                </button>
                {!paid && (
                  <p className="text-[11.5px] text-gray-400">결제가 완료된 주문서만 요청할 수 있습니다.</p>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-[12px] text-gray-500 leading-relaxed">
                  계좌 입금은 결제 연동이 없어 <b>셀러가 직접 환불</b>한 뒤 취소로 기록합니다.
                </p>
                <button
                  onClick={() => runCancel("cancel")}
                  disabled={busy !== null}
                  className="w-full h-11 rounded-xl bg-white border border-red-300 hover:bg-red-50 disabled:opacity-60 text-red-600 text-[13px] font-bold transition-colors inline-flex items-center justify-center gap-2"
                >
                  {busy === "cancel" ? <Loader2 size={14} className="animate-spin" /> : null}
                  환불 완료 · 취소 처리
                </button>
              </div>
            )}
          </section>

          {/* 대기 주문서 안내 — 재고를 잡고 있지 않다는 점을 셀러가 알아야 한다 */}
          {waiting && (
            <section className="rounded-xl border border-brand-300 bg-brand-50 px-3.5 py-3">
              <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-brand-800">
                <Hourglass size={14} strokeWidth={2} /> 품절주문대기
              </p>
              <p className="text-[11.5px] text-brand-700/90 mt-1 leading-relaxed">
                재고가 마감된 상태에서 접수된 건입니다. <b>재고를 잡고 있지 않으며</b>,
                다른 주문서가 취소되어 재고가 생기면 구매자에게 알림이 가고 구매자가
                직접 주문을 진행합니다.
              </p>
            </section>
          )}

          {/* 구매자가 고른 상품 / 직접 적은 상품명 (셀러 설정에 따라 둘 중 하나) */}
          {(quickItems.length > 0 || order.productNameText) && (
            <section className="rounded-xl border border-brand-200 bg-brand-50/60 overflow-hidden">
              <div className="px-3.5 py-2 border-b border-brand-200 bg-brand-100/70">
                <p className="text-[12px] font-bold text-brand-800">구매자가 선택한 상품</p>
              </div>

              {quickItems.length > 0 ? (
                <>
                  <ul className="px-3.5 py-2.5 space-y-1.5">
                    {quickItems.map((it, i) => (
                      <li key={`${it.id}-${i}`} className="flex items-start justify-between gap-2">
                        <span className="text-[12.5px] text-gray-800 break-words min-w-0">
                          {it.name}
                          {it.quantity > 1 && (
                            <span className="text-gray-400 font-semibold"> x{it.quantity}</span>
                          )}
                          {((it.selectedOptions && it.selectedOptions.length > 0 ? it.selectedOptions : (it as any).selectedOption ? [(it as any).selectedOption] : []) as { name: string; label: string; addPrice: number }[]).map((opt, oi) => (
                            <span key={oi} className="block text-[11px] text-violet-600 font-semibold mt-0.5">
                              {opt.name}: {opt.label}
                              {opt.addPrice > 0 ? ` (+${won(opt.addPrice)})` : ""}
                            </span>
                          ))}
                        </span>
                        <span className="text-[12.5px] font-semibold text-gray-600 tabular-nums shrink-0">
                          {won(it.price * it.quantity)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {(quickShipFee > 0 || quickAdjust > 0) && (
                    <div className="flex items-center justify-between gap-2 px-3.5 py-1.5 border-t border-brand-200 bg-white/40">
                      <span className="text-[11.5px] text-gray-500">
                        상품금액
                      </span>
                      <span className="text-[12px] font-semibold text-gray-600 tabular-nums">
                        {won(quickProductAmount)}
                      </span>
                    </div>
                  )}
                  {quickShipFee > 0 && (
                    <div className="flex items-center justify-between gap-2 px-3.5 py-1.5 bg-white/40">
                      <span className="text-[11.5px] text-gray-500">배송비</span>
                      <span className="text-[12px] font-semibold text-gray-600 tabular-nums">
                        {won(quickShipFee)}
                      </span>
                    </div>
                  )}
                  {quickAdjust > 0 && (
                    <div className="flex items-center justify-between gap-2 px-3.5 py-1.5 bg-white/40">
                      <span className="text-[11.5px] text-gray-500">
                        이전 주문 배송비 조정
                      </span>
                      <span className="text-[12px] font-semibold text-emerald-600 tabular-nums">
                        -{won(quickAdjust)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-t border-brand-200 bg-white/60">
                    <span className="text-[11.5px] font-bold text-gray-500">
                      {quickShipFee > 0 || quickAdjust > 0 ? "청구 합계" : "선택 합계"}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-extrabold text-brand-700 tabular-nums">
                        {won(quickTotal)}
                      </span>
                      {canEditAmount && quickTotal > 0 && (
                        <button
                          type="button"
                          onClick={() => setAmount(String(quickTotal))}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-bold transition-colors"
                        >
                          <ArrowUp size={11} strokeWidth={2.4} /> 금액에 적용
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="px-3.5 pb-2.5 pt-1.5 text-[11px] text-brand-700/80 leading-relaxed">
                    {canEditAmount
                      ? "참고용 합계입니다. [금액에 적용] 을 누르면 위 입력칸에 채워지고, 그대로 수정할 수 있습니다."
                      : "참고용 합계입니다. 이미 처리된 주문서라 금액은 바꿀 수 없습니다."}
                  </p>
                </>
              ) : (
                <p className="px-3.5 py-2.5 text-[12.5px] text-gray-800 break-words">
                  {order.productNameText}
                </p>
              )}
            </section>
          )}

          {/* 주문서 기본 정보 */}
          <section className="rounded-xl bg-gray-50 border border-gray-100 p-3.5 space-y-1.5">
            <Row label="닉네임" value={order.snsNickname || "-"} />
            <Row label="채널" value={order.snsPlatform || "-"} />
            {!isCard && <Row label="입금자명" value={order.depositorName || order.name} />}
            <Row
              label="작성일"
              value={fmtDateTime(order.createdAt)}
            />
          </section>

        </div>

        <div className="px-5 pb-5">
          <Button variant="secondary" size="lg" fullWidth onClick={onClose}>
            닫기
          </Button>
        </div>
      </div>
    </div>
  );
}

function origin() {
  if (typeof window === "undefined") return "";
  return window.location.origin;
}

function LabeledInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-14 shrink-0 text-[11.5px] font-semibold text-gray-400">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="flex-1 h-10 px-3 rounded-xl border border-gray-200 text-[13px] focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
      />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start gap-2">
      <span className="w-14 shrink-0 text-[11.5px] font-semibold text-gray-400">{label}</span>
      <span className="text-[12.5px] text-gray-700 break-words">{value}</span>
    </div>
  );
}
