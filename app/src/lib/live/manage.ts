import { LIVE_SLOGAN_MAX, normalizeLiveSlogan } from "@/lib/live/share";
import { NextResponse } from "next/server";
import { integrationNotReady } from "@/lib/integrations";
import { liveProductProblemMessage } from "@/lib/productAccess";
import { lockLiveProducts } from "@/lib/live/productLock";
import { rememberFeatured } from "@/lib/live/productHistory";
import { notifyLiveProducts } from "@/lib/live/productEvents";
import { livePriceInputProblem, livePriceToSave, hasLivePriceInput } from "@/lib/live/priceServer";
import { prisma } from "@/lib/prisma";
import { detectLivePlatform, isFacebookUrl } from "@/lib/livePlatform";
import { ensureSellerIvsChannel, isIvsConfigured } from "@/lib/ivs";
import { alertKeyChangedOnCreate, pendingKeyChange } from "@/lib/live/pointAlerts";
import { IVS_PLATFORM } from "@/lib/ivsRatesShared";
import { canIssueSellerStreamKey } from "@/lib/livePoints";
import { debtBlockMessage, debtOf } from "@/lib/live/pointDebt";
import { checkAppearSeller, LiveChannelError, personalLiveBlock, setAppearance, syncChannelOf } from "@/lib/liveChannel";

// B방식(OBS/PRISM → YouTube 송출)용 고정 RTMP 서버 주소
export const YOUTUBE_RTMP_URL = "rtmp://a.rtmp.youtube.com/live2";

function generateShareCode(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let code = "";
  for (let i = 0; i < 8; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

// datetime-local 값은 timezone 정보가 없어 Node.js 에서 UTC 로 해석됨.
// 셀러는 KST 기준으로 입력하므로 +09:00 을 명시해 파싱한다.
export function parseKstDateTime(value: string | null | undefined): Date | null {
  if (!value) return null;
  const hasTimezone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(value);
  if (hasTimezone) return new Date(value);
  const withSeconds = /T\d{2}:\d{2}:\d{2}/.test(value) ? value : `${value}:00`;
  return new Date(`${withSeconds}+09:00`);
}

// 예약 시간이 이미 지났는가(기기 시계 차이를 생각해 5분 여유) — 2026-12-17
const SCHEDULE_PAST_SLACK_MS = 5 * 60_000;
export function scheduledInPast(at: Date): boolean {
  return at.getTime() < Date.now() - SCHEDULE_PAST_SLACK_MS;
}

// 호출자가 확인한 셀러 ID만 받는다. 웹과 앱은 같은 소속·송출 포인트·상품 검증을 사용한다.
export async function createSellerLive(sellerId: string, body: Record<string, any>, mobile = false) {
  // 2026-12-08 K 라이브 박스: 소속 파트너·에이전시가 개인 방송을 꺼 두었으면 만들 수 없다 / 채널 방송실이면 진행 셀러 확인
  const personalBlock = await personalLiveBlock(sellerId);
  if (personalBlock) return NextResponse.json({ error: personalBlock }, { status: 403 });
  await syncChannelOf(sellerId); // 방송실이면 채널 스튜디오 설정을 먼저 맞춘다(2026-12-08 2차)
  let appear: Awaited<ReturnType<typeof checkAppearSeller>> = null;
  try {
    appear = await checkAppearSeller(sellerId, body.appearSellerId);
  } catch (e) {
    if (e instanceof LiveChannelError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  // 방송 제목 길이(2026-12-03 — 너무 길면 이유 없이 실패하던 문제)
  const titleText = typeof body.title === "string" ? body.title.trim() : "";
  if (titleText.length > 100) return NextResponse.json({ error: "방송 제목은 100자까지 넣을 수 있어요." }, { status: 400 });
  if (body.shareSlogan != null && typeof body.shareSlogan !== "string") {
    return NextResponse.json({ error: "공유 카드 슬로건을 글자로 입력해 주세요." }, { status: 400 });
  }
  const shareSlogan = normalizeLiveSlogan(body.shareSlogan);
  if (shareSlogan.length > LIVE_SLOGAN_MAX) {
    return NextResponse.json({ error: `공유 카드 슬로건은 ${LIVE_SLOGAN_MAX}자까지 넣을 수 있어요.` }, { status: 400 });
  }
  // 같은 상품이 두 번 와도 한 번만 올린다
  if (Array.isArray(body.productIds)) body.productIds = Array.from(new Set(body.productIds.map((x: unknown) => String(x)).filter(Boolean)));

  let shareCode = generateShareCode();
  while (await prisma.liveStream.findUnique({ where: { shareCode } })) {
    shareCode = generateShareCode();
  }

  // 외부 플랫폼: YOUTUBE | FACEBOOK | INSTAGRAM | TIKTOK, 자체 송출: IVS(유료 셀러만)
  // 링크를 넣으면 링크로 서비스를 정한다(셀러는 링크 칸 하나에 YouTube·Facebook 링크를 넣는다 — 2026-11-30)
  const allowedPlatforms = ["YOUTUBE", "FACEBOOK", "INSTAGRAM", "TIKTOK", IVS_PLATFORM] as const;
  let platform: string | null = typeof body.platform === "string" && (allowedPlatforms as readonly string[]).includes(body.platform)
    ? body.platform
    : null;
  const isIvs = platform === IVS_PLATFORM;
  const externalUrl = !isIvs && typeof body.externalUrl === "string" && body.externalUrl.trim().length > 0
    ? body.externalUrl.trim()
    : null;
  if (externalUrl && externalUrl.length > 1000) return NextResponse.json({ error: "방송 링크가 너무 길어요. 주소를 다시 확인해 주세요." }, { status: 400 });
  const detectedPlatform = externalUrl ? detectLivePlatform(externalUrl) : null;
  if (detectedPlatform) platform = detectedPlatform;
  if (platform === "FACEBOOK" && externalUrl && !isFacebookUrl(externalUrl)) {
    return NextResponse.json({ error: "Facebook 방송 링크가 아니에요. 주소를 다시 확인해 주세요." }, { status: 400 });
  }
  // YouTube 라이브(B방식): 셀러가 입력한 YouTube 스트림 키 + 유튜브 고정 RTMP 서버 저장
  const isYoutube = platform === "YOUTUBE";
  const youtubeStreamKey = typeof body.streamKey === "string" && body.streamKey.trim().length > 0
    ? body.streamKey.trim()
    : null;

  // 라이브에 올릴 상품 확인 (2026-11-26) — 본인 등록 상품 또는 승인된 내 샵 상품만
  if (Array.isArray(body.productIds) && body.productIds.length > 0) {
    const productError = await liveProductProblemMessage(sellerId, body.productIds);
    if (productError) return NextResponse.json({ error: productError }, { status: 400 });
    // 방송 특가 확인 (2026-12-02) — 판매가보다 낮은지, 옵션가가 같은 상품인지, 공급가 아래로 내려가지 않는지
    const priceError = await livePriceInputProblem(sellerId, body.productIds, body.livePrices);
    if (priceError) return NextResponse.json({ error: priceError }, { status: 400 });
  }

  // 자체 송출(IVS): 포인트가 있는 셀러만. 셀러 채널(1개 재사용)의 RTMPS 주소·스트림 키를 라이브에 복사해 송출 설정에 보여 준다.
  // 2026-12-16: 자체 송출·유튜브 키 방식이 아닌 외부 방송(Facebook 등)에는 쓰지 않는 송출 주소·가짜 키를 저장하지 않는다
  let rtmpUrl: string | null = isYoutube ? YOUTUBE_RTMP_URL : null;
  let keyChangedAt: number | null = null;
  let streamKey: string | null = isYoutube ? youtubeStreamKey : null;
  // 전용 개발 서버에서만 키 없는 예정 방송으로 웹·앱 편집과 카메라 연습을 허용한다.
  // 송출 요청은 lease에서 독립적으로 IVS 연결과 포인트를 검사한다.
  const rehearsal = process.env.NODE_ENV === "development" && !isIvsConfigured();
  if (isIvs && !rehearsal) {
    if (!isIvsConfigured()) return integrationNotReady("ivs", "SELLER");
    const issuable = await canIssueSellerStreamKey(sellerId);
    if (!issuable.ok) {
      if (debtOf(issuable.balance)) return NextResponse.json({ error: debtBlockMessage(debtOf(issuable.balance), issuable.minStartPoints) }, { status: 402 });
      return NextResponse.json({ error: `자체 송출 포인트가 부족합니다. (최소 ${issuable.minStartPoints.toLocaleString()}P 필요) 방송 관리의 [충전 요청]을 누르거나 K 라이브 박스 고객센터에 포인트 충전을 요청한 뒤 만들어 주세요.` }, { status: 402 });
    }
    try {
      const ch = await ensureSellerIvsChannel(sellerId);
      rtmpUrl = ch.ingestUrl;
      streamKey = ch.streamKey;
      // 2026-12-20 키가 바뀐 뒤 아직 새 키로 방송하지 않았으면 새 라이브를 만들 때도 안내한다
      keyChangedAt = await pendingKeyChange(sellerId).catch(() => null);
    } catch (e: any) {
      return NextResponse.json({ error: `송출 채널 준비 실패: ${e?.message || e}` }, { status: 500 });
    }
  }

  // 함께 만드는 쿠폰 확인 (2026-12-03) — 쿠폰 따로 만들기(seller/live/[id]/coupon)와 같은 규칙
  if (body.coupon?.code && body.coupon?.discountValue) {
    const v = parseFloat(body.coupon.discountValue);
    if (!(v > 0)) return NextResponse.json({ error: "쿠폰 할인 값을 확인해 주세요." }, { status: 400 });
    if (body.coupon.discountType !== "AMOUNT" && v > 100) {
      return NextResponse.json({ error: "정률 할인은 100%를 초과할 수 없습니다." }, { status: 400 });
    }
    // 이미 쓰인 쿠폰 코드면 방송을 만들기 전에 막는다(예전에는 방송만 만들어지고 오류가 났다)
    const dupCode = await prisma.liveCoupon.findUnique({ where: { code: String(body.coupon.code).toUpperCase() }, select: { id: true } });
    if (dupCode) return NextResponse.json({ error: "이미 사용 중인 쿠폰 코드입니다. 다른 코드를 넣어 주세요." }, { status: 409 });
  }

  // 2026-12-17: 이미 지난 예약 시간은 받지 않는다(화면 선택기와 같은 규칙, 몇 분 여유)
  const createScheduledAt = parseKstDateTime(body.scheduledAt);
  if (createScheduledAt) {
    if (!Number.isFinite(createScheduledAt.getTime())) return NextResponse.json({ error: "예약 시간을 다시 골라 주세요." }, { status: 400 });
    if (scheduledInPast(createScheduledAt)) return NextResponse.json({ error: "이미 지난 시간이에요. 예약 시간을 다시 골라 주세요." }, { status: 400 });
  }

  const live = await prisma.$transaction(async tx => {
    const live = await tx.liveStream.create({
      data: {
        sellerId,
        title: titleText || "새 라이브",
        shareSlogan: shareSlogan || null,
        description: body.description || null,
        thumbnailImage: body.thumbnailImage || null,
        scheduledAt: createScheduledAt,
        platform,
        externalUrl,
        shareCode,
        rtmpUrl,
        streamKey,
      },
    });

    // 채널 방송의 진행 셀러
    if (appear) await setAppearance(live.id, appear.slot, appear.appearSellerId, tx);

    // 상품 추가
    if (body.productIds?.length > 0) {
      await tx.liveStreamProduct.createMany({
        data: body.productIds.map((pid: string, idx: number) => ({
          liveStreamId: live.id,
          productId: pid,
          sortOrder: idx,
          livePrice: livePriceToSave(body.livePrices?.[pid]),
          // 처음에는 첫 상품만 '지금 소개 중'(예전에는 전부 켜져 모든 상품에 LIVE 표시가 붙었다)
          isActive: idx === 0,
          isVisible: true,
        })),
      });
    }

    // 쿠폰 생성 (코드와 할인값이 있을 때만)
    if (body.coupon?.code && body.coupon?.discountValue) {
      await tx.liveCoupon.create({
        data: {
          liveStreamId: live.id,
          code: String(body.coupon.code).toUpperCase(),
          discountType: body.coupon.discountType === "AMOUNT" ? "AMOUNT" : "PERCENT",
          discountValue: parseFloat(body.coupon.discountValue),
          validDays: parseInt(body.coupon.validDays) || 7,
          maxCount: body.coupon.maxCount ? parseInt(body.coupon.maxCount) : null,
          minOrderAmount: body.coupon.minOrderAmount ? parseFloat(body.coupon.minOrderAmount) : null,
        },
      });
    }
    return live;
  });

  if (keyChangedAt) await alertKeyChangedOnCreate(sellerId, live.id, live.title).catch(() => {});
  // 기기에는 송출 키를 넘기지 않는다. 송출 시작 시 별도 검증을 거쳐 제공한다.
  if (mobile) return NextResponse.json({ liveId: live.id, title: live.title });
  return NextResponse.json({ live, keyChanged: keyChangedAt ? { at: keyChangedAt } : null });
}

export async function updateSellerLiveProducts(sellerId: string, body: Record<string, any>) {
  const { liveId, productIds, livePrices, visible } = body;
  if (!Array.isArray(productIds)) return NextResponse.json({ error: "상품 목록을 확인해 주세요." }, { status: 400 });
  // 방송 상품 저장 (2026-12-02) — 있는 줄은 고쳐 쓰고, 빠진 상품만 지우고, 새 상품만 만든다.
  //  · livePrices 에 그 상품 값이 오면 그 값으로(빈 칸·0 = 특가 지움), 안 오면 기존 특가를 그대로 둔다
  // 2026-12-03
  //  · '지금 소개 중'(isActive)·노출 스위치(isVisible)는 저장해도 그대로 둔다(예전에는 전부 켜졌다)
  //  · visible 에 그 상품 값이 오면 노출 스위치를 그 값으로 저장한다. 새 상품은 켜짐
  //  · 올릴 수 있는지 확인은 새로 넣는 상품만 한다 — 이미 올라가 있다가 판매 중지·품절된 상품 때문에 저장이 막히지 않게
  //    (그런 상품은 시청 화면에 '판매 종료·품절'로 보인다)
  const ids: string[] = Array.from(new Set((Array.isArray(productIds) ? productIds : []).map((x: unknown) => String(x)).filter(Boolean)));
  const priceMap: Record<string, unknown> = livePrices && typeof livePrices === "object" ? livePrices : {};
  const visibleMap: Record<string, unknown> = visible && typeof visible === "object" ? visible : {};
  const feature = body.featuredProductId;
  const result = await prisma.$transaction(async tx => {
    const status = await lockLiveProducts(tx, liveId, sellerId);
    if (status !== "LIVE" && (status !== "SCHEDULED" || feature != null)) {
      return NextResponse.json({ error: "방송 상태를 다시 확인해 주세요." }, { status: 409 });
    }
    const existing = await tx.liveStreamProduct.findMany({
      where: { liveStreamId: liveId }, orderBy: { sortOrder: "asc" },
      select: { productId: true, livePrice: true, isActive: true, isVisible: true },
    });
    const before = body.initialProducts;
    const changes = new Set<string>();
    if (before !== undefined || body.initialProductIds !== undefined) {
      if (!Array.isArray(before)) changes.add("편집 화면 버전");
      else {
        if (before.length !== existing.length) changes.add("상품 수");
        existing.forEach((row, index) => {
          const initial = before[index];
          if (row.productId !== initial?.id) { changes.add("상품 목록·순서"); return; }
          if (row.isVisible !== initial.visible) changes.add("노출 상태");
          if (row.isActive !== initial.active) changes.add("소개 상품");
          if ((row.livePrice == null ? null : Number(row.livePrice)) !== initial.price) changes.add("방송 특가");
        });
      }
    }
    if (changes.size) {
      return NextResponse.json({
        error: `${[...changes].join(", ")} 변경으로 저장하지 못했어요. 입력 내용을 확인한 뒤 상품 관리를 다시 열어 주세요.`,
      }, { status: 409 });
    }
    const existingByProduct = new Map(existing.map((r) => [r.productId, r]));
    const newIds = ids.filter((pid) => !existingByProduct.has(pid));
    if (newIds.length > 0) {
      const productError = await liveProductProblemMessage(sellerId, newIds);
      if (productError) return NextResponse.json({ error: productError }, { status: 400 });
    }
    const hasInput = (pid: string) => Object.prototype.hasOwnProperty.call(priceMap, pid);
    // 저장될 최종 특가(새 입력 또는 유지되는 기존 값)를 같은 규칙으로 확인한다
    const finalPrices: Record<string, unknown> = {};
    for (const pid of ids) {
      if (hasInput(pid)) { if (hasLivePriceInput(priceMap[pid])) finalPrices[pid] = priceMap[pid]; }
      else if (existingByProduct.get(pid)?.livePrice != null) finalPrices[pid] = Number(existingByProduct.get(pid)!.livePrice);
    }
    const priceError = await livePriceInputProblem(sellerId, ids, finalPrices);
    if (priceError) return NextResponse.json({ error: priceError }, { status: 400 });
    const visibleOf = (pid: string) => {
      if (Object.prototype.hasOwnProperty.call(visibleMap, pid)) return Boolean(visibleMap[pid]);
      return existingByProduct.get(pid)?.isVisible ?? true;
    };
    if (feature != null && (!ids.includes(feature) || !visibleOf(feature))) {
      return NextResponse.json({ error: "노출을 켠 방송 상품만 소개할 수 있어요." }, { status: 400 });
    }
    const activeId = feature === undefined ? existing.find(row => row.isActive)?.productId : feature;
    const current = existing.find(row => row.isActive && row.isVisible);
    if (status === "LIVE" && current && (current.productId !== activeId || !ids.includes(current.productId) || !visibleOf(current.productId))) {
      await rememberFeatured(tx, liveId);
    }
    await tx.liveStreamProduct.deleteMany({ where: { liveStreamId: liveId, productId: { notIn: ids } } });
    await Promise.all(ids.map((pid, idx) => {
      const vis = visibleOf(pid);
      const data = { sortOrder: idx, livePrice: livePriceToSave(finalPrices[pid]), isVisible: vis, isActive: vis && activeId === pid };
      return tx.liveStreamProduct.upsert({
        where: { liveStreamId_productId: { liveStreamId: liveId, productId: pid } },
        update: data,
        create: { liveStreamId: liveId, productId: pid, ...data },
      });
    }));
    return NextResponse.json({ success: true });
  });
  if (result.ok) notifyLiveProducts(liveId);
  return result;
}
