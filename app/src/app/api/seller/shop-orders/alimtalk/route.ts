import { NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import {
  ALIMTALK_PURPOSES,
  getAligoTemplates,
  sendTemplatedAlimtalk,
} from "@/lib/alimtalkEngine";
import {
  SHOP_ORDER_PURPOSE,
  DEPOSIT_REQUEST_PURPOSE,
  purposeForOrder,
  buildVariablesForOrder,
  estimateCost,
  summarizeTargets,
  type AlimtalkTargetOrder,
  type SellerBankInfo,
} from "@/lib/shopOrderAlimtalk";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

/**
 * 주문서 알림톡 — 개별·일괄 공용.
 *
 *   GET   준비 상태 조회 (버튼을 켤지 말지, 잔액이 얼마인지)
 *   POST  발송 (ids: string[])
 *
 * ★ 카카오 템플릿이 아직 승인·매핑되지 않았으면 "준비중"으로 응답하고
 *   발송 시도조차 하지 않는다. 크레딧이 1원도 차감되면 안 된다.
 *   관리자가 템플릿을 매핑·활성화하는 순간 코드 수정 없이 켜진다.
 */

/** 이 용도의 템플릿이 승인·활성 상태인가 (잔액은 호출한 쪽에서 넘긴다) */
async function checkPurpose(purpose: string, balance: number) {
  const setting = await prisma.alimtalkTemplateSetting
    .findUnique({ where: { purpose } })
    .catch(() => null);

  if (!setting?.tplCode) {
    return {
      ready: false,
      reason: "NOT_MAPPED" as const,
      message:
        "알림톡 주문서 발송은 준비 중입니다. 카카오 템플릿 승인 후 관리자 설정에서 활성화됩니다.",
      balance,
    };
  }
  if (!setting.enabled) {
    return {
      ready: false,
      reason: "DISABLED" as const,
      message: "주문서 알림톡이 관리자 설정에서 꺼져 있습니다.",
      balance,
    };
  }

  // 알리고에 실제로 승인된 템플릿인지까지 확인한다 (매핑만 해두고 미승인일 수 있다)
  try {
    const templates = await getAligoTemplates();
    const tpl = templates.find((t) => t.templtCode === setting.tplCode);
    if (!tpl) {
      return {
        ready: false,
        reason: "TEMPLATE_MISSING" as const,
        message: `알리고에 템플릿이 없습니다 (${setting.tplCode}).`,
        balance,
      };
    }
    if (tpl.inspStatus !== "APR") {
      return {
        ready: false,
        reason: "NOT_APPROVED" as const,
        message: "카카오 템플릿이 아직 승인되지 않았습니다. 승인 후 이용하실 수 있습니다.",
        balance,
      };
    }
  } catch {
    // 알리고 조회 실패는 준비 안 됨으로 본다 (발송 시도하지 않는다)
    return {
      ready: false,
      reason: "PROVIDER_ERROR" as const,
      message: "알림톡 서버와 연결되지 않았습니다. 잠시 후 다시 시도해 주세요.",
      balance,
    };
  }

  return { ready: true, reason: null, message: "", balance, tplCode: setting.tplCode };
}

/**
 * 이 셀러가 지금 이 주문서 유형에 알림톡을 보낼 수 있는가.
 *
 * 계좌 입금 주문서는 입금 요청 템플릿(DEPOSIT_REQUEST)을 쓰는데, 새 템플릿은
 * 카카오 승인까지 며칠 걸린다. 그동안은 기존 주문서 템플릿(SHOP_ORDER_FORM)이
 * 승인돼 있으면 그것으로 보낸다 — 승인되는 순간 자동으로 입금 요청 템플릿으로 바뀐다.
 */
async function getReadiness(sellerId: string, purpose: string = SHOP_ORDER_PURPOSE) {
  const account = await prisma.alimtalkAccount
    .findUnique({ where: { sellerId }, select: { balance: true } })
    .catch(() => null);
  const balance = account?.balance ?? 0;

  const primary = await checkPurpose(purpose, balance);
  if (primary.ready || purpose === SHOP_ORDER_PURPOSE) {
    return { ...primary, purpose };
  }

  const fallback = await checkPurpose(SHOP_ORDER_PURPOSE, balance);
  return fallback.ready
    ? { ...fallback, purpose: SHOP_ORDER_PURPOSE }
    : { ...primary, purpose };
}

async function requireSeller() {
  const session = await auth();
  if (await influencerApiBlock(session)) return { error: "셀러 승인 후 이용할 수 있어요.", status: 403 as const };
  if (!session?.user?.id) return { error: "로그인이 필요합니다.", status: 401 as const };
  if ((session.user as any).role !== "SELLER") {
    return { error: "셀러만 이용할 수 있습니다.", status: 403 as const };
  }
  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session.user.id as string },
    // 입금 요청 알림톡에 넣을 계좌 — 계좌는 User 에 저장된다
    select: {
      id: true,
      shopName: true,
      user: { select: { bankName: true, bankAccount: true, bankHolder: true } },
    },
  });
  if (!seller) return { error: "셀러 정보를 찾을 수 없습니다.", status: 403 as const };
  return { seller };
}

export async function GET(request: Request) {
  const auth1 = await requireSeller();
  if ("error" in auth1) {
    return NextResponse.json({ error: auth1.error }, { status: auth1.status });
  }
  const seller = auth1.seller!;
  // 탭마다 쓰는 템플릿이 다르다 — 계좌 입금 주문서는 입금 요청 템플릿.
  const orderType = new URL(request.url).searchParams.get("orderType");
  const readiness = await getReadiness(seller.id, purposeForOrder(orderType));

  return NextResponse.json({
    ...readiness,
    costPerMessage: estimateCost(1),
    purposeLabel: ALIMTALK_PURPOSES[readiness.purpose]?.label ?? "주문서 발송",
    // 계좌 입금 주문서인데 계좌가 없으면 보낼 수 없다 — 화면에서 미리 알린다
    bankMissing:
      readiness.purpose === DEPOSIT_REQUEST_PURPOSE &&
      !String(seller.user?.bankAccount ?? "").trim(),
  });
}

export async function POST(request: Request) {
  try {
    const auth1 = await requireSeller();
    if ("error" in auth1) {
      return NextResponse.json({ error: auth1.error }, { status: auth1.status });
    }
    const seller = auth1.seller!;

    const body = await request.json().catch(() => ({}));
    const ids: string[] = Array.isArray(body?.ids)
      ? body.ids.filter((v: unknown) => typeof v === "string" && v).slice(0, 200)
      : [];
    if (ids.length === 0) {
      return NextResponse.json({ error: "보낼 주문서를 선택해 주세요." }, { status: 400 });
    }

    // ── 대상 조회 (본인 샵 주문서만) ──────────────────────────
    const rows = await prisma.socialOrder.findMany({
      where: { id: { in: ids }, sellerId: seller.id },
      select: {
        id: true, title: true, orderType: true, amount: true, name: true, phone: true,
        paymentStatus: true, status: true, cancelStatus: true, buyerUserId: true,
        alimtalkSentAt: true, alimtalkSentCount: true,
        // 입금 요청 알림톡의 #{주문내역}
        sellerMemo: true,
      },
    });

    // 구매자 수신 동의 확인
    const buyerIds = [...new Set(rows.map((r) => r.buyerUserId).filter(Boolean) as string[])];
    const buyers = buyerIds.length
      ? await prisma.buyerProfile.findMany({
          where: { userId: { in: buyerIds } },
          select: { userId: true, notifyOrder: true },
        })
      : [];
    const optIn = Object.fromEntries(buyers.map((b) => [b.userId, b.notifyOrder]));

    const targets: AlimtalkTargetOrder[] = rows.map((r) => ({
      ...r,
      amount: r.amount != null ? Number(r.amount) : null,
      notifyOrder: r.buyerUserId ? (optIn[r.buyerUserId] ?? true) : true,
    }));

    // 입금 요청 알림톡에 넣을 계좌 — 계좌가 없으면 계좌 입금 주문서는 여기서 걸러진다.
    const bank: SellerBankInfo = {
      bankName: seller.user?.bankName ?? null,
      bankAccount: seller.user?.bankAccount ?? null,
      bankHolder: seller.user?.bankHolder ?? null,
    };

    const { sendable, blocked } = summarizeTargets(targets, new Date(), bank);
    if (sendable.length === 0) {
      return NextResponse.json({
        ok: false,
        sentCount: 0,
        blocked,
        message: "보낼 수 있는 주문서가 없습니다.",
      });
    }

    // ── 준비 상태 확인 — 주문서 유형마다 쓰는 템플릿이 다르다 ────
    // 준비되지 않은 용도는 발송·차감 없이 걸러 낸다. 전부 준비 안 됐으면 여기서 끝낸다.
    const readinessByPurpose = new Map<string, Awaited<ReturnType<typeof getReadiness>>>();
    for (const purpose of new Set(sendable.map((o) => purposeForOrder(o.orderType)))) {
      readinessByPurpose.set(purpose, await getReadiness(seller.id, purpose));
    }
    const allReadiness = [...readinessByPurpose.values()];
    const readiness = allReadiness.find((r) => r.ready) ?? allReadiness[0];
    if (!readiness?.ready) {
      return NextResponse.json({
        ok: false,
        notReady: true,
        reason: readiness?.reason ?? "NOT_MAPPED",
        message: readiness?.message ?? "알림톡 템플릿이 준비되지 않았습니다.",
        balance: readiness?.balance ?? 0,
      });
    }

    // 준비된 용도의 주문서만 보낸다 (계좌·카드 탭이 섞여 들어와도 각각 판정된다)
    const ready: AlimtalkTargetOrder[] = [];
    for (const o of sendable) {
      const r = readinessByPurpose.get(purposeForOrder(o.orderType));
      if (r?.ready) ready.push(o);
      else blocked.push({ id: o.id, reason: (r?.message || "템플릿이 준비되지 않았습니다") as any });
    }

    // ── 잔액 선확인 — 모자라면 아예 시작하지 않는다 ──────────
    if (readiness.balance < ready.length) {
      return NextResponse.json({
        ok: false,
        insufficientBalance: true,
        balance: readiness.balance,
        needed: ready.length,
        blocked,
        message:
          `크레딧이 부족합니다. (잔액 ${readiness.balance.toLocaleString("ko-KR")}건 / ` +
          `필요 ${ready.length.toLocaleString("ko-KR")}건)\n충전 후 다시 보내주세요.`,
      });
    }

    // ── 한 건씩 발송 ─────────────────────────────────────────
    // 주문서마다 변수(이름·금액·주문서id)가 달라 한 건씩 보낸다.
    const results: { id: string; ok: boolean; reason?: string }[] = [];
    for (const o of ready) {
      // 계좌 입금 주문서는 입금 요청 템플릿, 카드결제 주문서는 주문서 템플릿을 쓴다.
      // (입금 요청 템플릿이 아직 승인 전이면 getReadiness 가 주문서 템플릿으로 되돌린다)
      const r = await sendTemplatedAlimtalk({
        purpose:
          readinessByPurpose.get(purposeForOrder(o.orderType))?.purpose ?? SHOP_ORDER_PURPOSE,
        variables: buildVariablesForOrder(o, seller.shopName, bank),
        recipients: [{ phone: String(o.phone), name: String(o.name ?? "") }],
        sellerId: seller.id,
      });
      results.push({ id: o.id, ok: r.notified, reason: r.reason });

      if (r.notified) {
        await prisma.socialOrder
          .update({
            where: { id: o.id },
            data: { alimtalkSentAt: new Date(), alimtalkSentCount: { increment: 1 } },
          })
          .catch(() => {});
      }
      // 잔액이 도중에 바닥나면 남은 건은 시도하지 않는다
      if (r.blockedByBalance) break;
    }

    const sentCount = results.filter((r) => r.ok).length;
    const failed = results.filter((r) => !r.ok);

    return NextResponse.json({
      ok: sentCount > 0,
      sentCount,
      failCount: failed.length,
      failed,
      blocked,
      message:
        failed.length === 0
          ? `${sentCount}건 발송했습니다.`
          : `${sentCount}건 발송, ${failed.length}건 실패했습니다.`,
    });
  } catch (e: any) {
    console.error("[shop-orders alimtalk]", e?.message || e);
    return NextResponse.json({ error: "알림톡 발송에 실패했습니다." }, { status: 500 });
  }
}
