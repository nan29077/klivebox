// 셀러 → PICK 회원 K 브랜드몰 초대 알림톡 — 발송 대상 미리보기(GET) · 발송(POST)
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mallDemo, mallErrorResponse, requireSeller, getMallRates } from "@/lib/mall/server";
import { sellerEffectiveRates } from "@/lib/mall/core";
import { demoSellerCodes } from "@/lib/mall/demo-my";
import {
  codeUsable,
  inviteAudience,
  inviteTemplateStatus,
  lastInviteSend,
  mallInviteSendBlocked,
  MALL_INVITE_COOLDOWN_HOURS,
  nextAllowedAt,
  sendMallInvite,
} from "@/lib/mall/invite";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { user, seller } = await requireSeller();
    if (await mallDemo()) {
      // 미리보기 예시 — 실제 팔로워·크레딧을 읽지 않는다
      return NextResponse.json({
        demo: true,
        sendBlocked: "미리보기에서는 알림톡을 실제로 보내지 않아요.",
        template: { ready: true, reason: null },
        audience: { followers: 128, optedIn: 96, alreadyMember: 21, noPhone: 3, sendable: 72 },
        balance: 500,
        discountRate: 10,
        cooldownHours: MALL_INVITE_COOLDOWN_HOURS,
        lastSent: null,
        nextAllowedAt: null,
        // 위 '내 쿠폰·코드' 미리보기 예시(demoSellerCodes)와 같은 코드를 보여 준다
        codes: demoSellerCodes().codes.map((c) => ({
          id: c.id,
          code: c.code,
          name: c.name,
          isCoupon: c.isCoupon,
          usable: true,
          reason: null,
          remaining: c.maxUses === null ? null : c.maxUses - c.usedCount,
        })),
      });
    }
    const [codes, audience, account, last, template, rates] = await Promise.all([
      prisma.mallSellerCode.findMany({ where: { sellerId: seller.id }, orderBy: { createdAt: "desc" } }),
      inviteAudience(seller.id, user.id),
      prisma.alimtalkAccount.findUnique({ where: { sellerId: seller.id }, select: { balance: true } }),
      lastInviteSend(seller.id),
      inviteTemplateStatus(),
      getMallRates().then((r) => sellerEffectiveRates(prisma, seller.id, r)),
    ]);
    const now = new Date();
    return NextResponse.json({
      demo: false,
      sendBlocked: mallInviteSendBlocked(),
      template,
      audience: {
        followers: audience.followers,
        optedIn: audience.optedIn,
        alreadyMember: audience.alreadyMember,
        noPhone: audience.noPhone,
        sendable: audience.recipients.length,
      },
      balance: account?.balance ?? 0,
      discountRate: Number(rates.discountRate),
      cooldownHours: MALL_INVITE_COOLDOWN_HOURS,
      lastSent: last ? { at: last.createdAt, accepted: last.acceptedCount } : null,
      nextAllowedAt: nextAllowedAt(last),
      codes: codes.map((c) => {
        const u = codeUsable(c, now);
        return {
          id: c.id,
          code: c.code,
          name: c.name,
          isCoupon: c.isCoupon,
          usable: u.ok,
          reason: u.ok ? null : u.reason,
          remaining: u.ok ? u.remaining : null,
        };
      }),
    });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, seller } = await requireSeller();
    if (await mallDemo())
      return NextResponse.json({ error: "미리보기에서는 알림톡을 실제로 보내지 않아요." }, { status: 409 });
    const b = await req.json().catch(() => ({}));
    if (b.confirm !== true)
      return NextResponse.json({ error: "보내기 전에 발송 내용을 확인해 주세요." }, { status: 400 });
    const r = await sendMallInvite({
      sellerId: seller.id,
      sellerUserId: user.id,
      shopName: seller.shopName,
      codeId: String(b.codeId ?? ""),
    });
    if (!r.notified)
      return NextResponse.json(
        { error: r.reason || "알림톡을 보내지 못했어요.", blockedByBalance: !!r.blockedByBalance, balance: r.balance ?? null },
        { status: r.blockedByBalance ? 402 : 502 },
      );
    return NextResponse.json({
      ok: true,
      target: r.target,
      accepted: r.successCount ?? 0,
      failed: r.failCount ?? 0,
      code: r.code,
    });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
