import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { DEFAULT_MT_TEMPLATE, renderMtTemplate } from "@/lib/moInbound";
import { MT_TEMPLATE_VARS, formatMoNumber, moRepresentative, mtLengthInfo } from "@/lib/moTemplate";
import { getAppOrigin } from "@/lib/appOrigin";
import { isMoProviderConfigured, moProviderName } from "@/lib/moProvider";
import {
  DEFAULT_MO_LINK_TEMPLATE,
  MO_LINK_TEMPLATE_VARS,
  buildMoLinkPath,
  renderMoLinkTemplate,
} from "@/lib/moLink";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

/**
 * Prisma 오류를 사람이 읽을 수 있는 JSON 으로 바꾼다.
 * 그냥 던지면 Next 가 본문 없는 500 을 내려 화면에 "Unexpected end of JSON input" 이 뜬다.
 */
function toJsonError(e: unknown) {
  const code = (e as { code?: string })?.code;
  const msg = (e as { message?: string })?.message ?? "";
  // P2022 = DB 에 컬럼이 없음 (마이그레이션 SQL 미적용)
  if (code === "P2022" || /Unknown column|moCode/i.test(msg)) {
    return NextResponse.json(
      {
        error:
          "DB 에 셀러 고유번호(moCode) 칸이 아직 없습니다. scripts/sql/2026-08-28_mo_code.sql 을 먼저 실행해 주세요.",
      },
      { status: 500 },
    );
  }
  console.error("[mo-number]", msg || e);
  return NextResponse.json({ error: "처리 중 오류가 발생했습니다." }, { status: 500 });
}

async function currentSeller(userId: string) {
  return prisma.sellerProfile.findUnique({
    where: { userId },
    select: {
      id: true,
      slug: true,
      shopName: true,
      moNumber: true,
      moCode: true,
      moEnabled: true,
      moMtTemplate: true,
      moLinkTemplate: true,
      moBannedWords: true,
    },
  });
}

/** 구매링크 회신 문구 미리보기 — 1번 상품이 있다고 치고 그려 본다 */
function linkPreviewOf(template: string | null | undefined, origin: string, slug: string, shopName: string) {
  return renderMoLinkTemplate(template, {
    shopName,
    linkUrl: `${origin}${buildMoLinkPath(slug, [{ no: 1, qty: 1 }])}`,
    numbers: "1",
    productNames: "(1번 상품명)",
    priceText: "29,000원",
  });
}

// GET: 셀러 본인의 평생번호 설정 조회
export async function GET(request: Request) {
  try {
    const session = await auth();
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SELLER") {
      return NextResponse.json({ error: "셀러만 접근할 수 있습니다." }, { status: 403 });
    }

    const seller = await currentSeller(session.user.id);
    if (!seller) {
      return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 404 });
    }

    const origin = getAppOrigin(request).replace(/\/$/, "");
    const ctx = {
      shopUrl: `${origin}/shop/${seller.slug}`,
      // 문자 요금이 글자 수로 갈리므로 짧은 주소를 쓴다
      orderUrl: `${origin}/o/${seller.slug}`,
      shopName: seller.shopName,
    };
    const preview = renderMtTemplate(seller.moMtTemplate, ctx);
    const linkPreview = linkPreviewOf(seller.moLinkTemplate, origin, seller.slug, seller.shopName);
    const representative = moRepresentative();

    // 기본 MT 문구 우선순위: 관리자 DB 설정 → 코드 기본값
    const adminTemplateSetting = await prisma.setting.findUnique({
      where: { key: "mo.defaultTemplate" },
      select: { value: true },
    });
    const effectiveDefaultTemplate = adminTemplateSetting?.value || DEFAULT_MT_TEMPLATE;

    return NextResponse.json({
      // 화면에 보여줄 전체 수신번호 (1588-XXXX-코드)
      // 예전 050 개별번호(seller.moNumber)는 더 이상 보여주지 않는다
      moNumber: formatMoNumber(representative, seller.moCode) || null,
      moCode: seller.moCode,
      representativeNumber: representative,
      moEnabled: seller.moEnabled,
      mtTemplate: seller.moMtTemplate ?? "",
      bannedWords: seller.moBannedWords ?? "",
      defaultTemplate: effectiveDefaultTemplate,
      // 미리보기 화면이 변수를 직접 치환할 수 있도록 값들을 함께 내려 준다
      vars: MT_TEMPLATE_VARS,
      shopUrl: ctx.shopUrl,
      orderUrl: ctx.orderUrl,
      shopName: seller.shopName,
      // 문구가 실제로 어떻게 나가는지 미리보기
      preview,
      length: mtLengthInfo(preview),
      providerConnected: isMoProviderConfigured(),
      providerName: moProviderName(),
      // ── 구매링크 회신 ──
      linkTemplate: seller.moLinkTemplate ?? "",
      linkDefaultTemplate: DEFAULT_MO_LINK_TEMPLATE,
      linkVars: MO_LINK_TEMPLATE_VARS,
      linkPreview,
      // 셀러가 안내문·SNS 에 붙여 쓸 수 있는 주소 틀 — 뒤에 번호만 붙이면 된다
      linkBaseUrl: `${origin}/o/${seller.slug}/`,
    });
  } catch (e) {
    return toJsonError(e);
  }
}

// PATCH: MT 문구 / 금칙어 / 사용여부 저장
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SELLER") {
      return NextResponse.json({ error: "셀러만 수정할 수 있습니다." }, { status: 403 });
    }

    const seller = await currentSeller(session.user.id);
    if (!seller) {
      return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 404 });
    }

    const body = await request.json().catch(() => ({}));
    const data: Record<string, unknown> = {};

    if (typeof body.mtTemplate === "string") {
      data.moMtTemplate = body.mtTemplate.trim().slice(0, 1000) || null;
    }
    if (typeof body.bannedWords === "string") {
      data.moBannedWords = body.bannedWords.trim().slice(0, 2000) || null;
    }
    if (typeof body.linkTemplate === "string") {
      data.moLinkTemplate = body.linkTemplate.trim().slice(0, 1000) || null;
    }
    if (typeof body.moEnabled === "boolean") {
      data.moEnabled = body.moEnabled;
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "변경할 내용이 없습니다." }, { status: 400 });
    }

    const updated = await prisma.sellerProfile.update({
      where: { id: seller.id },
      data,
      select: { moMtTemplate: true, moBannedWords: true, moEnabled: true, moLinkTemplate: true },
    });

    const origin2 = getAppOrigin(request).replace(/\/$/, "");
    const preview2 = renderMtTemplate(updated.moMtTemplate, {
      shopUrl: `${origin2}/shop/${seller.slug}`,
      orderUrl: `${origin2}/o/${seller.slug}`,
      shopName: seller.shopName,
    });

    return NextResponse.json({
      success: true,
      mtTemplate: updated.moMtTemplate ?? "",
      bannedWords: updated.moBannedWords ?? "",
      moEnabled: updated.moEnabled,
      preview: preview2,
      length: mtLengthInfo(preview2),
      linkTemplate: updated.moLinkTemplate ?? "",
      linkPreview: linkPreviewOf(updated.moLinkTemplate, origin2, seller.slug, seller.shopName),
    });
  } catch (e) {
    return toJsonError(e);
  }
}
