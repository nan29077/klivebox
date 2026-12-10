"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Heart, LockKeyhole, ShoppingBag } from "lucide-react";
import { addToMallCart } from "@/lib/mall/cart";
import { mallBuyGate, useMallViewer } from "./MallViewerContext";
import { memberPrice } from "@/lib/mall/format";
import type { MallProductView } from "@/lib/mall/types";
import MarketPriceLine from "./MarketPriceLine";
const KEY = "klivebox-mall-saved",
  EVENT = "mall-saved-change";
function readSaved(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
export default function ProductCard({
  p,
  rate,
  rank,
}: {
  p: MallProductView;
  rate: number;
  rank?: number;
}) {
  const [saved, setSaved] = useState(false),
    [toast, setToast] = useState("");
  const router = useRouter();
  const viewer = useMallViewer();
  useEffect(() => {
    const sync = () => setSaved(readSaved().includes(p.id));
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [p.id]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2300);
    return () => clearTimeout(t);
  }, [toast]);
  const toggle = () => {
    const list = readSaved();
    const exists = list.includes(p.id);
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify(
          exists ? list.filter((x) => x !== p.id) : [...list, p.id],
        ),
      );
      window.dispatchEvent(new Event(EVENT));
      setToast(
        exists
          ? "관심 상품에서 해제했어요"
          : "이 기기에 관심 상품으로 저장했어요",
      );
    } catch {
      setToast("이 기기에 저장할 수 없어요");
    }
  };
  const quick = () => {
    if (p.soldOut) return;
    // 비로그인·코드 미등록 회원은 담을 수 없다 → 로그인·코드 등록 안내
    if (!viewer.canBuy) {
      const g = mallBuyGate(viewer, "/mall/products/" + p.id);
      setToast(g.message);
      setTimeout(() => router.push(g.href), 1200);
      return;
    }
    if (p.options.length) {
      router.push("/mall/products/" + p.id);
      return;
    }
    addToMallCart({ productId: p.id, optionLabel: null, quantity: 1 });
    setToast("장바구니에 담았어요");
  };
  return (
    <article className="mall-product">
      <div className="mall-product-visual">
        {rank && (
          <span className="mall-product-rank">
            {String(rank).padStart(2, "0")}
          </span>
        )}
        <Link
          href={"/mall/products/" + p.id}
          className="mall-product-image"
          aria-label={p.name}
        >
          {p.thumbnail ? (
            <img
              src={p.thumbnail}
              alt={p.name}
              loading="lazy"
              width={560}
              height={560}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-gray-500">
              이미지 준비 중
            </div>
          )}
          {p.soldOut && <span className="mall-product-sold">SOLD OUT</span>}
        </Link>
        <button
          type="button"
          className="mall-product-save"
          onClick={toggle}
          aria-label={p.name + (saved ? " 관심 해제" : " 관심 저장")}
          aria-pressed={saved}
        >
          <Heart />
        </button>
        {!p.soldOut && (
          <button
            type="button"
            className="mall-product-quick"
            onClick={quick}
            aria-label={
              p.name + (p.options.length ? " 옵션 선택" : " 장바구니 담기")
            }
          >
            <ShoppingBag />
          </button>
        )}
        {toast && (
          <p className="mall-product-toast" role="status">
            {toast}
          </p>
        )}
      </div>
      <Link className="mall-product-info" href={"/mall/products/" + p.id}>
        <p className="mall-product-brand">{p.brandName}</p>
        <h3 className="mall-product-name">{p.name}</h3>
        <div className="mall-product-prices">
          {rate > 0 && <del>{p.listPrice.toLocaleString("ko-KR")}원</del>}
          <p>
            {rate > 0 && <span className="mall-product-discount">{rate}%</span>}
            <strong className="mall-product-price">
              {memberPrice(p.listPrice, rate).toLocaleString("ko-KR")}
              <small>원</small>
            </strong>
          </p>
          <MarketPriceLine market={p.market} />
        </div>
      </Link>
      {rate > 0 ? (
        <p className="mall-product-member">
          <LockKeyhole />
          크루 회원가 적용
        </p>
      ) : (
        <Link href="/mall/join" className="mall-product-member">
          <LockKeyhole />
          코드 등록 후 회원가 확인
        </Link>
      )}
      <span className="mall-product-tag">
        {p.preview ? "브랜드 셀렉션" : "크루 전용"}
      </span>
    </article>
  );
}
