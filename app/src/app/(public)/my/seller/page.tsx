import { webHref } from "@/lib/webLink";
import BackLink from "@/components/shared/BackLink";
import { Icon } from "@/components/shared/Icon";
import { redirect } from "next/navigation";
import Link from "next/link";
import { liveRoomPath } from "@/lib/live/share";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getShopAwareLoginPath } from "@/lib/shopLoginRedirect";
import {} from "lucide-react";
import SafeImage from "@/components/shared/SafeImage";
import PickSellerButton from "@/components/shared/PickSellerButton";
import { getMySubscription } from "@/lib/subscription";
import { MALL_NAME } from "@/lib/accountLabels";
import { pickSellerAvatar } from "@/lib/defaults";
import { isSellerLive, sellerProfileImage } from "@/lib/sellerLive";
import LiveStatusPoller from "@/components/shared/LiveStatusPoller";
import LiveBadge, {
  LIVE_RING_CLASS,
  OnAirBadge,
} from "@/components/shared/LiveBadge";

export const dynamic = "force-dynamic";

// "구독·알림 셀러" (2026-11-23 PICK → 구독 1명 + 알림 여러 명). 모든 로그인 사용자가 볼 수 있다.
export default async function MySellerPage() {
  const session = await auth();
  if (!session?.user) redirect(getShopAwareLoginPath());

  const profile = await prisma.buyerProfile.findUnique({
    where: { userId: session.user!.id },
    include: {
      primarySeller: {
        include: {
          user: { select: { name: true, avatar: true } },
          liveStreams: {
            where: { status: "LIVE" },
            take: 1,
            select: { id: true, shareCode: true },
          },
          _count: {
            select: { shopProducts: true, fans: true },
          },
        },
      },
      follows: {
        include: {
          seller: {
            include: {
              user: { select: { name: true, avatar: true } },
              liveStreams: {
                where: { status: "LIVE" },
                take: 1,
                select: { id: true, shareCode: true },
              },
              _count: {
                select: { shopProducts: true, fans: true },
              },
            },
          },
        },
      },
    },
  });

  // 내 구독 셀러(=폐쇄몰 캡틴) — 목록 맨 위
  const mine = await getMySubscription(prisma, session.user!.id).catch(() => null);
  const subscribedSeller = mine
    ? await prisma.sellerProfile.findUnique({
        where: { id: mine.sellerId },
        include: {
          user: { select: { name: true, avatar: true } },
          liveStreams: { where: { status: "LIVE" }, take: 1, select: { id: true, shareCode: true } },
          _count: { select: { shopProducts: true, fans: true } },
        },
      })
    : null;
  const ymd = (d: Date) => `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;

  const allSellers = [
    ...(subscribedSeller ? [subscribedSeller] : []),
    ...(profile?.primarySeller ? [profile.primarySeller] : []),
    ...(profile?.follows?.map((f) => f.seller) || []),
  ];

  // Remove duplicates
  const uniqueSellers = allSellers.filter(
    (seller, idx, self) => self.findIndex((s) => s.id === seller.id) === idx,
  );

  return (
    <div className="animate-fade-in pb-4">
      <div className="sticky top-12 z-30 bg-white border-b border-gray-100 px-4 py-3">
        <div className="flex items-center gap-3">
          <BackLink fallback="/my" className="text-gray-500 hover:text-gray-900">
            <Icon
              name="ArrowRight"
              size={20}
              strokeWidth={1.5}
              className="rotate-180"
            />
          </BackLink>
          <h1 className="text-base font-bold text-gray-900">
            구독·알림 셀러
          </h1>
          {uniqueSellers.length > 0 && (
            <span className="text-xs text-brand-600 font-bold bg-brand-50 px-2 py-0.5 rounded-full">
              {uniqueSellers.length}
            </span>
          )}
        </div>
      </div>

      <div className="px-4 pt-4">
        {subscribedSeller && mine ? (
          <div className="mb-3 rounded-xl border border-brand-100 bg-brand-50 px-4 py-3" data-testid="my-subscription">
            <p className="text-[11px] font-semibold text-brand-700">내 구독 셀러 · {MALL_NAME} 쇼핑 적립</p>
            <p className="mt-0.5 text-sm font-bold text-gray-900">{subscribedSeller.shopName}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-gray-600">
              {mine.canChangeAt.getTime() > Date.now()
                ? `구독 셀러는 30일에 한 번 바꿀 수 있어요. ${ymd(mine.canChangeAt)}부터 다른 셀러를 구독하면 바뀌어요.`
                : "다른 셀러를 구독하면 구독 셀러가 바뀌어요(다음 주문부터 적용)."}
            </p>
            {mine.canChangeAt.getTime() <= Date.now() && (
              <Link href="/my/seller/change?return=%2Fmy%2Fseller" className="mt-2 inline-block text-[12px] font-semibold text-brand-700 underline" data-testid="my-seller-change">메인 셀러 바꾸기</Link>
            )}
          </div>
        ) : (
          <div className="mb-3 rounded-xl border border-gray-100 bg-gray-50 px-4 py-3 text-[12px] leading-relaxed text-gray-600">
            아직 구독한 셀러가 없어요. 셀러를 구독하면 그 셀러가 {MALL_NAME} 쇼핑의 내 셀러가 돼요. 구독(메인 셀러)은 한 셀러만, 알림(라이브 시작 알림)은 여러 셀러를 켤 수 있어요.
          </div>
        )}
        {uniqueSellers.length === 0 ? (
          <div className="text-center py-20 text-gray-400">
            <Icon
              name="Wishlist"
              size={48}
              strokeWidth={1.5}
              className="mx-auto mb-3 opacity-30"
            />
            <p className="text-sm font-medium text-gray-500">
              아직 구독·알림 설정한 라이브 셀러가 없어요
            </p>
            <p className="text-xs text-gray-400 mt-1">
              좋아하는 라이브 셀러를 구독하고 라이브 알림을 받아보세요!
            </p>
            <p className="text-[11px] text-gray-400 mt-3">
              라이브 셀러 메뉴나 셀러샵에서 구독·알림을 설정할 수 있어요
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {uniqueSellers.map((seller) => {
              const live = isSellerLive(seller);
              return (
                <div
                  key={seller.id}
                  className="bg-white rounded-xl border border-gray-100 overflow-hidden"
                >
                  <Link
                    href={
                      live && seller.liveStreams[0]?.shareCode
                        ? liveRoomPath(seller.id, "channel")
                        : `/shop/${seller.slug}`
                    }
                    className="flex items-center gap-3 p-4 hover:bg-gray-50 transition-colors"
                  >
                    <div className="relative flex-shrink-0">
                      <div
                        className={`w-14 h-14 rounded-full overflow-hidden bg-gray-100 ${live ? LIVE_RING_CLASS : "ring-2 ring-gray-100"}`}
                      >
                        <SafeImage
                          src={sellerProfileImage(seller)}
                          placeholder={pickSellerAvatar(seller.id)}
                          alt={seller.shopName}
                          width={56}
                          height={56}
                          fallbackText={seller.shopName.charAt(0)}
                        />
                      </div>
                      {live && (
                        <LiveBadge className="absolute -bottom-1 left-1/2 -translate-x-1/2" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-bold text-gray-900 truncate">
                          {seller.shopName}
                        </p>
                        {live && <OnAirBadge className="w-8 h-8" />}
                      </div>
                      {seller.mood && (
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          {seller.mood}
                        </p>
                      )}
                      <div className="flex items-center gap-3 mt-1 text-[11px] text-gray-400">
                        <span className="flex items-center gap-0.5">
                          <Icon name="Users" size={10} /> {seller._count.fans}명
                        </span>
                      </div>
                    </div>
                  </Link>
                  <div className="px-4 pb-3 space-y-2">
                    <PickSellerButton
                      sellerId={seller.id}
                      sellerName={seller.shopName}
                      variant="large"
                    />
                    {live &&
                      (seller.liveStreams[0]?.shareCode ? (
                        <Link
                          href={liveRoomPath(seller.id, "channel")}
                          className="w-full flex items-center justify-center gap-1.5 bg-black text-white text-sm font-bold py-2.5 rounded-xl hover:bg-gray-900"
                        >
                          라이브 바로가기
                        </Link>
                      ) : webHref(seller.liveLink) ? (
                        <a
                          href={webHref(seller.liveLink)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full flex items-center justify-center gap-1.5 bg-black text-white text-sm font-bold py-2.5 rounded-xl hover:bg-gray-900"
                        >
                          라이브 바로가기
                        </a>
                      ) : null)}
                    <Link
                      href={`/shop/${seller.slug}`}
                      className="w-full inline-flex items-center justify-center gap-1.5 bg-gray-100 text-gray-700 text-xs font-medium py-2 rounded-lg hover:bg-gray-200 transition-colors"
                    >
                      라이브 셀러샵 바로가기
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <LiveStatusPoller />
    </div>
  );
}
