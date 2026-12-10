"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import ShippingForm from "@/components/shared/ShippingForm";
import {
  clearMallBuyNow,
  readMallBuyNow,
  useMallCart,
  type MallCartEntry,
} from "@/lib/mall/cart";
import { won } from "@/lib/mall/format";

type Quote = {
  member: {
    entryType: string;
    pointBalance: number;
    discountRate: number;
  } | null;
  problems: string[];
  lines: {
    productId: string;
    name: string;
    optionLabel: string | null;
    quantity: number;
    unitListPrice: number;
    unitPrice: number;
    lineAmount: number;
  }[];
  listAmount: number;
  discountAmount: number;
  discountRate: number;
  itemAmount: number;
  shippingFee: number;
  pointUsed: number;
  finalAmount: number;
};

export default function CheckoutView({
  loggedIn,
  isMember,
  demo,
}: {
  loggedIn: boolean;
  isMember: boolean;
  demo: boolean;
}) {
  const sp = useSearchParams();
  const router = useRouter();
  const { items: cart, ready, remove } = useMallCart();
  const [entries, setEntries] = useState<MallCartEntry[] | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [pointInput, setPointInput] = useState("");
  const [ship, setShip] = useState({
    name: "",
    phone: "",
    zipCode: "",
    address: "",
    addressDetail: "",
    memo: "",
  });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [testOrder, setTestOrder] = useState<{
    orderId: string;
    finalAmount: number;
  } | null>(null);
  const isNow = sp?.get("now") === "1";

  useEffect(() => {
    if (!ready) return;
    if (isNow) return setEntries(readMallBuyNow() ?? []);
    const pick = new Set((sp?.get("pick") ?? "").split(";").filter(Boolean));
    setEntries(
      cart.filter(
        (c) => !pick.size || pick.has(`${c.productId}|${c.optionLabel ?? ""}`),
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, isNow]);

  const pointRequested = Math.max(
    0,
    Math.floor(Number(pointInput.replace(/[^0-9]/g, "")) || 0),
  );
  const body = useMemo(
    () => JSON.stringify({ items: entries ?? [], pointRequested }),
    [entries, pointRequested],
  );
  useEffect(() => {
    if (!entries?.length) return;
    const t = setTimeout(() => {
      fetch("/api/mall/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      })
        .then((r) => r.json())
        .then((d) => (d.error ? setError(d.error) : setQuote(d)));
    }, 250);
    return () => clearTimeout(t);
  }, [body, entries]);

  if (!loggedIn)
    return (
      <Gate
        title="로그인하고 주문해 주세요"
        desc="장바구니는 그대로 남아 있어요."
      >
        <Link
          href="/mall/login?callbackUrl=/mall/cart"
          className="rounded-xl bg-[#0050c8] px-5 py-3 text-sm font-bold text-white"
        >
          로그인하기
        </Link>
      </Gate>
    );
  if (!isMember)
    return (
      <Gate
        title="K 브랜드몰 회원 등록이 필요해요"
        desc="셀러 코드나 초대 코드가 있으면 회원가로 주문할 수 있어요."
      >
        <Link
          href={`/mall/join?next=${encodeURIComponent("/mall/checkout" + (isNow ? "?now=1" : ""))}`}
          className="rounded-xl bg-[#0050c8] px-5 py-3 text-sm font-bold text-white"
        >
          회원 등록하기
        </Link>
      </Gate>
    );
  if (entries && !entries.length)
    return (
      <Gate title="주문할 상품이 없어요" desc="">
        <Link
          href="/mall/products"
          className="rounded-xl bg-[#0050c8] px-5 py-3 text-sm font-bold text-white"
        >
          상품 보러가기
        </Link>
      </Gate>
    );
  if (!quote)
    return (
      <div className="py-24 text-center text-sm text-gray-400">
        {error || "주문 금액을 계산하는 중…"}
      </div>
    );

  const balance = quote.member?.pointBalance ?? 0;
  const submit = async () => {
    setError("");
    if (!ship.name || !ship.phone || !ship.address)
      return setError("받는 분, 연락처, 주소를 입력해 주세요.");
    if (!agree) return setError("주문 내용 확인에 동의해 주세요.");
    if (quote.problems.length) return setError(quote.problems[0]);
    setBusy(true);
    try {
      const r = await fetch("/api/mall/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: entries,
          pointRequested: quote.pointUsed,
          address: {
            receiverName: ship.name,
            receiverPhone: ship.phone,
            zipCode: ship.zipCode,
            address1: ship.address,
            address2: ship.addressDetail,
            memo: ship.memo,
          },
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "주문에 실패했어요.");
      // 주문한 상품은 장바구니에서 뺀다
      if (isNow) clearMallBuyNow();
      else
        remove(
          (entries ?? []).map((e) => ({
            productId: e.productId,
            optionLabel: e.optionLabel,
          })),
        );
      if (d.status !== "PENDING")
        return router.replace(`/mall/my/orders/${d.orderId}?paid=1`);
      if (d.testPay)
        return setTestOrder({ orderId: d.orderId, finalAmount: d.finalAmount });
      window.location.href = d.payUrl;
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const testPay = async (ok: boolean) => {
    if (!testOrder) return;
    setBusy(true);
    const r = await fetch(`/api/mall/orders/${testOrder.orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: ok ? "test-pay" : "cancel",
        reason: "테스트 결제 취소",
      }),
    });
    setBusy(false);
    if (r.ok)
      router.replace(
        `/mall/my/orders/${testOrder.orderId}${ok ? "?paid=1" : ""}`,
      );
    else setError((await r.json()).error || "처리 실패");
  };

  return (
    <div className="mall-checkout-view md:grid md:grid-cols-[1fr_360px] md:gap-8">
      <div className="space-y-6">
        <section>
          <h2 className="mb-3 text-base font-bold">
            주문 상품 {quote.lines.length}개
          </h2>
          <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-100">
            {quote.lines.map((l) => (
              <li
                key={`${l.productId}|${l.optionLabel}`}
                className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate text-gray-900">{l.name}</p>
                  <p className="text-xs text-gray-500">
                    {l.optionLabel ? `${l.optionLabel} · ` : ""}
                    {l.quantity}개
                  </p>
                </div>
                <div className="text-right">
                  {l.unitPrice < l.unitListPrice && (
                    <p className="text-[11px] text-gray-400 line-through">
                      {won(l.unitListPrice * l.quantity)}
                    </p>
                  )}
                  <p className="font-semibold">{won(l.lineAmount)}</p>
                </div>
              </li>
            ))}
          </ul>
          {quote.problems.length > 0 && (
            <p className="mt-2 text-sm font-semibold text-[#c2185b]">
              {quote.problems.join(" · ")}
            </p>
          )}
        </section>
        <section>
          <h2 className="mb-3 text-base font-bold">배송지</h2>
          <ShippingForm value={ship} onChange={setShip} />
        </section>
        {/* 포인트가 있는 회원만 포인트 사용 칸 (크루는 할인만, 2026-11-25) */}
        {(balance > 0 || quote.pointUsed > 0) && (
        <section>
          <h2 className="mb-3 text-base font-bold">포인트</h2>
          <div className="flex gap-2">
            <input
              inputMode="numeric"
              value={pointInput}
              onChange={(e) =>
                setPointInput(e.target.value.replace(/[^0-9]/g, ""))
              }
              placeholder="0"
              className="h-11 flex-1 rounded-xl border border-gray-200 px-3 text-right text-sm outline-none focus:border-[#0050c8]"
              disabled={balance <= 0}
            />
            <button
              onClick={() => setPointInput(String(Math.max(0, balance)))}
              disabled={balance <= 0}
              className="h-11 rounded-xl border border-gray-200 px-4 text-sm font-semibold text-gray-700 disabled:opacity-40"
            >
              모두 사용
            </button>
          </div>
          <p className="mt-1.5 text-xs text-gray-500">
            사용 가능 {Math.max(0, balance).toLocaleString()}P · 1P = 1원,
            K 브랜드몰에서만 쓸 수 있어요
          </p>
        </section>
        )}
      </div>
      <aside className="mt-6 md:mt-0">
        <div className="rounded-2xl bg-gray-50 p-5 md:sticky md:top-32">
          <h2 className="mb-3 text-base font-bold">결제 금액</h2>
          <Row label="상품 정상가" value={won(quote.listAmount)} />
          {quote.discountAmount > 0 && (
            <Row
              label={`회원 할인 (${quote.discountRate}%)`}
              value={`-${won(quote.discountAmount)}`}
              accent
            />
          )}
          <Row
            label="배송비"
            value={quote.shippingFee ? won(quote.shippingFee) : "무료"}
          />
          {quote.pointUsed > 0 && (
            <Row
              label="포인트 사용"
              value={`-${quote.pointUsed.toLocaleString()}P`}
              accent
            />
          )}
          <div className="mt-3 flex items-center justify-between border-t border-gray-200 pt-3">
            <span className="text-sm font-semibold">최종 결제</span>
            <span className="text-2xl font-bold text-[#0050c8]">
              {won(quote.finalAmount)}
            </span>
          </div>
          <label className="mt-4 flex items-start gap-2 text-xs text-gray-600">
            <input
              type="checkbox"
              checked={agree}
              onChange={(e) => setAgree(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#0050c8]"
            />
            주문 상품과 결제 금액을 확인했으며, 배송·반품은 본사(IZ:BEAU)가
            진행하는 데 동의합니다.
          </label>
          {error && (
            <p className="mt-3 text-sm font-semibold text-[#c2185b]">{error}</p>
          )}
          <button
            onClick={submit}
            disabled={busy || demo}
            className="mt-4 h-12 w-full rounded-xl bg-[#0050c8] text-sm font-bold text-white disabled:bg-gray-300"
          >
            {demo
              ? "미리보기에서는 주문할 수 없어요"
              : busy
                ? "처리 중…"
                : quote.finalAmount > 0
                  ? `${won(quote.finalAmount)} 결제하기`
                  : "포인트로 주문하기"}
          </button>
        </div>
      </aside>
      {testOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center">
            <p className="text-xs font-bold text-[#c2185b]">
              개발 서버 테스트 결제
            </p>
            <p className="mt-2 text-lg font-bold">
              {won(testOrder.finalAmount)}
            </p>
            <p className="mt-1 text-sm text-gray-500">
              실제 카드 결제 없이 결과만 처리해요.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                onClick={() => testPay(false)}
                disabled={busy}
                className="h-11 rounded-xl border border-gray-200 text-sm font-semibold"
              >
                결제 실패
              </button>
              <button
                onClick={() => testPay(true)}
                disabled={busy}
                className="h-11 rounded-xl bg-[#0050c8] text-sm font-bold text-white"
              >
                결제 성공
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Gate({
  title,
  desc,
  children,
}: {
  title: string;
  desc: string;
  children: React.ReactNode;
}) {
  return (
    <div className="py-20 text-center">
      <p className="text-lg font-bold text-gray-900">{title}</p>
      {desc && <p className="mt-1.5 text-sm text-gray-500">{desc}</p>}
      <div className="mt-6">{children}</div>
    </div>
  );
}

function Row({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="mb-2 flex items-center justify-between text-sm">
      <span className="text-gray-600">{label}</span>
      <span
        className={accent ? "font-semibold text-[#c2185b]" : "text-gray-900"}
      >
        {value}
      </span>
    </div>
  );
}
