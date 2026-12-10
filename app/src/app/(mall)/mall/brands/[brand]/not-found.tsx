import Link from "next/link";
import { Store } from "lucide-react";

export default function MallBrandNotFound() {
  return (
    <div className="mall-container" style={{ paddingBlock: "48px 72px" }}>
      <div className="mall-empty">
        <Store />
        <h2>브랜드를 찾을 수 없어요</h2>
        <p>판매 중인 상품이 없거나 주소가 바뀐 브랜드예요.</p>
        <Link href="/mall/brands" className="mall-btn">
          전체 브랜드 보기
        </Link>
      </div>
    </div>
  );
}
