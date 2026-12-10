import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import QuickProductManager from "@/components/shared/QuickProductManager";
import QuickProductGuide from "@/components/shared/QuickProductGuide";
import { loadQuickProductFans } from "@/lib/quickProductFans";
import { normalizeProductInputMode } from "@/lib/quickProduct";
import { PageHeader } from "@/components/ui/PageHeader";

export const dynamic = "force-dynamic";

/**
 * 간편 상품 설정 (전체 페이지). (내부 이름: QuickProduct / 주문서 상품)
 *
 * 평소에는 주문 관리에서 팝업(PC) · 바텀시트(모바일)로 연다.
 * 이 페이지는 주소를 직접 열었을 때를 위해 남겨 둔다.
 *
 * 예전에 두 가지가 불편했다.
 *   · 폭이 max-w-3xl(768px) 로 묶여 있어 넓은 PC 화면에서 왼쪽에 치우쳐 보였다.
 *   · 돌아갈 버튼이 없어 브라우저 뒤로가기를 써야 했다(진입점이 주문 관리 하나뿐인데도).
 * 둘 다 고쳤고, 안내문·상품 관리는 팝업과 같은 부품을 쓴다.
 */
export default async function SellerQuickProductsPage() {
  const session = await auth();
  if (session?.user?.role !== "SELLER") redirect("/");

  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session!.user!.id },
    select: { id: true, productInputMode: true },
  });
  if (!seller) redirect("/");

  const fans = await loadQuickProductFans(seller.id);
  const initialMode = normalizeProductInputMode(seller.productInputMode);

  return (
    <div className="max-w-5xl">
      {/* 돌아갈 곳 — 이 화면은 주문 관리에서 들어온다 */}
      <Link
        href="/seller/orders"
        className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-gray-500 hover:text-gray-900 transition-colors"
      >
        <ArrowLeft size={15} strokeWidth={2} /> 주문 관리로 돌아가기
      </Link>

      <PageHeader
        className="mt-3 mb-4"
        title="간편 상품 설정"
        description="구매자 주문서에 상품을 어떻게 남길지 고르고, 필요하면 간편 상품을 미리 등록해 둡니다."
      />

      <div>
        <QuickProductGuide />
      </div>

      <div className="mt-5">
        <QuickProductManager fans={fans} initialMode={initialMode} />
      </div>
    </div>
  );
}
