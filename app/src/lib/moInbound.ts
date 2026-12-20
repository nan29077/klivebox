import { prisma } from "@/lib/prisma";
import { forwardSiteChatToYoutube } from "@/lib/youtubeChatForward";
import { forwardSiteChatToFacebook } from "@/lib/facebook/chat";
import { maskPhone, normalizePhone, sendMt, type InboundMo } from "@/lib/moProvider";
import {
  extractMoCode,
  findBannedWord,
  moRepresentative,
  parseBannedWords,
  renderMtTemplate,
  startOfTodayKST,
} from "@/lib/moTemplate";
import {
  buildMoLinkPath,
  describeLinkProducts,
  formatLinkNos,
  renderMoLinkTemplate,
  wonText,
  type MoLinkItem,
} from "@/lib/moLink";
import { detectPurchaseIntent } from "@/lib/moIntent";

// 화면·API 에서 그대로 쓰던 이름을 유지한다
export {
  DEFAULT_MT_TEMPLATE,
  MT_TEMPLATE_VARS,
  renderMtTemplate,
  parseBannedWords,
  findBannedWord,
  extractMoCode,
  formatMoNumber,
  mtLengthInfo,
} from "@/lib/moTemplate";

/**
 * 셀러별 MT 문구 우선순위: 셀러 설정 → 관리자 DB 설정 → 코드 기본값
 * 셀러 미설정 시 관리자 DB(settings 테이블, key="mo.defaultTemplate")를 조회한다.
 */
async function resolveEffectiveMtTemplate(
  sellerTemplate: string | null | undefined,
): Promise<string | null | undefined> {
  if (sellerTemplate?.trim()) return sellerTemplate;
  try {
    const row = await prisma.setting.findUnique({
      where: { key: "mo.defaultTemplate" },
      select: { value: true },
    });
    if (row?.value?.trim()) return row.value;
  } catch {
    // DB 조회 실패 시 코드 기본값으로 폴백
  }
  return null; // renderMtTemplate 내부에서 DEFAULT_MT_TEMPLATE 사용
}

/**
 * MO 평생번호로 받은 문자 한 건을 처리한다.
 *
 *   1) 셀러 식별 (수신번호 → MO 번호)
 *   2) 중복 수신 차단 (업체 webhook 재시도 대비)
 *   3) 금칙어 검사
 *   4) 방송 중이면 유튜브 채팅 + 자체 채팅(문자 배지)에 노출
 *   5) 문자에 상품 번호("3번")가 있으면 → 그 상품이 담긴 주문서 링크 회신 (횟수 제한 없음)
 *      없으면                           → 감사 문자 회신 (같은 번호는 하루 1회만)
 */

export interface MoHandleResult {
  ok: boolean;
  reason?: string;
  messageId?: string;
  ytPosted?: boolean;
  mtSent?: boolean;
  /** 구매링크 회신이 나갔으면 그 상품 번호들 */
  linkNos?: string;
}

export async function handleInboundMo(
  mo: InboundMo,
  appOrigin: string,
): Promise<MoHandleResult> {
  const toNumber = normalizePhone(mo.toNumber);
  const fromPhone = normalizePhone(mo.fromPhone);
  const body = String(mo.body ?? "").trim().slice(0, 500);

  // 1) 수신번호로 셀러 찾기
  // 1588 대표번호 + 셀러 고유번호 4자리 방식.
  // 수신번호 뒤 4자리(또는 업체가 따로 준 코드)로 셀러를 찾는다.
  // 예전 개별번호(050) 방식은 더 이상 받지 않는다.
  const moCode = extractMoCode(toNumber, {
    representative: moRepresentative(),
    explicitCode: mo.toCode ?? null,
  });

  const seller = await prisma.sellerProfile.findFirst({
    where: {
      OR: [
        ...(moCode ? [{ moCode }] : []),
      ],
    },
    select: {
      id: true,
      // 간편 상품(SellerQuickProduct.sellerId)은 SellerProfile.userId 를 가리킨다
      userId: true,
      slug: true,
      shopName: true,
      moEnabled: true,
      moMtTemplate: true,
      moLinkTemplate: true,
      moBannedWords: true,
    },
  });
  if (!seller) return { ok: false, reason: "SELLER_NOT_FOUND" };
  if (!seller.moEnabled) return { ok: false, reason: "MO_DISABLED" };

  // 2) 중복 수신 차단
  if (mo.providerMessageId) {
    const dup = await prisma.moMessage.findFirst({
      where: { sellerId: seller.id, providerMessageId: mo.providerMessageId },
      select: { id: true },
    });
    if (dup) return { ok: true, reason: "DUPLICATE", messageId: dup.id };
  }

  // 3) 금칙어 검사
  const banned = parseBannedWords(seller.moBannedWords);
  const hit = findBannedWord(body, banned);

  let record: { id: string };
  try {
    record = await prisma.moMessage.create({
      data: {
        sellerId: seller.id,
        toNumber,
        fromPhone,
        body,
        providerMessageId: mo.providerMessageId,
        blocked: Boolean(hit),
        blockReason: hit ? `금칙어: ${hit}` : null,
      },
      select: { id: true },
    });
  } catch (e: unknown) {
    // 같은 문자가 동시에 두 번 들어온 경우(webhook 재시도) — 유니크 제약 위반.
    // 오류로 올리면 업체가 계속 재시도하므로 "중복"으로 조용히 성공 처리한다.
    const code = (e as { code?: string })?.code;
    if (code === "P2002") {
      const dup = await prisma.moMessage.findFirst({
        where: { sellerId: seller.id, providerMessageId: mo.providerMessageId },
        select: { id: true },
      });
      return { ok: true, reason: "DUPLICATE", messageId: dup?.id };
    }
    throw e;
  }

  const nickname = `${maskPhone(fromPhone)}님`;

  // 4) 방송 중이면 노출 (금칙어에 걸린 문자는 노출하지 않는다)
  let ytPosted = false;
  let ytSkipReason: string | null = null;

  if (hit) {
    ytSkipReason = "금칙어 차단";
  } else if (!body) {
    ytSkipReason = "본문 없음";
  } else {
    const live = await prisma.liveStream.findFirst({
      where: { sellerId: seller.id, status: "LIVE" },
      orderBy: { startedAt: "desc" },
      select: { id: true, platform: true, ytChatForward: true },
    });

    if (!live) {
      ytSkipReason = "방송 중 아님";
    } else {
      // 자체 채팅/오버레이 — 여기서는 문자 배지를 붙일 수 있다
      await prisma.liveChatMessage
        .create({
          data: {
            liveStreamId: live.id,
            nickname,
            message: body,
            isSms: true,
          },
        })
        .catch(() => {});

      // 여기까지 왔으면 K 라이브 박스 방송 채팅에는 확실히 노출된다.
      ytPosted = true;

      // 유튜브 채팅 — API 제약으로 배지 불가, "[K 라이브 박스] 8412님: 내용" 텍스트로 게시.
      // 유튜브 게시는 OAuth·쿼터 등 여러 조건에서 조용히 생략될 수 있어 성공을 단정하지 않는다.
      // 유튜브 링크 방송·자체 송출 유튜브 동시 송출(2026-12-20) — 동시 송출이 아니면 forward 함수가 알아서 건너뛴다
      if ((live.platform === "YOUTUBE" || live.platform === "IVS") && live.ytChatForward) {
        await forwardSiteChatToYoutube(live.id, nickname, body).catch(() => {});
      } else if (live.platform === "FACEBOOK") {
        // Facebook 방송: 셀러 페이지 이름으로 "[8412님] 내용" 댓글 (방송별 스위치가 꺼져 있으면 보내지 않음)
        const sent = await forwardSiteChatToFacebook(live.id, nickname, body).catch(() => false);
        if (!sent) ytSkipReason = "Facebook 전달 안 됨 (방송 채팅에는 노출됨)";
      } else {
        ytSkipReason = "유튜브 전달 꺼짐 (방송 채팅에는 노출됨)";
      }
    }
  }

  // 5) 회신
  let mtSent = false;
  let mtSkipReason: string | null = null;
  let linkNos: string | null = null;

  const origin = appOrigin.replace(/\/$/, "");

  // 5-a) 구매링크 — 문자에 상품 번호가 있으면 그 상품이 담긴 주문서 링크를 보낸다.
  //      감사 문자와 달리 횟수 제한이 없다 (두 번째 문자부터 링크가 안 가면 쓸모가 없다).
  //      회신 1건 = 문자 1건 요금이므로, 구매 의도가 분명한 문자에만 보낸다.
  let linkHandled = false;
  if (!hit && body) {
    const link = await tryPurchaseLinkReply({
      sellerUserId: seller.userId,
      slug: seller.slug,
      shopName: seller.shopName,
      template: seller.moLinkTemplate,
      body,
      fromPhone,
      toNumber,
      origin,
    });
    if (link) {
      linkHandled = true;
      linkNos = link.linkNos;
      mtSent = link.sent;
      mtSkipReason = link.skipReason;
    }
  }

  // 5-b) 감사 문자 — 같은 번호는 하루 1회
  if (linkHandled) {
    // 구매링크가 나갔으면 감사 문자는 보내지 않는다
  } else if (hit) {
    mtSkipReason = "금칙어 차단";
  } else {
    const alreadyToday = await prisma.moMessage.findFirst({
      where: {
        sellerId: seller.id,
        fromPhone,
        mtSent: true,
        mtSentAt: { gte: startOfTodayKST() },
        // 구매링크 회신은 감사 문자 횟수에 세지 않는다
        linkNos: null,
      },
      select: { id: true },
    });

    if (alreadyToday) {
      mtSkipReason = "오늘 이미 회신함";
    } else {
      // 셀러 미설정 시 관리자 DB 설정 → 코드 기본값 순으로 폴백
      const effectiveTemplate = await resolveEffectiveMtTemplate(seller.moMtTemplate);
      const text = renderMtTemplate(effectiveTemplate, {
        shopUrl: `${origin}/shop/${seller.slug}`,
        // 문자 요금이 글자 수로 갈리므로 짧은 주소를 쓴다 (/o/{slug} → 주문서 페이지)
        orderUrl: `${origin}/o/${seller.slug}`,
        shopName: seller.shopName,
      });
      // 발신번호는 수신한 번호(1588-XXXX-코드) 그대로 쓴다.
      // 받는 사람 화면에 셀러별로 다른 번호가 찍혀 누가 보냈는지 구분된다.
      const sent = await sendMt({ to: fromPhone, from: toNumber, text });
      mtSent = sent.ok;
      if (!sent.ok) mtSkipReason = sent.error ?? "발송 실패";
    }
  }

  await prisma.moMessage
    .update({
      where: { id: record.id },
      data: {
        ytPosted,
        ytSkipReason,
        mtSent,
        mtSkipReason,
        mtSentAt: mtSent ? new Date() : null,
        linkNos,
      },
    })
    .catch(() => {});

  return { ok: true, messageId: record.id, ytPosted, mtSent, linkNos: linkNos ?? undefined };
}

/**
 * 구매링크 회신.
 *
 * 셀러가 번호를 붙여 둔 상품이 하나도 없으면 아무것도 하지 않는다(null).
 * 문자에서 구매 의도를 못 읽어도 null — 그러면 평소처럼 감사 문자로 넘어간다.
 * 의도를 읽었으면 링크를 만들어 보내고, 성공/실패와 관계없이 결과를 돌려준다
 * (감사 문자를 대신 보내지 않는다 — 링크 실패를 감사 문자로 덮으면 원인을 못 찾는다).
 */
async function tryPurchaseLinkReply(input: {
  sellerUserId: string;
  slug: string;
  shopName: string;
  template: string | null | undefined;
  body: string;
  fromPhone: string;
  toNumber: string;
  origin: string;
}): Promise<{ linkNos: string; sent: boolean; skipReason: string | null } | null> {
  const products = await prisma.sellerQuickProduct.findMany({
    where: { sellerId: input.sellerUserId, isActive: true, linkNo: { not: null } },
    orderBy: { linkNo: "asc" },
    select: { linkNo: true, name: true, price: true, maxQty: true },
  });
  if (products.length === 0) return null;

  const intent = await detectPurchaseIntent(
    input.body,
    products.map((p) => ({ no: p.linkNo as number, name: p.name, price: Number(p.price) })),
  );
  if (intent.items.length === 0) return null;

  // 수량은 셀러가 정한 1인 최대 구매수량 이내로 — 링크를 열었을 때 담기는 수량과 맞춘다
  const byNo = new Map(products.map((p) => [p.linkNo as number, p]));
  const items: MoLinkItem[] = intent.items.map((it) => {
    const p = byNo.get(it.no);
    const cap = Math.max(1, p?.maxQty ?? 1);
    return { no: it.no, qty: Math.min(it.qty, cap) };
  });

  const linkUrl = `${input.origin}${buildMoLinkPath(input.slug, items)}`;
  const named = items.map((it) => ({ name: byNo.get(it.no)?.name ?? `${it.no}번`, qty: it.qty }));
  const total = items.reduce((sum, it) => sum + (Number(byNo.get(it.no)?.price) || 0) * it.qty, 0);
  const text = renderMoLinkTemplate(input.template, {
    shopName: input.shopName,
    linkUrl,
    numbers: items.map((it) => it.no).join(", "),
    productNames: describeLinkProducts(named),
    priceText: wonText(total),
  });

  const sent = await sendMt({ to: input.fromPhone, from: input.toNumber, text });
  return {
    linkNos: formatLinkNos(items),
    sent: sent.ok,
    skipReason: sent.ok ? null : `구매링크 발송 실패: ${sent.error ?? "알 수 없음"}`.slice(0, 100),
  };
}
