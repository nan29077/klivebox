import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { MALL_CTX_COOKIE } from "@/lib/mallContext";
import { isInfluencerOnly } from "@/lib/kliveboxGuard";
import { auth } from "@/lib/auth";
import SellerMallCodes from "@/components/mall/SellerMallCodes";
import SellerMallGuide from "@/components/mall/SellerMallGuide";
import SellerMallInvite from "@/components/mall/SellerMallInvite";
import SellerMallMembers from "@/components/mall/SellerMallMembers";
import SellerRequestCard from "@/components/account/SellerRequestCard";
import { CREW_LABEL, MALL_NAME, SELLER_NO_APPROVAL, SELLER_SERVICE_NAME } from "@/lib/accountLabels";
import CaptainDashboard from "@/components/mall/CaptainDashboard";
import { mallDemo, mallReady } from "@/lib/mall/server";
import { sellerEffectiveRates } from "@/lib/mall/core";
import { prisma } from "@/lib/prisma";
import MallMyInfoCard, { type MallMyInfo } from "@/components/account/MallMyInfoCard";
import { getMallAccount } from "@/lib/mall/accounts";
import { payoutMap } from "@/lib/mall/network";

export type SellerMallSection = "summary" | "crews" | "sales" | "products" | "settle" | "codes" | "info";

/**
 * 셀러 대시보드(몰) 화면 — /seller/mall 과 /seller/mall/crews 등 메뉴별 주소가 함께 쓴다 (2026-11-24)
 * 몰(K 브랜드몰)에서 로그인한 셀러는 왼쪽 메뉴로 이동하고(위 탭 없음), 본 사이트에서 들어오면 위 탭으로 바꾼다.
 */
export default async function SellerMallScreen({ section = "summary" }: { section?: SellerMallSection }) {
  const session = await auth();
  if (!session) redirect("/auth/login");
  if ((session.user as any).role !== "SELLER") redirect("/");
  const ready = (await mallReady()) || (await mallDemo());
  // 이용 방법 안내에 보여 줄 이 셀러의 실제 할인율·적립률(못 읽으면 숫자 없이 안내)
  let rates: { discountRate: number; commissionRate: number; selfDiscountRate: number } | null = null;
  try {
    const sp = await prisma.sellerProfile.findUnique({ where: { userId: (session.user as any).id }, select: { id: true } });
    if (sp && (await mallReady())) rates = await sellerEffectiveRates(prisma, sp.id);
  } catch {
    rates = null;
  }
  // 내 소속·적립률·정산 계좌 (2026-11-23) — 못 읽으면 카드를 숨긴다
  let info: MallMyInfo | null = null;
  try {
    const uid = (session.user as any).id as string;
    const acc = await getMallAccount(prisma, uid);
    // 몰 계정이 아직 없는 라이브 셀러도 적립률·계좌는 볼 수 있어야 한다.
    {
      const par = acc?.parentUserId ? await prisma.user.findUnique({ where: { id: acc.parentUserId }, select: { name: true, role: true } }) : null;
      const pay = (await payoutMap(prisma, [uid])).get(uid) ?? null;
      info = {
        kindLabel: !SELLER_NO_APPROVAL && acc?.type === "INFLUENCER" && !acc.kliveboxEnabled ? "셀러(K 브랜드몰 전용 · K 라이브 박스 승인 전)" : "셀러",
        parent: par && (par.role === "NODE" || par.role === "MIDDLE_ADMIN") ? { name: par.name ?? "", type: par.role === "NODE" ? "DISTRIBUTOR" : "PARTNER" } : null,
        commissionRate: rates?.commissionRate ?? null,
        discountRate: rates?.discountRate ?? null,
        payout: pay ? { bankName: pay.bankName, accountMasked: pay.accountMasked } : null,
      };
    }
  } catch {
    info = null;
  }
  // 몰에서 로그인했으면(또는 몰 전용 셀러면) 왼쪽 메뉴가 탭을 대신한다 — 관리 화면 레이아웃과 같은 기준
  const ctx = (await cookies()).get(MALL_CTX_COOKIE)?.value;
  const sideMenu = ctx === "1" || (ctx !== "0" && (await isInfluencerOnly((session.user as any).id).catch(() => false)));
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-gray-900">셀러 대시보드 · {MALL_NAME}</h1>
          <p className="mt-0.5 text-sm text-gray-600">내 쿠폰·코드로 들어온 회원은 {MALL_NAME}에서 회원가로 쇼핑하고, 나는 {CREW_LABEL} 구매 수익을 받아요.</p>
        </div>
        <SellerMallGuide mallName={MALL_NAME} rates={rates} />
      </div>
      <CaptainDashboard
        ready={ready}
        initialTab={section}
        sideMenu={sideMenu}
        members={
          <div id="members" className="scroll-mt-20">
            <SellerMallMembers ready={ready} />
          </div>
        }
        codes={
          <>
            <div id="coupon-studio" className="scroll-mt-20">
              <SellerMallCodes ready={ready} />
            </div>
            <SellerMallInvite ready={ready} />
          </>
        }
        info={
          <>
            {/* 셀러 본인 구매 주문·배송·포인트·문의 (2026-11-25) */}
            <a href="/mall/my?tab=orders" className="flex items-center justify-between rounded-2xl border border-gray-100 bg-white p-5 hover:border-gray-200" data-testid="seller-my-purchases">
              <span>
                <b className="block text-sm text-gray-900">내 구매·문의</b>
                <span className="mt-0.5 block text-xs text-gray-600">{MALL_NAME}에서 셀러 구매가로 산 주문·배송·포인트와 고객센터 문의를 봐요.</span>
              </span>
              <span className="ml-3 shrink-0 whitespace-nowrap text-sm font-semibold text-gray-500">보기 ›</span>
            </a>
            {info ? <MallMyInfoCard info={info} /> : <p className="rounded-2xl border border-gray-100 bg-white p-5 text-sm text-gray-500">내 정보를 아직 불러올 수 없어요.</p>}
            {/* 2026-11-24 셀러 통합: 셀러 신청 단계 없음 */}
            {!SELLER_NO_APPROVAL && (
              <div id="seller-request" className="scroll-mt-20">
                <SellerRequestCard serviceName={SELLER_SERVICE_NAME} />
              </div>
            )}
          </>
        }
      />
    </div>
  );
}
