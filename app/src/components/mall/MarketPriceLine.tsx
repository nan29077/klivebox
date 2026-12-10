// 쿠팡·네이버 최저가 표시 (2026-11-23) — 상품가 기준(배송비 제외), 조회 날짜 함께. 고객 화면에 항상 보여 준다.
// card: 상품 카드(링크 안에 들어가므로 a 태그 없이) / detail: 상품 상세(쇼핑몰 링크 + 우리 가격과 비교)
import type { MallMarketView } from "@/lib/mall/types";
import "./mall-market.css";

const won = (n: number) => n.toLocaleString("ko-KR") + "원";
const md = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getMonth() + 1}.${d.getDate()}`;
};

export default function MarketPriceLine({ market, price, variant = "card" }: { market?: MallMarketView | null; price?: number; variant?: "card" | "detail" }) {
  if (!market || (!market.coupang && !market.naver)) return null;
  const rows = [
    market.coupang ? { key: "coupang", label: "쿠팡", side: market.coupang } : null,
    market.naver ? { key: "naver", label: "네이버", side: market.naver } : null,
  ].filter(Boolean) as { key: string; label: string; side: NonNullable<MallMarketView["coupang"]> }[];
  const lastAt = rows.map((r) => r.side.checkedAt).filter(Boolean).sort().pop() ?? null;
  const save = price && market.lowest && price < market.lowest ? Math.floor(((market.lowest - price) / market.lowest) * 100) : 0;

  if (variant === "card")
    return (
      <span className="mall-market mall-market-card" data-testid="market-card">
        {market.sample && <em className="mall-market-sample" data-testid="market-sample">예시 최저가</em>}
        {rows.map((r) => (
          <span key={r.key} className={`mall-market-row is-${r.key}`}>
            <i aria-hidden />
            {r.label} 최저 <b>{won(r.side.price)}</b>
          </span>
        ))}
      </span>
    );

  return (
    <div className="mall-market mall-market-detail" data-testid="market-detail">
      <p className="mall-market-head">
        다른 쇼핑몰 최저가
        {market.sample && <em className="mall-market-sample" data-testid="market-sample">예시</em>}
        {lastAt ? <small>{md(lastAt)} 조회 · 상품가 기준(배송비 제외)</small> : <small>상품가 기준(배송비 제외)</small>}
      </p>
      <ul>
        {rows.map((r) => (
          <li key={r.key} className={`is-${r.key}`}>
            <span className="mall-market-name">
              <i aria-hidden />
              {r.label} 최저가
            </span>
            {r.side.url ? (
              <a href={r.side.url} target="_blank" rel="noopener noreferrer nofollow">
                {won(r.side.price)}
              </a>
            ) : (
              <b>{won(r.side.price)}</b>
            )}
          </li>
        ))}
      </ul>
      {save > 0 && (
        <p className="mall-market-save" data-testid="market-save">
          지금 가격이 최저가보다 <b>{save}%</b> 저렴해요
        </p>
      )}
    </div>
  );
}
