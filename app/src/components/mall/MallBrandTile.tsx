// 브랜드 셀렉션 카드(목록·브랜드 상세의 '다른 브랜드'에서 함께 사용)
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { memberPrice, won } from "@/lib/mall/format";
import type { MallBrandSummaryView } from "@/lib/mall/brand-types";

export default function MallBrandTile({ b, rate }: { b: MallBrandSummaryView; rate: number }) {
  const [main, ...rest] = b.campaign ? [b.campaign] : b.thumbnails;
  return (
    <Link href={"/mall/brands/" + b.slug} className="mcl-brand-tile">
      <div className={"mcl-brand-visual" + (b.campaign ? " campaign" : "") + (rest.length ? " collage" : "")}>
        {main ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={main} alt={b.name + (b.campaign ? " 브랜드 연출 이미지" : " 대표 상품")} loading="lazy" />
        ) : (
          <span className="mcl-brand-initial">{b.name.charAt(0)}</span>
        )}
        {rest.length > 0 && (
          <div className="mcl-brand-mini">
            {rest.slice(0, 2).map((t) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={t} src={t} alt="" loading="lazy" />
            ))}
          </div>
        )}
      </div>
      <div className="mcl-brand-info">
        <strong>{b.name}</strong>
        <span className="mcl-brand-meta">
          상품 {b.productCount}개 ·{" "}
          {rate > 0 ? (
            <>
              회원가 <b>{won(memberPrice(b.minPrice, rate))}</b>부터
            </>
          ) : (
            <>{won(b.minPrice)}부터</>
          )}
        </span>
        <span className="mcl-brand-go">
          브랜드관 가기 <ChevronRight />
        </span>
      </div>
    </Link>
  );
}
