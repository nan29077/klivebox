import { NextResponse } from "next/server";
import { integrationNotReady } from "@/lib/integrations";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getAppOrigin } from "@/lib/appOrigin";
import { renderMtTemplate } from "@/lib/moInbound";
import { formatMoNumber, moRepresentative, mtLengthInfo } from "@/lib/moTemplate";
import {
  isMoProviderConfigured,
  normalizePhone,
  sendMt,
} from "@/lib/moProvider";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

// 한 번에 보낼 수 있는 최대 수신번호 개수 — 발송은 번호마다 외부 API 호출이라
// 지나치게 많으면 요청이 타임아웃될 수 있어 상한을 둔다.
const MAX_RECIPIENTS = 200;

/**
 * POST /api/seller/mt/send
 * 셀러가 직접 대상 번호를 지정해 MT(문자)를 능동 발송한다.
 * Body: { phones: string[], body?: string, quickProductId?: string }
 *   - body 를 비우면 셀러의 MT 회신 문구(moMtTemplate)를 렌더링해 사용한다.
 */
export async function POST(request: Request) {
  try {
    const session = await auth();
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SELLER") {
      return NextResponse.json({ error: "셀러만 발송할 수 있습니다." }, { status: 403 });
    }

    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user.id },
      select: {
        id: true,
        slug: true,
        shopName: true,
        moNumber: true,
        moCode: true,
        moMtTemplate: true,
      },
    });
    if (!seller) {
      return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 404 });
    }

    if (!isMoProviderConfigured()) {
      return integrationNotReady("mt", "SELLER");
    }

    const payload = await request.json().catch(() => ({}));
    const rawPhones: unknown = payload?.phones;
    const quickProductId =
      typeof payload?.quickProductId === "string" && payload.quickProductId.trim()
        ? payload.quickProductId.trim()
        : null;

    // 문구 결정 — 직접 입력이 없으면 셀러 MT 회신 문구를 렌더링해 쓴다.
    const origin = getAppOrigin(request).replace(/\/$/, "");
    const ctx = {
      shopUrl: `${origin}/shop/${seller.slug}`,
      orderUrl: `${origin}/o/${seller.slug}`,
      shopName: seller.shopName,
    };
    let text =
      typeof payload?.body === "string" && payload.body.trim()
        ? payload.body.trim()
        : renderMtTemplate(seller.moMtTemplate, ctx);
    text = text.slice(0, 1000);
    if (!text) {
      return NextResponse.json({ error: "발송할 문구가 비어 있습니다." }, { status: 400 });
    }

    // 수신번호 정규화 + 중복 제거 + 빈 값 제거
    const phones: string[] = Array.isArray(rawPhones)
      ? Array.from(
          new Set(
            rawPhones
              .map((p) => normalizePhone(p))
              .filter((p) => p.length >= 9 && p.length <= 15),
          ),
        )
      : [];

    if (phones.length === 0) {
      return NextResponse.json(
        { error: "유효한 수신 전화번호가 없습니다." },
        { status: 400 },
      );
    }
    if (phones.length > MAX_RECIPIENTS) {
      return NextResponse.json(
        { error: `한 번에 최대 ${MAX_RECIPIENTS}개까지 발송할 수 있습니다.` },
        { status: 400 },
      );
    }

    // 발신번호 — 셀러의 MO 번호(1588-대표-코드) 를 그대로 쓴다.
    const from = normalizePhone(formatMoNumber(moRepresentative(), seller.moCode)) || "";

    let success = 0;
    let fail = 0;

    // 번호마다 순차 발송 후 이력 저장. (외부 API 호출이라 병렬은 요금·차단 위험)
    for (const to of phones) {
      const result = await sendMt({ to, from, text });
      if (result.ok) success += 1;
      else fail += 1;

      await prisma.mtSendLog
        .create({
          data: {
            sellerId: seller.id,
            toPhone: to,
            body: text,
            quickProductId,
            ok: result.ok,
            errorMessage: result.ok ? null : (result.error ?? "발송 실패").slice(0, 200),
            providerMessageId: result.providerMessageId ?? null,
          },
        })
        .catch(() => {});
    }

    return NextResponse.json({
      success: true,
      total: phones.length,
      sent: success,
      failed: fail,
      length: mtLengthInfo(text),
    });
  } catch (e) {
    console.error("[mt/send]", (e as Error)?.message || e);
    return NextResponse.json({ error: "발송 중 오류가 발생했습니다." }, { status: 500 });
  }
}
