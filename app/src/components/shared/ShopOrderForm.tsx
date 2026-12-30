"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { X, Loader2, Copy, Check, Info, CreditCard } from "lucide-react";
import { Icon } from "@/components/shared/Icon";
import {
  ORDER_CHANNEL,
  ORDER_TYPE,
  SHOP_ORDER_PLATFORMS,
  DEFAULT_ORDER_PLATFORM,
  type OrderType,
} from "@/lib/shopOrderForm";
import { parseMoLinkSegment } from "@/lib/moLink";
import { quantityCap } from "@/lib/quickProductShipping";
import { ShippingNoticeText } from "@/components/shared/ShippingNotice";
import QuickProductOrderPicker, {
  isSoldOut,
  type PickableProduct,
} from "@/components/shared/QuickProductOrderPicker";
import { useAppDialog } from "@/components/shared/AppDialog";
import RefundPolicyBlock from "@/components/shared/RefundPolicyBlock";
import {
  PRODUCT_INPUT_MODE,
  QUICK_ORDER_TYPE,
  normalizeProductInputMode,
  type ProductInputMode,
  type QuickProductItem,
} from "@/lib/quickProduct";
import {
  planSoldOut,
  soldOutNames,
  wonText,
  shortageIdsFrom,
} from "@/lib/quickProductSoldOut";

interface BankInfo {
  bankName: string | null;
  bankAccount: string | null;
  bankHolder: string | null;
}

export interface ShopOrderFormProps {
  sellerId: string;
  sellerName?: string;
  /**
   * 어디에 놓였는지.
   *  - "modal" : 셀러샵의 "주문서 작성하기" 팝업
   *  - "page"  : 주문서 전용 페이지(/shop/{slug}/order, /o/{slug})
   * 두 입구가 같은 폼을 쓴다. 항목·검증·제출은 여기 한 곳에만 있다.
   */
  variant?: "modal" | "page";
  /** 팝업일 때만 전달한다. 닫기 버튼과 제출 후 닫기에 쓰인다. */
  onClose?: () => void;
  /** 제출 완료 화면에서 셀러샵으로 돌아가는 링크(페이지 전용) */
  shopHref?: string;
  /** shopHref 버튼 글자 (기본 "셀러샵 둘러보기"). 주문서로 받기 셀러샵은 "주문서 하나 더 작성하기" */
  shopHrefLabel?: string;
  /**
   * 평생번호 구매링크(/o/{셀러}/3x2-5)로 들어온 경우의 상품 조각 ("3x2-5").
   * 값이 있으면 셀러의 상품등록방식과 무관하게 간편 상품을 담고, 해당 번호의 상품을
   * 미리 담아 둔다(구매자가 바꿀 수 있다). 제출 시 유입 경로가 MO(문자주문)로 남는다.
   */
  moPreset?: string;
}

/**
 * 셀러샵 주문서 — 계좌이체 / 카드결제 2탭.
 *
 * 상품을 고르지 않고 금액도 입력하지 않는다. 금액은 셀러가 주문관리에서 정한다.
 * 팝업과 전용 페이지가 이 컴포넌트를 공유하므로, 주문서 항목을 바꾸면 양쪽에 함께 반영된다.
 */
export default function ShopOrderForm({
  sellerId,
  sellerName,
  variant = "modal",
  onClose,
  shopHref,
  shopHrefLabel,
  moPreset,
}: ShopOrderFormProps) {
  const { data: session } = useSession();
  const { appConfirm } = useAppDialog();
  const router = useRouter();
  // 결제 방법을 먼저 고르게 한다. null = 아직 안 고름(1단계 선택 화면).
  const [tab, setTab] = useState<OrderType | null>(null);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [zonecode, setZonecode] = useState("");
  const [address, setAddress] = useState("");
  const [addressDetail, setAddressDetail] = useState("");
  const [platform, setPlatform] = useState<string>(DEFAULT_ORDER_PLATFORM);
  const [nickname, setNickname] = useState("");
  const [depositorName, setDepositorName] = useState("");

  // 상품 입력 방식은 셀러마다 다르다 (NONE 없음 / TEXT 직접입력 / QUICK 선택).
  // 값을 받아오기 전에는 아무 것도 그리지 않아, 잘못된 칸이 깜빡 보이지 않게 한다.
  const [productMode, setProductMode] = useState<ProductInputMode | null>(null);
  // 상품등록방식을 못 읽었을 때 — 잘못된 입력칸을 그리지 않고 사실대로 알린다
  const [modeFailed, setModeFailed] = useState(false);
  const [modeReloadKey, setModeReloadKey] = useState(0);
  const [productNameText, setProductNameText] = useState("");
  const [quickItems, setQuickItems] = useState<QuickProductItem[]>([]);
  // 재고 판단용 — 고른 상품이 품절인지 알아야 대기 신청을 물어볼 수 있다.
  const [quickProducts, setQuickProducts] = useState<PickableProduct[]>([]);

  const [bank, setBank] = useState<BankInfo | null>(null);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneTitle, setDoneTitle] = useState<string | null>(null);
  // 대기 주문서로 접수됐는지 — 완료 화면 문구가 달라진다
  const [doneWaiting, setDoneWaiting] = useState(false);
  // 나눠 주문한 경우의 배송비 안내
  const [doneShipping, setDoneShipping] = useState<string | null>(null);
  // 결제창 연동 주문서 — 값이 있으면 완료 화면에 즉시 결제 버튼을 띄운다.
  const [donePayToken, setDonePayToken] = useState<string | null>(null);
  // 제출 순간 서버가 "이건 방금 나갔다" 고 알려준 상품들.
  // 화면이 들고 있는 재고는 조금 낡을 수 있어, 이 목록을 함께 봐야 판단이 맞는다.
  const [soldOutByServer, setSoldOutByServer] = useState<string[]>([]);
  const [refundPolicyAgreed, setRefundPolicyAgreed] = useState(false);
  const [refundPolicyOpen, setRefundPolicyOpen] = useState(false);
  // 셀러샵(상품 상세 배송/교환 탭)과 같은 규정 — 관리자 사이트 관리 > 교환·환불 규정.
  // 못 받아오면 아래 팝업의 기본 문구를 그대로 쓴다.
  const [shopRefundPolicy, setShopRefundPolicy] = useState<string | null>(null);
  // 간편 상품을 처음 담았을 때 규정 팝업을 한 번 자동으로 띄웠는지
  const policyAutoShownRef = useRef(false);

  // ── 평생번호 구매링크 ──
  // 링크에 담긴 상품 번호·수량. 상품 목록이 오면 한 번만 미리 담아 준다 —
  // 구매자가 빼거나 바꾼 뒤에 다시 담기면 안 되므로 ref 로 "이미 담았음" 을 기억한다.
  const presetItems = useMemo(() => parseMoLinkSegment(moPreset), [moPreset]);
  const viaMo = presetItems.length > 0;
  const presetAppliedRef = useRef(false);
  // 링크로 들어왔지만 번호에 맞는 상품이 없을 때(삭제·미사용) 안내한다
  const [presetMissing, setPresetMissing] = useState<number[]>([]);
  // 링크 상품 중 옵션(색상·사이즈 등)이 있는 것 — 옵션 없이 미리 담으면 서버가 거절하므로
  // 담지 않고 구매자가 옵션 패널에서 직접 고르게 한다. 담기면 quickItems 에 들어가 목록에서 빠진다.
  const [presetNeedsOptions, setPresetNeedsOptions] = useState<{ no: number; id: string; name: string }[]>([]);
  const unresolvedOptionPresets = useMemo(
    () => presetNeedsOptions.filter((p) => !quickItems.some((it) => it.id === p.id)),
    [presetNeedsOptions, quickItems],
  );

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/site-config?key=refundPolicy", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return;
        const text = typeof d?.value === "string" ? d.value.trim() : "";
        setShopRefundPolicy(text || null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // 주문서 상품등록방식(간편 상품)으로 등록된 상품을 담는 순간 교환·환불 규정을 보여준다.
  // 이미 동의했거나 한 번 보여줬으면 다시 띄우지 않는다 (동의는 제출 전 필수라 놓칠 일은 없다).
  useEffect(() => {
    if (productMode !== PRODUCT_INPUT_MODE.QUICK || quickItems.length === 0) return;
    if (refundPolicyAgreed || policyAutoShownRef.current) return;
    policyAutoShownRef.current = true;
    setRefundPolicyOpen(true);
    // 상품을 담을 때만 보면 되므로 길이만 의존성으로 둔다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productMode, quickItems.length]);

  // 로그인 정보(카카오는 이름·연락처·배송지까지 제공)로 미리 채워 준다.
  useEffect(() => {
    if (!session?.user) return;
    let alive = true;
    fetch("/api/user/profile", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !d) return;
        setName((prev) => prev || String(d.name ?? "").trim());
        setPhone((prev) => prev || String(d.phone ?? "").trim());
        setZonecode((prev) => prev || String(d.zipCode ?? "").trim());
        setAddress((prev) => prev || String(d.address1 ?? "").trim());
        setAddressDetail((prev) => prev || String(d.address2 ?? "").trim());
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [session]);

  // 셀러가 설정에 저장해 둔 입금 계좌
  useEffect(() => {
    if (!sellerId) return;
    fetch(`/api/seller/bank-account?sellerId=${encodeURIComponent(sellerId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setBank(d && (d.bankName || d.bankAccount) ? d : null))
      .catch(() => setBank(null));
  }, [sellerId]);

  // 이 셀러가 주문서에서 상품을 어떻게 받는지 (NONE / TEXT / QUICK)
  //
  // ★ 못 읽었을 때 아무 값으로나 떨어뜨리면 안 된다.
  //   예전에는 조회가 실패하면 조용히 '상품명 직접 입력' 으로 바꿔 보여줬다.
  //   그래서 셀러가 간편 상품으로 바꿔 놓아도 구매자에게는 입력칸이 떴고,
  //   셀러도 구매자도 무엇이 잘못됐는지 알 수 없었다(실제로 그런 일이 있었다).
  //   한 번 더 시도해 보고, 그래도 안 되면 사실대로 알리고 다시 시도하게 한다.
  useEffect(() => {
    if (!sellerId) return;
    let alive = true;
    setModeFailed(false);

    const load = async (attempt: number): Promise<void> => {
      try {
        const res = await fetch(
          `/api/seller/quick-products?sellerId=${encodeURIComponent(sellerId)}${viaMo ? "&via=mo" : ""}`,
          { cache: "no-store" },
        );
        if (!res.ok) throw new Error(String(res.status));
        const d = await res.json();
        if (!alive) return;
        if (typeof d?.mode !== "string") throw new Error("mode 없음");
        setProductMode(normalizeProductInputMode(d.mode));
        setModeFailed(false);

        // 구매링크로 들어왔으면 담을 상품의 주문서 유형을 보고 결제 방법을 미리 골라 준다.
        // 담을 상품이 전부 계좌 전용이면 계좌, 전부 카드 전용이면 카드. 섞였거나 '전체' 면
        // 구매자가 직접 고른다(1단계 화면 그대로).
        if (viaMo && Array.isArray(d?.products)) {
          const list: { linkNo?: number | null; orderType?: string }[] = d.products;
          const wanted = presetItems.map((it) => it.no);
          const found = list.filter((p) => p.linkNo != null && wanted.includes(p.linkNo));
          setPresetMissing(wanted.filter((no) => !found.some((p) => p.linkNo === no)));
          const types = new Set(found.map((p) => String(p.orderType || QUICK_ORDER_TYPE.ALL)));
          if (found.length > 0 && types.size === 1) {
            const only = [...types][0];
            if (only === QUICK_ORDER_TYPE.ACCOUNT) setTab((t) => t ?? ORDER_TYPE.ACCOUNT);
            else if (only === QUICK_ORDER_TYPE.CARD) setTab((t) => t ?? ORDER_TYPE.CARD);
          }
        }
      } catch {
        if (!alive) return;
        // 일시적인 실패일 수 있으니 한 번만 더 시도한다
        if (attempt < 1) {
          setTimeout(() => {
            if (alive) void load(attempt + 1);
          }, 600);
          return;
        }
        setProductMode(null);
        setModeFailed(true);
      }
    };

    void load(0);
    return () => {
      alive = false;
    };
    // 구매링크 조각은 페이지 주소에서 오므로 마운트 뒤 바뀌지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sellerId, modeReloadKey]);

  /**
   * 상품 목록이 오면(결제 방법을 고른 뒤 목록이 로드된다) 링크의 상품을 미리 담는다.
   * 수량은 셀러가 정한 1인 최대 구매수량·남은 재고 이내로 접는다.
   */
  const handleProductsLoaded = (list: PickableProduct[]) => {
    setQuickProducts(list);
    if (!viaMo || presetAppliedRef.current) return;
    const items: QuickProductItem[] = [];
    const needsOptions: { no: number; id: string; name: string }[] = [];
    for (const it of presetItems) {
      const p = list.find((x) => x.linkNo != null && x.linkNo === it.no);
      if (!p) continue;
      if (p.options && p.options.length > 0) {
        // 옵션 상품은 selectedOptions 없이 담을 수 없다 — 옵션 패널을 열어 구매자가 고르게 한다.
        needsOptions.push({ no: it.no, id: p.id, name: p.name });
        continue;
      }
      items.push({
        id: p.id,
        name: p.name,
        price: p.price,
        quantity: Math.min(it.qty, quantityCap(p)),
        ...(p.shippingFee && p.shippingFee > 0 ? { shippingFee: p.shippingFee } : {}),
        ...(p.shipSeparately ? { shipSeparately: true } : {}),
      });
    }
    if (items.length > 0 || needsOptions.length > 0) {
      presetAppliedRef.current = true;
      if (items.length > 0) setQuickItems(items);
      setPresetNeedsOptions(needsOptions);
    }
  };

  // 다음 우편번호 스크립트
  useEffect(() => {
    if (document.getElementById("daum-postcode-script")) return;
    const s = document.createElement("script");
    s.id = "daum-postcode-script";
    s.src = "//t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";
    document.head.appendChild(s);
  }, []);

  const openPostcode = () => {
    const win = window as any;
    if (!win.daum?.Postcode) {
      setError("주소 검색을 불러오는 중입니다. 잠시 후 다시 시도해 주세요.");
      return;
    }
    new win.daum.Postcode({
      oncomplete: (data: any) => {
        setAddress(data.roadAddress || data.jibunAddress);
        setZonecode(data.zonecode);
      },
    }).open();
  };

  const copyAccount = async () => {
    if (!bank?.bankAccount) return;
    try {
      await navigator.clipboard.writeText(bank.bankAccount.replace(/\s/g, ""));
    } catch {
      // 클립보드 권한이 없으면 선택 복사로 대체
      const ta = document.createElement("textarea");
      ta.value = bank.bankAccount;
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

  // 우편번호까지 포함해야 셀러가 배송을 보낼 수 있다
  const fullAddress = [
    zonecode && `(${zonecode})`,
    address,
    addressDetail && `(${addressDetail})`,
  ]
    .filter(Boolean)
    .join(" ");

  const handleSubmit = async () => {
    setError(null);
    if (!tab) {
      setError("결제 방법을 먼저 선택해 주세요.");
      return;
    }
    if (!name.trim() || !phone.trim() || !address.trim()) {
      setError("이름, 전화번호, 배송지를 입력해 주세요.");
      return;
    }
    if (!nickname.trim()) {
      setError("닉네임을 입력해 주세요.");
      return;
    }
    if (!refundPolicyAgreed) {
      setError("교환·환불 규정에 동의해 주세요.");
      return;
    }
    // 상품을 어떻게 받는지 모르는 채로 보내면 엉뚱한 모양으로 접수된다
    if (modeFailed) {
      setError("상품 정보를 불러오지 못했습니다. 다시 시도해 주세요.");
      return;
    }
    // 간편 상품은 품절 여부에 따라 갈림길이 생긴다 (아래 runQuickSubmit 설명 참고)
    if (isQuickMode && quickItems.length > 0) {
      await runQuickSubmit(quickItems, soldOutByServer);
      return;
    }
    await submitOrder(quickItems, false);
  };

  /**
   * 품절 상품이 섞였을 때의 갈림길.
   *
   *   품절 없음 → 그대로 제출
   *   전부 품절 → "대기로 계속 주문하시겠습니까?"  → 대기 주문서로 접수
   *   일부 품절 → "품절 상품을 제외하고 제출하시겠습니까?" → 남는 것만 제출
   *
   * serverSoldOut 은 제출을 시도했다가 서버가 "방금 나갔다" 고 알려준 상품들이다.
   * 화면의 재고는 조금 낡을 수 있어 둘을 합쳐 한 번에 판단한다.
   */
  const runQuickSubmit = async (
    items: QuickProductItem[],
    serverSoldOut: string[],
    depth = 0,
  ): Promise<void> => {
    const soldOutSet = new Set(serverSoldOut);
    const plan = planSoldOut(items, (id) =>
      soldOutSet.has(id) || isSoldOut(quickProducts.find((p) => p.id === id) ?? {}),
    );

    if (plan.kind === "none") {
      await submitOrder(items, false, serverSoldOut, depth);
      return;
    }

    if (plan.kind === "all") {
      const agreed = await appConfirm({
        title: "재고가 마감됐습니다",
        message:
          `${soldOutNames(plan.soldOut)} 은(는) 지금 재고가 마감됐습니다.\n` +
          "대기로 접수하면 재고가 생겼을 때 알림으로 알려드립니다.\n\n" +
          "대기로 계속 주문하시겠습니까?",
        type: "confirm",
        confirmText: "계속 주문",
        cancelText: "취소",
      });
      if (!agreed) return;
      // 대기 주문서는 재고를 잡지 않으므로 여기서 다시 부족해질 일이 없다
      await submitOrder(items, true, serverSoldOut, depth);
      return;
    }

    // 일부만 품절 — 빼고 제출할지 묻는다
    const agreed = await appConfirm({
      title: "품절된 상품이 있습니다",
      message:
        `${soldOutNames(plan.soldOut)} 은(는) 지금 재고가 마감됐습니다.\n` +
        `이 상품을 빼고 나머지 ${plan.remainKinds}종 · ${wonText(plan.remainTotal)} 으로 접수됩니다.\n\n` +
        "품절 상품을 제외하고 제출하시겠습니까?\n" +
        "기다리시려면 취소 후 품절 상품만 남겨 제출해 주세요.",
      type: "confirm",
      confirmText: "제외하고 제출",
      cancelText: "취소",
    });
    if (!agreed) return;

    // 화면의 담긴 목록·합계도 함께 갱신한다 —
    // 제출 후 완료 화면에서 무엇을 샀는지 헷갈리지 않게.
    setQuickItems(plan.remain);
    await submitOrder(plan.remain, false, serverSoldOut, depth);
  };

  const submitOrder = async (
    items: QuickProductItem[],
    isWaiting: boolean,
    serverSoldOut: string[] = [],
    depth = 0,
  ) => {
    setSubmitting(true);
    // 결제창으로 넘어가는 중이면 버튼을 다시 살리지 않는다 — 페이지가 바뀔 때까지
    // 눌린 상태로 두어야 두 번 제출되지 않는다.
    let leaving = false;
    try {
      const res = await fetch("/api/social-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sellerId,
          orderType: tab,
          name: name.trim(),
          phone: phone.trim(),
          address: fullAddress,
          snsPlatform: platform,
          snsNickname: nickname.trim(),
          depositorName: depositorName.trim(),
          // 셀러 설정에 해당하는 값만 보낸다 (서버에서도 모드로 한 번 더 걸러진다)
          productNameText: isTextMode ? productNameText.trim() : "",
          quickProductItems: isQuickMode ? items : [],
          isWaiting,
          // 평생번호 구매링크로 들어온 주문서 — 주문관리에 "문자주문" 으로 표시된다
          ...(viaMo ? { orderChannel: ORDER_CHANNEL.MO } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));

      // 화면에서 확인한 뒤 다른 구매자가 마지막 수량을 가져간 경우.
      // 서버가 모자란 상품을 전부 알려주므로, 그것까지 품절로 보고 같은 갈림길을 다시 탄다.
      if (res.status === 409 && data?.code === "STOCK_SHORTAGE" && !isWaiting) {
        setSubmitting(false);
        const found = shortageIdsFrom(data, items);
        const merged = [...new Set([...serverSoldOut, ...found])];
        setSoldOutByServer(merged);
        // 품절 목록은 늘어나기만 하므로 언젠가 끝나지만, 만일을 대비해 횟수를 제한한다
        if (found.length === 0 || depth >= 3) {
          setError(data.error || "재고가 부족합니다. 잠시 후 다시 시도해 주세요.");
          return;
        }
        await runQuickSubmit(items, merged, depth + 1);
        return;
      }

      if (!res.ok) throw new Error(data.error || "제출에 실패했습니다.");
      const payToken = data.payEnabled && data.payToken ? String(data.payToken) : null;

      // 간편 상품 카드결제 주문서는 접수와 동시에 결제창으로 보낸다 —
      // "주문서 제출하기" 를 누르고 완료 화면에서 "지금 결제하기" 를 한 번 더 눌러야 했다.
      // 결제가 취소되면 /pay/form 화면에서 다시 시도할 수 있고, 주문서는 이미 접수돼 있다.
      if (payToken && data.isWaiting !== true) {
        leaving = true;
        router.push(`/pay/form/${payToken}`);
        return;
      }

      setDoneWaiting(data.isWaiting === true);
      setDoneShipping(typeof data.shippingNotice === "string" ? data.shippingNotice : null);
      // (계좌 주문서·대기 건) 결제 토큰이 있으면 완료 화면에서 바로 결제하게 한다.
      setDonePayToken(payToken);
      setDoneTitle(data.title || "주문서");
    } catch (e: any) {
      setError(e.message || "제출에 실패했습니다.");
    } finally {
      if (!leaving) setSubmitting(false);
    }
  };

  const isAccount = tab === ORDER_TYPE.ACCOUNT;
  const isModal = variant === "modal";
  const picked = tab !== null;
  const isTextMode = productMode === PRODUCT_INPUT_MODE.TEXT;
  const isQuickMode = productMode === PRODUCT_INPUT_MODE.QUICK;
  // 간편 상품을 담은 카드결제 주문서 — 금액이 이미 정해져 있어 제출과 동시에 결제창이 열린다.
  // (품절이라 대기로 접수되는 건은 금액이 확정되지 않아 셀러가 따로 안내한다)
  const payNow = !isAccount && isQuickMode && quickItems.length > 0;

  return (
    <>
      {/* 헤더 — 팝업에서는 스크롤해도 제목과 닫기 버튼이 항상 보이도록 고정 */}
      <div className="flex-none bg-white border-b border-gray-100">
        <div className="flex items-center justify-between px-5 py-4">
          <h2 className="text-[15px] font-bold text-gray-900">
            주문서 작성{sellerName ? ` · ${sellerName}` : ""}
          </h2>
          {onClose && (
            <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-700" aria-label="닫기">
              <X size={20} />
            </button>
          )}
        </div>

        {/* 2단계에서만 — 어떤 주문서를 쓰고 있는지 + 다시 고르기 */}
        {!doneTitle && picked && (
          <div className="flex items-center gap-2 px-5 pb-3">
            <button
              onClick={() => {
                setTab(null);
                setError(null);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-500 text-[12px] font-semibold transition-colors"
            >
              ← 뒤로
            </button>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-brand-500 text-white text-[12.5px] font-bold">
              {isAccount ? "계좌이체 주문서" : "카드결제 주문서"}
            </span>
          </div>
        )}
      </div>

      {!doneTitle && !picked ? (
        /* 1단계 — 결제 방법 선택. 고른 뒤에 주문서 항목이 나온다. */
        <div className="flex-1 overflow-y-auto px-5 py-6">
          <p className="text-center text-[15px] font-bold text-gray-900">어떻게 결제하시나요?</p>
          <p className="text-center text-[12.5px] text-gray-400 mt-1 mb-5">
            선택하시면 주문서가 열립니다
          </p>

          <div className="space-y-2.5">
            <button
              onClick={() => setTab(ORDER_TYPE.ACCOUNT)}
              className="w-full text-left rounded-2xl border border-brand-200 bg-brand-50/60 hover:bg-brand-50 px-4 py-4 transition-colors active:scale-[0.99]"
            >
              <span className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-white border border-brand-200 flex items-center justify-center flex-none">
                  <Icon name="Wallet_icon" size={18} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-bold text-gray-900">계좌이체 주문서</span>
                  <span className="block text-[12px] text-gray-400 mt-0.5">
                    셀러 계좌로 직접 입금합니다
                  </span>
                </span>
              </span>
            </button>

            <button
              onClick={() => setTab(ORDER_TYPE.CARD)}
              className="w-full text-left rounded-2xl border border-gray-200 bg-white hover:border-brand-300 hover:bg-brand-50/40 px-4 py-4 transition-colors active:scale-[0.99]"
            >
              <span className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-gray-50 border border-gray-200 flex items-center justify-center flex-none">
                  <Icon name="CreditCard" size={18} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-bold text-gray-900">카드결제 주문서</span>
                  <span className="block text-[12px] text-gray-400 mt-0.5">
                    셀러가 결제창을 보내드립니다
                  </span>
                </span>
              </span>
            </button>
          </div>
        </div>
      ) : doneTitle ? (
        <div className="flex-1 overflow-y-auto flex flex-col items-center justify-center py-14 px-6 text-center">
          <div className="w-16 h-16 rounded-2xl bg-brand-50 flex items-center justify-center mb-4">
            <Icon name="Check" size={34} className="text-brand-500" />
          </div>
          <p className="text-[15px] font-bold text-gray-900">
            {doneWaiting ? "대기 주문서로 접수되었습니다" : "주문서가 제출되었습니다"}
          </p>
          <p className="text-[13px] text-brand-700 font-semibold mt-2">{doneTitle}</p>
          {/* 대기 건은 재고가 생겨야 진행된다 — 곧 연락이 올 것처럼 읽히면 안 된다 */}
          <p className="text-[13px] text-gray-500 mt-2 leading-relaxed">
            {doneWaiting
              ? "재고가 생기면 알림으로 알려드립니다. 알림을 받으신 뒤 주문을 진행해 주세요."
              : donePayToken
                ? "아래 버튼을 눌러 바로 결제해 주세요."
                : isAccount
                  ? "셀러가 입금 금액을 안내해 드립니다."
                  : "셀러가 결제 링크를 문자로 보내드립니다."}
          </p>

          {doneShipping && <ShippingNoticeText text={doneShipping} className="mt-4" />}

          {/* 결제창 연동 주문서 — 작성 직후 바로 결제 */}
          {donePayToken && !doneWaiting && (
            <Link
              href={`/pay/form/${donePayToken}`}
              className="mt-4 w-full h-12 bg-brand-500 hover:bg-brand-600 text-white font-bold text-[15px] rounded-xl transition-colors flex items-center justify-center gap-2"
            >
              <CreditCard size={18} strokeWidth={2} /> 지금 결제하기
            </Link>
          )}

          {/* 방금 쓴 주문서를 바로 확인할 수 있게 — 금액이 정해지면 알림도 간다 */}
          <Link
            href="/my/orders?tab=forms"
            className="mt-4 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-brand-200 hover:bg-brand-50 text-brand-700 text-[13px] font-bold transition-colors"
          >
            <Icon name="File" size={14} /> 내 주문서 보기
          </Link>
          <p className="text-[11.5px] text-gray-400 mt-2 leading-relaxed">
            {doneWaiting
              ? "재고 알림을 받으신 뒤 주문을 진행하시면 금액이 안내됩니다."
              : donePayToken
                ? "결제가 완료되면 셀러가 배송을 준비합니다."
                : "금액이 확정되면 알림으로 알려드립니다."}
          </p>

          {onClose ? (
            <button
              onClick={onClose}
              className="mt-6 w-full h-11 bg-brand-500 hover:bg-brand-600 text-white font-bold text-sm rounded-xl transition-colors"
            >
              닫기
            </button>
          ) : shopHref ? (
            <Link
              href={shopHref}
              className="mt-6 w-full h-11 bg-brand-500 hover:bg-brand-600 text-white font-bold text-sm rounded-xl transition-colors flex items-center justify-center"
            >
              {shopHrefLabel ?? "셀러샵 둘러보기"}
            </Link>
          ) : null}
        </div>
      ) : (
        <div
          className={`flex-1 overflow-y-auto px-5 py-4 space-y-4 ${isModal ? "" : "overflow-visible"}`}
          style={isModal ? { paddingBottom: "calc(1rem + env(safe-area-inset-bottom, 0px))" } : undefined}
        >
          {/* 평생번호 구매링크로 들어온 주문서 — 무엇이 담겼는지 한 줄로 알려 준다 */}
          {viaMo && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3">
              <p className="text-[12.5px] font-bold text-sky-800">문자로 받으신 구매링크입니다</p>
              <p className="text-[12px] text-sky-700/90 mt-0.5 leading-relaxed">
                {(() => {
                  // 링크 상품 중 실제로 담긴 번호(품절·미판매·옵션 미선택 제외)
                  const addedNos = presetItems
                    .filter((it) => !presetMissing.includes(it.no) && !unresolvedOptionPresets.some((p) => p.no === it.no))
                    .map((it) => `${it.no}번`);
                  if (quickItems.length > 0 && addedNos.length > 0)
                    return `${addedNos.join(", ")} 상품이 담겨 있어요. 아래에서 수량을 바꾸거나 다른 상품을 더 담을 수 있습니다.`;
                  if (presetMissing.length > 0)
                    return `${presetMissing.map((no) => `${no}번`).join(", ")} 상품은 지금 판매하지 않아 담지 못했습니다. 아래에서 상품을 골라 주세요.`;
                  if (unresolvedOptionPresets.length > 0) return null;
                  return "아래에서 상품을 확인하고 주문서를 작성해 주세요.";
                })()}
              </p>
              {/* 옵션 상품은 미리 담지 못한다 — 옵션 패널이 열려 있으니 골라서 담으라고 안내 */}
              {unresolvedOptionPresets.length > 0 && (
                <p className="text-[12px] text-sky-800 font-semibold mt-1 leading-relaxed">
                  {unresolvedOptionPresets.map((p) => `${p.no}번 ${p.name}`).join(", ")} 상품은 옵션을 골라야 담을 수 있어요.
                  아래 옵션 선택에서 고른 뒤 &lsquo;담기&rsquo;를 눌러 주세요.
                </p>
              )}
            </div>
          )}

          {/* 계좌이체 탭 — 셀러가 설정에 저장한 입금 계좌 + 복사 버튼 */}
          {isAccount && (
            <div className="rounded-xl border border-brand-200 bg-brand-50 overflow-hidden">
              <div className="px-4 py-2 bg-brand-100 border-b border-brand-200">
                <p className="text-[12px] font-bold text-brand-800">입금 계좌</p>
              </div>
              <div className="px-4 py-3">
                {bank?.bankAccount ? (
                  <>
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-bold text-gray-900 break-all">
                          {bank.bankName} {bank.bankAccount}
                        </p>
                        <p className="text-[12px] text-gray-500 mt-0.5">
                          예금주 {bank.bankHolder || "-"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={copyAccount}
                        className="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-full bg-brand-500 hover:bg-brand-600 text-white text-[12px] font-bold transition-colors"
                      >
                        {copied ? <Check size={13} /> : <Copy size={13} />}
                        {copied ? "복사됨" : "복사"}
                      </button>
                    </div>
                    <p className="text-[11.5px] text-brand-700/80 mt-2.5 leading-relaxed">
                      입금 금액은 셀러가 안내해 드립니다. 주문서를 먼저 작성해 주세요.
                    </p>
                  </>
                ) : (
                  <p className="text-[13px] text-gray-500">
                    셀러가 아직 입금 계좌를 등록하지 않았습니다.
                  </p>
                )}
              </div>
            </div>
          )}

          {!isAccount && (
            <div className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3">
              <p className="text-[12.5px] text-brand-800 leading-relaxed">
                {payNow ? (
                  <>
                    아래 내용을 확인하고 <b>바로 결제하기</b>를 누르면 결제창이 열립니다. 결제가
                    끝나면 셀러가 배송을 준비합니다.
                  </>
                ) : (
                  <>
                    주문서를 작성하시면 셀러가 <b>결제 금액을 확인한 뒤 결제 링크</b>를 아래
                    전화번호로 보내드립니다.
                  </>
                )}
              </p>
            </div>
          )}

          <Field label="이름" required icon="MyPage_icon">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="이름"
              className={inputCls}
            />
          </Field>

          <Field label="전화번호" required icon="Phone_icon">
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="010-0000-0000"
              inputMode="tel"
              className={inputCls}
            />
            {!isAccount && (
              <p className="text-[11.5px] text-brand-600 mt-1.5">
                {payNow
                  ? "주문 내역과 배송 안내를 이 번호로 보내드립니다. 정확히 입력해 주세요."
                  : "이 번호로 결제 링크가 발송됩니다. 정확히 입력해 주세요."}
              </p>
            )}
          </Field>

          <Field label="배송지 주소" required icon="Location_icon">
            <div className="flex gap-2 mb-2">
              <input
                value={zonecode}
                readOnly
                placeholder="우편번호"
                className="w-28 h-11 px-3 rounded-xl border border-gray-200 bg-gray-50 text-sm text-gray-600"
              />
              <button
                type="button"
                onClick={openPostcode}
                className="flex-1 h-11 bg-brand-500 hover:bg-brand-600 text-white text-sm font-semibold rounded-xl transition-colors"
              >
                주소 찾기
              </button>
            </div>
            <input
              value={address}
              readOnly
              placeholder="주소 찾기 버튼을 눌러주세요"
              className="w-full h-11 px-3 rounded-xl border border-gray-200 bg-gray-50 text-sm text-gray-600 mb-2"
            />
            <input
              value={addressDetail}
              onChange={(e) => setAddressDetail(e.target.value)}
              placeholder="상세 주소 (동/호수 등)"
              className={inputCls}
            />
          </Field>

          <Field label="SNS 채널" icon="SnsFeed_icon">
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
              className={`${inputCls} bg-white`}
            >
              {SHOP_ORDER_PLATFORMS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="닉네임" required icon="MyPage_icon">
            <input
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="방송에서 사용하는 닉네임 (필수)"
              className={inputCls}
            />
            <p className="text-[11.5px] text-gray-400 mt-1.5">
              주문서 제목에 사용됩니다.
            </p>
          </Field>

          {/*
            상품 항목 — 셀러 설정(productInputMode)에 따라 셋 중 하나로 갈린다.
              NONE  : 아무것도 그리지 않는다 (기존 주문서 그대로)
              TEXT  : 상품명을 직접 적는 칸
              QUICK : 셀러가 등록해 둔 상품에서 고르는 드롭다운
          */}
          {/* 상품등록방식을 못 읽었다 — 틀린 칸을 그리느니 사실대로 알린다 */}
          {modeFailed && (
            <Field label="상품" icon="Package">
              <div className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-3">
                <p className="text-[12.5px] text-brand-800 leading-relaxed">
                  상품 정보를 불러오지 못했습니다.
                  <br />
                  잠시 후 다시 시도해 주세요.
                </p>
                <button
                  type="button"
                  onClick={() => setModeReloadKey((k) => k + 1)}
                  className="mt-2.5 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-[12.5px] font-bold transition-colors"
                >
                  <Icon name="ResetFilter" size={13} /> 다시 시도
                </button>
              </div>
            </Field>
          )}

          {isTextMode && (
            <Field label="상품명" icon="Package">
              <input
                value={productNameText}
                onChange={(e) => setProductNameText(e.target.value.slice(0, 191))}
                placeholder="구매하실 상품명을 적어주세요"
                className={inputCls}
              />
              <p className="text-[11.5px] text-gray-400 mt-1.5">
                방송에서 안내받은 상품명을 그대로 적어주시면 됩니다.
              </p>
            </Field>
          )}

          {isQuickMode && tab && (
            <Field label="상품 선택" icon="Package">
              <QuickProductOrderPicker
                sellerId={sellerId}
                orderType={tab}
                value={quickItems}
                onChange={setQuickItems}
                address={address.trim() ? fullAddress : ""}
                onProductsLoaded={handleProductsLoaded}
                viaMo={viaMo}
                autoOpenOptionProductId={unresolvedOptionPresets[0]?.id ?? null}
              />
            </Field>
          )}

          {isAccount && (
            <Field label="입금자명" icon="Wallet_icon">
              <input
                value={depositorName}
                onChange={(e) => setDepositorName(e.target.value)}
                placeholder="주문자와 다를 경우 입력"
                className={inputCls}
              />
            </Field>
          )}

          {/* 교환·환불 규정 동의 */}
          <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Info size={15} className="text-gray-500 shrink-0" strokeWidth={1.7} />
                <p className="text-[13px] font-semibold text-gray-700">
                  교환·환불 규정<span className="text-red-500 ml-0.5">*</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRefundPolicyOpen(true)}
                className="text-[12px] text-brand-600 font-semibold hover:underline"
              >
                동의하기
              </button>
            </div>
            {refundPolicyAgreed ? (
              <p className="mt-1.5 text-[12px] text-brand-700 font-semibold flex items-center gap-1">
                <Check size={13} strokeWidth={2} />
                교환·환불 규정에 동의하셨습니다.
              </p>
            ) : (
              <p className="mt-1.5 text-[12px] text-gray-400">
                주문 전 교환·환불 규정을 확인하고 동의해 주세요.
              </p>
            )}
          </div>

          {error && <p className="text-[13px] text-red-500">{error}</p>}

          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="w-full h-12 bg-brand-500 hover:bg-brand-600 disabled:opacity-60 text-white font-bold text-[15px] rounded-xl transition-colors flex items-center justify-center gap-2 shadow-sm shadow-brand-200"
          >
            {submitting ? (
              <Loader2 size={18} className="animate-spin" />
            ) : payNow ? (
              <CreditCard size={18} strokeWidth={2} />
            ) : null}
            {isAccount ? "계좌이체 주문서 제출하기" : payNow ? "바로 결제하기" : "카드결제 주문서 제출하기"}
          </button>
        </div>
      )}

      {/* 교환·환불 규정 팝업 */}
      {refundPolicyOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setRefundPolicyOpen(false)}
          />
          <div className="relative z-10 bg-white w-full max-w-md max-h-[80vh] rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 flex-none">
              <h3 className="text-[15px] font-bold text-gray-900">교환·환불 규정</h3>
              <button
                onClick={() => setRefundPolicyOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-700"
                aria-label="닫기"
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
              {shopRefundPolicy ? (
                <RefundPolicyBlock text={shopRefundPolicy} />
              ) : (
              <>
              {/* 특가 제품 */}
              <div className="rounded-xl bg-red-50 border border-red-100 px-4 py-3">
                <p className="text-[12.5px] font-bold text-red-700 mb-1.5">
                  특가 제품 — 교환·반품·환불 불가
                </p>
                <p className="text-[12.5px] text-red-800 leading-relaxed">
                  단순 변심, 사이즈 미스, 미세 오염(실밥·초크 자국), 배송 지연(2주 이내) 등
                  어떠한 사유로도 교환·반품·환불이 불가합니다.
                </p>
              </div>

              {/* 정가 구매 */}
              <div className="rounded-xl bg-brand-50 border border-brand-100 px-4 py-3">
                <p className="text-[12.5px] font-bold text-brand-700 mb-1.5">
                  정가 구매 — 수령 7일 이내 가능
                </p>
                <p className="text-[12.5px] text-brand-800 leading-relaxed">
                  주문 시 <b>&#39;정가 구매 희망&#39;</b>을 기재한 경우, 수령일로부터 7일 이내에
                  교환·반품을 신청할 수 있습니다.
                </p>
              </div>

              {/* 법적 안내 */}
              <div className="rounded-xl bg-gray-50 border border-gray-200 px-4 py-3">
                <p className="text-[12.5px] font-bold text-gray-700 mb-1.5">법적 권리 안내</p>
                <p className="text-[12.5px] text-gray-600 leading-relaxed">
                  상품이 광고 내용과 다르거나 불량인 경우, 수령 후 3개월 이내 또는 해당 사실을
                  인지한 날로부터 30일 이내에 청약 철회를 요청하실 수 있습니다.
                </p>
              </div>
              </>
              )}
            </div>

            <div className="flex-none px-5 py-4 border-t border-gray-100">
              <button
                onClick={() => {
                  setRefundPolicyAgreed(true);
                  setRefundPolicyOpen(false);
                }}
                className="w-full h-12 bg-brand-500 hover:bg-brand-600 text-white font-bold text-[15px] rounded-xl transition-colors"
              >
                이해했습니다
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const inputCls =
  "w-full h-11 px-3 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200";

function Field({
  label,
  required,
  icon,
  children,
}: {
  label: string;
  required?: boolean;
  icon?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="flex items-center gap-1.5 text-[13px] font-semibold text-gray-700 mb-1.5">
        {icon ? <Icon name={icon} size={15} /> : null}
        {label}
        {required && <span className="text-brand-500">*</span>}
      </label>
      {children}
    </div>
  );
}
