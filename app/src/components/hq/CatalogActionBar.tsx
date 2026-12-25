import Link from "next/link";
import ProductActionBar from "@/components/shared/ProductActionBar";

/**
 * 브랜드 상품(샵) 상세 하단 버튼 — 보는 사람에 따라 다르게.
 * · 비로그인: 셀러로 가입 / 로그인
 * · 셀러: 내 샵에 담기(상품 신청 화면에서 이 상품을 바로 찾아 줌) — 이미 담은 상품이면 내 샵 상품 관리
 * · 구매자: 구매 버튼 없음 — 셀러의 샵·라이브에서 구매 안내
 * · 브랜드·미들·총판·최고관리자: 각자 관리 화면으로
 * 셀러샵(?ref)·라이브에서 들어온 기존 구매 흐름에는 이 바가 나오지 않는다.
 */
export default function CatalogActionBar({
  productId,
  productName,
  role,
  inMyShop,
}: {
  productId: string;
  productName: string;
  role: string | null;
  inMyShop: boolean;
}) {
  // 주요 버튼: K 라이브 박스 톤의 연한 파랑 바탕 + 진한 파랑 글씨 (2026-11-25)
  // K 라이브 박스 틀(.hq-site) 안에서는 링크 글자색이 '물려받기'로 덮이므로 색은 style 로 고정한다.
  const primary =
    "flex-1 inline-flex items-center justify-center rounded-xl px-4 py-3.5 text-[15px] font-bold transition-colors hover:brightness-[0.97]";
  const primaryStyle = { backgroundColor: "#dfeaff", color: "#0a3d91", boxShadow: "inset 0 0 0 1px #bcd3f7" };
  const secondary =
    "flex-1 inline-flex items-center justify-center rounded-xl border border-gray-300 bg-white px-4 py-3.5 text-[15px] font-bold text-gray-900 hover:bg-gray-50 transition-colors";
  const secondaryStyle = { color: "#1f2937" };
  const dashboards: Record<string, { href: string; label: string }> = {
    SUPER_ADMIN: { href: "/admin/products", label: "상품 관리에서 보기" },
    BRAND_ADMIN: { href: "/brand/products", label: "브랜드 상품 관리" },
    MIDDLE_ADMIN: { href: "/middle/products", label: "상품 관리" },
    NODE: { href: "/node/products", label: "상품 관리" },
  };
  let content: React.ReactNode;
  if (!role) {
    content = (
      <>
        <Link href={`/auth/login?callbackUrl=${encodeURIComponent(`/products/${productId}`)}`} className={secondary} style={secondaryStyle}>
          로그인
        </Link>
        <Link href="/partners/seller" className={primary} style={primaryStyle}>
          셀러로 가입
        </Link>
      </>
    );
  } else if (role === "SELLER") {
    content = inMyShop ? (
      <Link href="/seller/products" className={primary} style={primaryStyle}>
        내 샵에 담긴 상품이에요 · 상품 관리
      </Link>
    ) : (
      <Link href={`/seller/products?tab=request&q=${encodeURIComponent(productName.slice(0, 40))}`} className={primary} style={primaryStyle}>
        내 샵에 담기
      </Link>
    );
  } else if (dashboards[role]) {
    content = (
      <Link href={dashboards[role].href} className={secondary} style={secondaryStyle}>
        {dashboards[role].label}
      </Link>
    );
  } else {
    content = (
      <p className="flex-1 rounded-xl bg-gray-50 px-4 py-3 text-center text-[13px] leading-relaxed text-gray-600">
        이 상품은 셀러의 샵이나 라이브에서 구매할 수 있어요.
      </p>
    );
  }
  return (
    <ProductActionBar catalog className="fixed bottom-0 left-1/2 z-40 w-full max-w-[800px] -translate-x-1/2 border-t border-gray-100 bg-white/95 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+12px)] backdrop-blur">
      <div className="flex gap-2">{content}</div>
    </ProductActionBar>
  );
}
