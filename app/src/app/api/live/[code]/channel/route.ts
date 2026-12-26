import { readRoomEffect } from "@/lib/live/roomEffectServer";
import { NextRequest, NextResponse } from "next/server";
import { canViewOriginalVod } from "@/lib/vodAccess";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sellerProfileImage } from "@/lib/sellerLive";
import { ROOM_CHANNEL_PREFIX } from "@/lib/live/share";
import { readRoomTitle, resolveLiveRoom } from "@/lib/live/room";
import { readPreviewSellerDesign } from "@/lib/hq/seller-preview-design";
import { countLiveViewers } from "@/lib/liveViewers";
import { viewerLivePrices } from "@/lib/live/priceServer";
import { liveViewSaleStates } from "@/lib/productAccess";
import { channelLiveInfo } from "@/lib/liveChannel";
import { recordRoomVisitor } from "@/lib/live/roomVisitors";

const channelSeller = {
  id: true,
  shopName: true,
  shopLogo: true,
  user: { select: { avatar: true, phone: true } },
  shopDescription: true,
  slug: true,
  totalFans: true,
  businessType: true,
  representativeName: true,
  businessRegistrationNo: true,
  telecomSalesLicenseNo: true,
  ivsPlaybackUrl: true,
  businessAddress: true,
  businessCategory: true,
  csHours: true,
  _count: { select: { followers: true, liveStreams: true } },
} as const;

// 첫 방송 전에도 동일한 채널 정보를 제공하되, 예정 방송의 가격·쿠폰·송출 정보는 공개하지 않는다.
async function standbyChannel(roomId: string) {
  const room = await resolveLiveRoom(roomId);
  if (!room || room.code) return null;
  const seller = await prisma.sellerProfile.findUnique({ where: { id: roomId }, select: channelSeller });
  if (!seller) return null;
  const next = await prisma.liveStream.findFirst({
    where: { sellerId: roomId, status: "SCHEDULED" },
    select: { id: true }, orderBy: [{ scheduledAt: "asc" }, { createdAt: "desc" }],
  });
  return {
    seller, sellerId: roomId, id: null, presenterLiveId: next?.id, status: "WAITING" as const,
    title: "방송 대기 중", shareCode: null, shareSlogan: null, description: null, thumbnailImage: null,
    scheduledAt: null, startedAt: null, endedAt: null, viewerCount: 0, peakViewerCount: 0, likeCount: 0,
    isVodSaved: false, isPaused: false, externalUrl: null, platform: null, offThumbnailUrl: null,
    offLinkUrl: null, offLinkText: null, products: [], coupons: [],
  };
}

// GET: 라이브 채널 페이지 데이터 (방송 상태, OFF 썸네일, 예약 목록, 상품, 공지 수)
export async function GET(
  _req: NextRequest,
  { params }: { params: { code: string } }
) {
  try {
    const live = params.code.startsWith(ROOM_CHANNEL_PREFIX)
      ? await standbyChannel(params.code.slice(ROOM_CHANNEL_PREFIX.length))
      : await prisma.liveStream.findUnique({
      where: { shareCode: params.code },
      include: {
        seller: { select: channelSeller },
        products: {
          where: { isVisible: true }, // 셀러가 노출을 끈 상품은 내려보내지 않는다(2026-12-03)
          include: {
            product: {
              select: { id: true, name: true, thumbnail: true, basePrice: true, comparePrice: true },
            },
          },
          orderBy: { sortOrder: "asc" },
        },
        coupons: {
          select: { id: true, code: true, discountType: true, discountValue: true, validDays: true, minOrderAmount: true },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!live) {
      return NextResponse.json({ error: "라이브 채널을 찾을 수 없습니다." }, { status: 404 });
    }

    // 2026-12-08 2차: 채널 방송실 방송이면 채널(방송실 1) 이름·사진·팔로우로 보여 주고, 진행 셀러를 따로 알려 준다.
    // seller.id 는 주문·구독 기준이라 방송실 그대로 둔다
    const presenterId = live.id ?? live.presenterLiveId ?? "";
    const chInfo = (await channelLiveInfo([{ id: presenterId, sellerId: live.sellerId }]).catch(() => new Map())).get(presenterId) ?? null;
    const rootProfile = chInfo && chInfo.root.id !== live.sellerId
      ? await prisma.sellerProfile.findUnique({
          where: { id: chInfo.root.id },
          select: { id: true, shopName: true, shopLogo: true, shopDescription: true, slug: true, totalFans: true, user: { select: { avatar: true } }, _count: { select: { followers: true, liveStreams: true } } },
        }).catch(() => null)
      : null;
    const followTargetId = chInfo?.root.id ?? live.sellerId;

    // 같은 셀러의 예약된 라이브 목록 (현재 라이브 포함)
    const scheduledLives = await prisma.liveStream.findMany({
      where: { sellerId: live.sellerId, status: "SCHEDULED" },
      select: { id: true, title: true, scheduledAt: true, shareCode: true, thumbnailImage: true },
      orderBy: { scheduledAt: "asc" },
      take: 10,
    });

    // liveSiteSettings: DB 컬럼이 없을 수 있으므로 별도 try/catch로 안전 처리
    const liveSiteSettings = await readPreviewSellerDesign("live-site", live.sellerId) ??
      await prisma.sellerProfile.findUnique({
        where: { id: live.sellerId },
        select: { liveSiteSettings: true },
      }).then((seller) => seller?.liveSiteSettings ?? null).catch(() => null);

    // 현재 라이브가 LIVE 상태가 아닐 때, 같은 셀러의 활성(LIVE) 방송이 새로 시작됐는지 확인
    // → 클라이언트에서 새 shareCode로 리다이렉트하는 데 사용
    let activeShareCode: string | null = null;
    if (live.id && live.status !== "LIVE") {
      try {
        const activeLive = await prisma.liveStream.findFirst({
          where: {
            sellerId: live.sellerId,
            status: "LIVE",
            NOT: { shareCode: params.code },
          },
          select: { shareCode: true },
          orderBy: { startedAt: "desc" },
        });
        activeShareCode = activeLive?.shareCode ?? null;
      } catch {}
    }

    // 채널 공지 수 (테이블/클라이언트 미반영 시에도 채널 페이지가 죽지 않도록 fallback)
    let noticeCount = 0;
    try {
      noticeCount = await prisma.liveChannelNotice.count({
        where: { sellerId: live.sellerId },
      });
    } catch (noticeError) {
      console.error("채널 공지 수 조회 실패 (0으로 fallback):", noticeError);
    }

    // 로그인 상태면 팔로우 여부 확인
    let isFollowing = false;
    const alarms: Record<string, boolean> = {};
    const session = await auth();
    if (session?.user?.id) {
      await recordRoomVisitor(live.sellerId, session.user.id);
      const buyer = await prisma.buyerProfile.findUnique({
        where: { userId: session.user.id },
        select: { id: true, liveAlimtalkOptIn: true },
      });
      if (buyer) {
        const follow = await prisma.sellerFollower.findUnique({
          where: { buyerId_sellerId: { buyerId: buyer.id, sellerId: followTargetId } },
        });
        isFollowing = !!follow;
        const upcoming = new Set(scheduledLives.map(row => row.id));
        if (live.status === "SCHEDULED") upcoming.add(live.id);
        if (upcoming.size) {
          // 채널 대표와 실제 방송 진행 셀러의 팔로워를 함께 고려한다.
          const info = await channelLiveInfo(Array.from(upcoming, id => ({ id, sellerId: live.sellerId })));
          const sellerIds = Array.from(upcoming, id => info.get(id)?.appear?.id ?? followTargetId);
          const [prefs, follows] = await Promise.all([
            prisma.liveReminder.findMany({ where: { buyerId: buyer.id, liveStreamId: { in: [...upcoming] } } }),
            prisma.sellerFollower.findMany({ where: { buyerId: buyer.id, sellerId: { in: sellerIds } }, select: { sellerId: true } }),
          ]);
          for (const id of upcoming) {
            const appearId = info.get(id)?.appear?.id;
            const followed = isFollowing || follows.some(f => f.sellerId === appearId);
            alarms[id] = prefs.find(row => row.liveStreamId === id)?.enabled ?? (followed && buyer.liveAlimtalkOptIn);
          }
        }
      }
    }

    const paused = live.status === "LIVE" && live.isPaused;
    // 지난 방송 원본(녹화·유튜브 다시보기)은 셀러 본인·최고관리자만 (2026-11-22)
    const vodOpen = live.status !== "ENDED" || (await canViewOriginalVod(live.sellerId));
    // 방송 특가(2026-12-02) — 방송 중이고 결제에 실제로 적용되는 값만 내려준다.
    // 예정 방송은 upcomingLivePrice(방송 중 특가 예정)로만 알리고, 지난 방송은 셀러 본인·최고관리자에게만 보여 준다.
    const viewerPrices = !live.id || live.status === "ENDED"
      ? null
      : await viewerLivePrices({ sellerId: live.sellerId, status: live.status }, live.products.map((p) => ({ productId: p.productId, livePrice: p.livePrice })));
    // 판매 상태(품절·판매 종료) — 끝난 방송은 표시하지 않는다(2026-12-03)
    const saleStates = !live.id ? null : await liveViewSaleStates(live.sellerId, live.products.map((p) => p.productId), live.status);
    return NextResponse.json({
      channel: {
        roomEffect: live.id ? await readRoomEffect(live.id, live.status) : null,
        roomTitle: await readRoomTitle(live.sellerId),
        effectTime: Date.now(),
        id: live.id,
        title: live.title,
        shareSlogan: live.shareSlogan,
        description: live.description,
        thumbnailImage: live.thumbnailImage,
        status: live.status,
        shareCode: live.shareCode,
        scheduledAt: live.scheduledAt,
        startedAt: live.startedAt,
        endedAt: live.endedAt,
        viewerCount: live.status === "LIVE" ? countLiveViewers(live.id) : live.viewerCount,
        peakViewerCount: live.peakViewerCount,
        likeCount: live.likeCount,
        isVodSaved: vodOpen ? live.isVodSaved : false,
        // 일시정지 중(2026-12-16)에는 영상 주소를 내려 주지 않고 휴식 화면을 보여 준다
        isPaused: paused,
        externalUrl: vodOpen && !paused ? live.externalUrl : null,
        // 대문 자체 송출 미리보기(2026-12-16) — 방송 중이고 일시정지가 아닐 때만
        previewPlaybackUrl: live.status === "LIVE" && !paused && live.platform === "IVS" ? (live.seller.ivsPlaybackUrl ?? null) : null,
        platform: live.platform,
        offThumbnailUrl: live.offThumbnailUrl,
        offLinkUrl: live.offLinkUrl,
        offLinkText: live.offLinkText,
        seller: {
          id: live.seller.id,
          shopName: rootProfile?.shopName ?? live.seller.shopName,
          shopLogo: rootProfile ? sellerProfileImage(rootProfile as any) : sellerProfileImage(live.seller),
          shopDescription: rootProfile?.shopDescription ?? live.seller.shopDescription,
          slug: rootProfile?.slug ?? live.seller.slug,
          totalFans: rootProfile?.totalFans ?? live.seller.totalFans,
          businessType: live.seller.businessType ?? null,
          representativeName: live.seller.representativeName ?? null,
          businessRegistrationNo: live.seller.businessRegistrationNo ?? null,
          telecomSalesLicenseNo: live.seller.telecomSalesLicenseNo ?? null,
          businessAddress: live.seller.businessAddress ?? null,
          businessCategory: live.seller.businessCategory ?? null,
          csPhone: live.seller.user?.phone ?? null,
          csHours: live.seller.csHours ?? null,
          _count: rootProfile?._count ?? live.seller._count,
          liveSiteSettings: liveSiteSettings ?? null,
        },
        // 채널 방송이면 진행 셀러(이름·사진)
        appearSeller: chInfo?.appear ? { shopName: chInfo.appear.shopName, image: chInfo.appear.image, slug: chInfo.appear.slug } : null,
        channelName: chInfo ? chInfo.root.shopName : null,
        products: live.products.map((p) => ({
          id: p.id,
          isActive: p.isActive,
          sortOrder: p.sortOrder,
          livePrice: viewerPrices
            ? (viewerPrices.get(p.productId)?.livePrice ?? null)
            : (vodOpen && p.livePrice ? Number(p.livePrice) : null),
          upcomingLivePrice: viewerPrices ? (viewerPrices.get(p.productId)?.upcomingLivePrice ?? null) : null,
          saleState: saleStates ? (saleStates.get(p.productId) ?? "ON") : "ON",
          product: {
            ...p.product,
            basePrice: Number(p.product.basePrice),
            comparePrice: p.product.comparePrice ? Number(p.product.comparePrice) : null,
          },
        })),
        coupons: live.coupons.map((c) => ({
          id: c.id,
          code: c.code,
          discountType: c.discountType,
          discountValue: Number(c.discountValue),
          validDays: c.validDays,
          minOrderAmount: c.minOrderAmount ? Number(c.minOrderAmount) : null,
        })),
        scheduledLives, alarms,
        noticeCount,
        isFollowing,
        isLoggedIn: !!session?.user,
        activeShareCode,
      },
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("채널 데이터 조회 오류:", error);
    return NextResponse.json({ error: "채널 정보를 불러올 수 없습니다." }, { status: 500 });
  }
}
