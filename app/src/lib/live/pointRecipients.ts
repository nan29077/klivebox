// 자체 송출 포인트 알림 받는 사람(2026-12-19) — 방송실 셀러 본인 + 채널 방송실이면 파트너·에이전시 대표 계정.
import { prisma } from "@/lib/prisma";
import { slotOf, type HostType } from "@/lib/liveChannel";
import { createNotificationsForUsers } from "@/lib/notifications";

/** 파트너·에이전시 채널 대표 계정(User.id) */
export async function hostUserIds(hostType: HostType, hostId: string): Promise<string[]> {
  if (hostType === "PARTNER") {
    const p = await prisma.middleAdminProfile.findUnique({ where: { id: hostId }, select: { userId: true } });
    return p ? [p.userId] : [];
  }
  const rows = await prisma.kliveboxAgencyAccount.findMany({ where: { agencyId: hostId, status: "APPROVED" }, select: { userId: true } });
  return rows.map((r) => r.userId);
}

/** 포인트 알림 받을 사람과 이동 주소 — 방송실 셀러 본인(방송실 관리) + 채널이면 대표 계정(채널 라이브 화면) */
export async function pointRecipients(sellerId: string): Promise<{ userId: string; link: string }[]> {
  const out: { userId: string; link: string }[] = [];
  const s = await prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { userId: true } });
  if (s) out.push({ userId: s.userId, link: "/seller/live" });
  const slot = await slotOf(sellerId);
  if (slot) {
    const link = slot.hostType === "PARTNER" ? "/middle/live" : "/agency?tab=live";
    for (const userId of await hostUserIds(slot.hostType, slot.hostId)) if (!out.some((o) => o.userId === userId)) out.push({ userId, link });
  }
  return out;
}

/** 셀러(방송실)·채널 대표에게 같은 포인트 알림 */
export async function notifyPointRecipients(sellerId: string, title: string, message: string, eventKey: string) {
  const rows = await pointRecipients(sellerId);
  for (const link of [...new Set(rows.map((r) => r.link))]) {
    await createNotificationsForUsers(rows.filter((r) => r.link === link).map((r) => r.userId), { title, message, type: "system", linkUrl: link, eventKey: `${eventKey}-${link}` });
  }
}

