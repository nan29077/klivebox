import "server-only";
import { headers } from "next/headers";
import type { Session } from "next-auth";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hostRoomPath } from "./roomClient";
import { getHostSettings, requireHost, slotOf } from "@/lib/liveChannel";

// 운영자 로그인은 그대로 둔다. 방송실 도구가 요청한 방만 현재 요청의 작업 대상으로 사용한다.
export async function hostRoomSession(room: string, studioOnly = false): Promise<Session | null> {
  const session = await auth();
  if (!session || !room) return session;
  if (session.user.mustResetPassword || session.user.mfaRequired || session.user.channelBack || !/^[a-zA-Z0-9_-]{1,64}$/.test(room)) return null;
  const host = await requireHost(session).catch(() => null);
  if (!host) return null;
  const slot = await prisma.kliveboxLiveChannelSlot.findUnique({ where: { sellerId: room } });
  if (!slot || slot.hostType !== host.hostType || slot.hostId !== host.hostId || (studioOnly && slot.slotNo !== 1)) return null;
  const settings = await getHostSettings(host.hostType, host.hostId);
  if (slot.slotNo < 1 || slot.slotNo > settings.maxConcurrent) return null;
  const seller = await prisma.sellerProfile.findUnique({
    where: { id: room, isApproved: true, user: { isActive: true, role: "SELLER" } },
    select: { userId: true, user: { select: { email: true } }, slug: true, shopName: true, shopLogo: true },
  });
  if (!seller) return null;
  return {
    expires: session.expires,
    user: {
      id: seller.userId, email: seller.user.email, name: seller.shopName, image: seller.shopLogo, role: "SELLER",
      sellerSlug: seller.slug, brandId: null, middleAdminId: null, mustResetPassword: false,
      mfaRequired: false, impersonating: session.user.impersonating,
      channelBack: host.userId, channelSlotNo: slot.slotNo,
    },
  };
}

// 이 함수를 명시적으로 사용하는 API에만 방송실 권한을 적용한다.
export const roomAuth = () => hostRoomSession(headers().get("x-klb-live-room") || "");
export const studioAuth = () => hostRoomSession(headers().get("x-klb-live-room") || "", true);

// 외부 연동은 OAuth state 쿠키에 묶인 방으로만 복귀한다. 임의의 복귀 URL을 받지 않는다.
export async function studioReturnPath(room: string, panel: "channels" | "alimtalk") {
  if (room) {
    const slot = await slotOf(room);
    if (slot?.slotNo === 1) return hostRoomPath(slot.hostType, room, panel) + "&";
  }
  return panel === "channels" ? "/seller/live?tab=channels&" : "/seller/alimtalk?";
}
