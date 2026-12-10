import Link from "next/link";
import { SearchX } from "lucide-react";
import { MALL_NAME } from "@/lib/accountLabels";

// K 브랜드몰(몰) '없는 페이지' (2026-11-27) — 몰 화면 톤 그대로. 상태 코드는 그대로 404.
export default function MallNotFound() {
  return (
    <div className="mall-container" style={{ paddingBlock: "48px 72px" }} data-testid="mall-not-found">
      <div className="mall-empty">
        <SearchX />
        <h2>찾는 페이지가 없어요</h2>
        <p>주소가 바뀌었거나 없어진 페이지예요.</p>
        <Link href="/mall" className="mall-btn">
          {MALL_NAME} 홈으로
        </Link>
      </div>
    </div>
  );
}
