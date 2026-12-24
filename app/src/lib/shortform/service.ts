import "server-only";
// 숏폼 만들기·편집·렌더·상품 연결·공개·몰 신청 — 셀러/관리자 화면이 함께 쓰는 동작.
import { prisma } from "@/lib/prisma";
import { buildFfmpegPlan } from "./ffmpeg";
import { clampShortformDiscount } from "./pricing";
import { resolveLinkedProducts, ShortformError, uniqueShareCode } from "./server";
import { defaultEditSpec, SHORTFORM_LIMITS, validateEditSpec } from "./types";
import { dispatchRender, newJobId, type RenderResult } from "./worker";
import { callbackBase, workerMode } from "./config";
import { vodOwnerIds } from "./studio";

type Owner = { sellerId: string | null }; // null = 최고관리자(몰)

const clean = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

/** 영상 원본 확인: 자체 송출 VOD(IVS 녹화) 또는 미디어 라이브러리에 올린 영상만 */
export async function resolveSource(owner: Owner, source: { type: "VOD" | "UPLOAD"; id: string }) {
  if (source.type === "VOD") {
    if (!owner.sellerId) throw new ShortformError("방송 VOD는 셀러만 편집할 수 있어요.");
    const live = await prisma.liveStream.findFirst({
      where: { id: source.id, sellerId: { in: await vodOwnerIds(owner.sellerId) } },
      select: { id: true, title: true, platform: true, vodUrl: true, isVodSaved: true, startedAt: true, endedAt: true, thumbnailImage: true },
    });
    if (!live) throw new ShortformError("방송을 찾을 수 없어요.", 404);
    if (live.platform !== "IVS") throw new ShortformError("자체 송출 방송만 바로 편집할 수 있어요. YouTube 방송은 원본 파일을 올려서 편집해 주세요.");
    if (!live.vodUrl) throw new ShortformError("이 방송은 아직 VOD가 저장되지 않았어요. 방송 종료 후 몇 분 뒤 다시 시도해 주세요.");
    const dur = live.startedAt && live.endedAt ? Math.max(0, (live.endedAt.getTime() - live.startedAt.getTime()) / 1000) : null;
    return { sourceType: "VOD" as const, sourceId: live.id, sourceUrl: live.vodUrl, duration: dur, title: live.title, cover: live.thumbnailImage };
  }
  const media = await prisma.shortFormMedia.findFirst({ where: { id: source.id, sellerId: owner.sellerId } });
  if (!media) throw new ShortformError("올린 영상을 찾을 수 없어요.", 404);
  if (media.status !== "READY") throw new ShortformError("영상 올리기가 아직 끝나지 않았어요.");
  return { sourceType: "UPLOAD" as const, sourceId: media.id, sourceUrl: media.url, duration: media.durationSec, title: media.title, cover: null };
}

export async function createShortForm(owner: Owner, input: { source: { type: "VOD" | "UPLOAD"; id: string }; title?: string; segments?: { start: number; end: number }[] }) {
  const src = await resolveSource(owner, input.source);
  const spec = defaultEditSpec(src.duration);
  if (input.segments?.length) {
    const v = validateEditSpec({ ...spec, segments: input.segments }, src.duration);
    if (v.ok) spec.segments = v.spec.segments;
  }
  return prisma.shortForm.create({
    data: {
      sellerId: owner.sellerId,
      title: clean(input.title || src.title || "새 숏폼", SHORTFORM_LIMITS.maxTitle) || "새 숏폼",
      sourceType: src.sourceType,
      sourceId: src.sourceId,
      sourceUrl: src.sourceUrl,
      sourceDuration: src.duration,
      editSpec: JSON.stringify(spec),
      shareCode: await uniqueShareCode(),
      coverUrl: src.cover,
    },
  });
}

export async function saveShortFormDraft(id: string, owner: Owner, input: { title?: unknown; description?: unknown; editSpec?: unknown }) {
  const sf = await prisma.shortForm.findUnique({ where: { id } });
  if (!sf || sf.sellerId !== owner.sellerId) throw new ShortformError("숏폼을 찾을 수 없어요.", 404);
  if (sf.status === "PROCESSING") throw new ShortformError("영상을 만드는 중에는 고칠 수 없어요. 잠시 후 다시 시도해 주세요.", 409);
  const data: Record<string, unknown> = {};
  if (input.title !== undefined) {
    const t = clean(input.title, SHORTFORM_LIMITS.maxTitle);
    if (!t) throw new ShortformError("제목을 입력해 주세요.");
    data.title = t;
  }
  if (input.description !== undefined) data.description = clean(input.description, SHORTFORM_LIMITS.maxDescription) || null;
  if (input.editSpec !== undefined) {
    const v = validateEditSpec(input.editSpec, sf.sourceDuration);
    if (!v.ok) throw new ShortformError(v.error);
    if (v.spec.music) {
      const m = await prisma.shortFormMusic.findFirst({ where: { id: v.spec.music.id, isActive: true }, select: { id: true } });
      if (!m) throw new ShortformError("고른 배경음악을 더 이상 쓸 수 없어요. 다른 음악을 골라 주세요.");
    }
    data.editSpec = JSON.stringify(v.spec);
  }
  return prisma.shortForm.update({ where: { id }, data });
}

/** 숏폼 영상 만들기(렌더) 요청 — 앱 서버가 아닌 영상 작업 공간에서 처리 */
export async function requestRender(id: string, owner: Owner) {
  const sf = await prisma.shortForm.findUnique({ where: { id } });
  if (!sf || sf.sellerId !== owner.sellerId) throw new ShortformError("숏폼을 찾을 수 없어요.", 404);
  if (sf.status === "PROCESSING") throw new ShortformError("이미 영상을 만드는 중이에요.", 409);
  let spec: unknown;
  try {
    spec = JSON.parse(sf.editSpec || "null");
  } catch {
    spec = null;
  }
  const v = validateEditSpec(spec, sf.sourceDuration);
  if (!v.ok) throw new ShortformError(v.error);
  const music = v.spec.music ? await prisma.shortFormMusic.findFirst({ where: { id: v.spec.music.id, isActive: true } }) : null;
  if (v.spec.music && !music) throw new ShortformError("고른 배경음악을 더 이상 쓸 수 없어요.");
  const jobId = newJobId("r");
  // 동시 요청 막기: PROCESSING 이 아닐 때만 바꾼다
  const claimed = await prisma.shortForm.updateMany({
    where: { id, status: { not: "PROCESSING" } },
    data: { status: "PROCESSING", renderJobId: jobId, renderError: null },
  });
  if (!claimed.count) throw new ShortformError("이미 영상을 만드는 중이에요.", 409);
  // 외부 작업자(Lambda)는 우리 서버 상대 주소(/uploads/…)를 못 읽으므로 전체 주소로 바꾼다(로컬 작업자는 그대로 파일로 읽음).
  const abs = (u: string | null) => (u && u.startsWith("/") && workerMode() === "lambda" ? callbackBase() + u : u);
  const opts = { spec: v.spec, sourceUrl: abs(sf.sourceUrl)!, musicUrl: abs(music?.url ?? null) };
  try {
    await dispatchRender({
      jobId,
      shortFormId: id,
      sourceUrl: opts.sourceUrl,
      plans: { withAudio: buildFfmpegPlan({ ...opts, hasAudio: true }), silent: buildFfmpegPlan({ ...opts, hasAudio: false }) },
      onLocalDone: async (r) => {
        await completeRender(r);
      },
    });
  } catch (e) {
    await prisma.shortForm.update({ where: { id }, data: { status: "FAILED", renderError: (e as Error).message.slice(0, 500) } });
    throw new ShortformError((e as Error).message, 503);
  }
  return { jobId };
}

/** 작업 완료(작업자 알림 또는 로컬 작업자) → 결과 저장. 같은 작업의 중복 알림은 한 번만 반영한다. */
export async function completeRender(r: RenderResult) {
  const sf = await prisma.shortForm.findFirst({ where: { renderJobId: r.jobId }, select: { id: true, status: true, sellerId: true, mallStatus: true, renderedAt: true } });
  if (!sf || sf.status !== "PROCESSING") return false;
  if (!r.ok || !r.videoUrl) {
    await prisma.shortForm.update({ where: { id: sf.id }, data: { status: "FAILED", renderError: (r.error || "영상 만들기에 실패했어요.").slice(0, 500) } });
    return true;
  }
  await prisma.shortForm.update({
    where: { id: sf.id },
    data: {
      status: "READY", videoUrl: r.videoUrl, coverUrl: r.coverUrl ?? undefined, durationSec: r.durationSec ?? undefined, renderedAt: new Date(), renderError: null,
      // 몰 노출 승인 뒤 셀러가 영상을 다시 만들면 바뀐 영상으로 다시 심사받는다(관리자 몰 숏폼은 해당 없음)
      ...(sf.sellerId && sf.mallStatus === "APPROVED" && sf.renderedAt ? { mallStatus: "PENDING" as const, mallRequestedAt: new Date(), mallReviewedAt: null } : {}),
    },
  });
  return true;
}

export type LinkInput = { kind: string; productId: string; discountRate?: unknown; costPrice?: unknown; showAtSec?: unknown };

/** 연결 상품 저장 — 판매 가능 여부·소유권을 확인하고 할인율은 마진 상한 안으로 맞춘다. */
export async function setShortFormProducts(id: string, owner: Owner, input: LinkInput[]) {
  const sf = await prisma.shortForm.findUnique({ where: { id }, select: { id: true, sellerId: true, durationSec: true, sourceDuration: true } });
  if (!sf || sf.sellerId !== owner.sellerId) throw new ShortformError("숏폼을 찾을 수 없어요.", 404);
  if (!Array.isArray(input)) throw new ShortformError("상품 정보가 올바르지 않아요.");
  if (input.length > SHORTFORM_LIMITS.maxProducts) throw new ShortformError(`상품은 최대 ${SHORTFORM_LIMITS.maxProducts}개까지 연결할 수 있어요.`);
  const seen = new Set<string>();
  const rows: { kind: string; productId: string; discountRate: number | null; costPrice: number | null; showAtSec: number | null; sortOrder: number }[] = [];
  for (const [i, raw] of input.entries()) {
    const kind = String(raw?.kind ?? "");
    const productId = String(raw?.productId ?? "").slice(0, 64);
    if (!["PRODUCT", "DIRECT", "MALL"].includes(kind) || !productId) throw new ShortformError("상품 정보가 올바르지 않아요.");
    if (seen.has(kind + productId)) continue;
    seen.add(kind + productId);
    if (kind === "DIRECT") {
      if (!owner.sellerId) throw new ShortformError("몰 숏폼에는 몰 상품만 연결할 수 있어요.");
      const d = await prisma.directProduct.findFirst({ where: { id: productId, sellerId: owner.sellerId }, select: { id: true } });
      if (!d) throw new ShortformError("내 일반상품만 연결할 수 있어요.");
    } else if (kind === "PRODUCT") {
      if (!owner.sellerId) throw new ShortformError("몰 숏폼에는 몰 상품만 연결할 수 있어요.");
      const p = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, sellerId: true, isLiveOnly: true } });
      if (!p) throw new ShortformError("상품을 찾을 수 없어요.");
      if (p.isLiveOnly) throw new ShortformError("방송 전용 상품은 숏폼에 연결할 수 없어요. 정식 상품으로 바꾼 뒤 연결해 주세요.");
      if (p.sellerId !== owner.sellerId) {
        const inShop = await prisma.sellerShopProduct.findFirst({ where: { sellerId: owner.sellerId, productId, isApproved: true, isActive: true }, select: { id: true } });
        if (!inShop) throw new ShortformError("내 셀러샵에 승인된 상품만 연결할 수 있어요.");
      }
    } else {
      const m = await prisma.mallProduct.findUnique({ where: { id: productId }, select: { id: true } }).catch(() => null);
      if (!m) throw new ShortformError("몰 상품을 찾을 수 없어요.");
    }
    const cost = raw?.costPrice === undefined || raw?.costPrice === null || raw?.costPrice === "" ? null : Number(raw.costPrice);
    if (cost !== null && (!Number.isFinite(cost) || cost < 0 || cost > 100_000_000)) throw new ShortformError("원가를 올바르게 입력해 주세요.");
    const at = raw?.showAtSec === undefined || raw?.showAtSec === null || raw?.showAtSec === "" ? null : Number(raw.showAtSec);
    rows.push({
      kind,
      productId,
      discountRate: null,
      costPrice: cost,
      showAtSec: at !== null && Number.isFinite(at) && at >= 0 ? Math.min(at, SHORTFORM_LIMITS.maxTotalSec) : null,
      sortOrder: i,
    });
    (rows[rows.length - 1] as any)._wanted = raw?.discountRate;
  }
  // 할인율은 현재 가격·마진으로 다시 계산한 상한 안으로
  const views = await resolveLinkedProducts(
    owner.sellerId,
    rows.map((r, i) => ({ id: "tmp" + i, kind: r.kind, productId: r.productId, discountRate: null, costPrice: r.costPrice, showAtSec: r.showAtSec, sortOrder: r.sortOrder })),
  );
  rows.forEach((r, i) => {
    const v = views[i];
    const wanted = Number((r as any)._wanted);
    if (!Number.isFinite(wanted) || wanted <= 0 || v.maxDiscount <= 0) r.discountRate = null;
    else r.discountRate = Math.min(Math.floor(wanted * 10) / 10, v.maxDiscount);
    delete (r as any)._wanted;
  });
  await prisma.$transaction([
    prisma.shortFormProduct.deleteMany({ where: { shortFormId: id } }),
    ...rows.map((r) => prisma.shortFormProduct.create({ data: { shortFormId: id, ...r } })),
  ]);
  return prisma.shortFormProduct.findMany({ where: { shortFormId: id }, orderBy: { sortOrder: "asc" } });
}

export async function setPublished(id: string, owner: Owner, published: boolean) {
  const sf = await prisma.shortForm.findUnique({ where: { id }, select: { sellerId: true, status: true, videoUrl: true, publishedAt: true } });
  if (!sf || sf.sellerId !== owner.sellerId) throw new ShortformError("숏폼을 찾을 수 없어요.", 404);
  if (published && (sf.status !== "READY" || !sf.videoUrl)) throw new ShortformError("영상을 다 만든 뒤에 공개할 수 있어요.");
  return prisma.shortForm.update({ where: { id }, data: { isPublished: published, publishedAt: published ? sf.publishedAt ?? new Date() : sf.publishedAt } });
}

export async function requestMall(id: string, owner: Owner) {
  if (!owner.sellerId) throw new ShortformError("셀러만 신청할 수 있어요.");
  const sf = await prisma.shortForm.findUnique({ where: { id }, include: { products: true } });
  if (!sf || sf.sellerId !== owner.sellerId) throw new ShortformError("숏폼을 찾을 수 없어요.", 404);
  if (sf.status !== "READY" || !sf.isPublished) throw new ShortformError("공개한 숏폼만 몰 노출을 신청할 수 있어요.");
  if (!sf.products.some((p) => p.kind === "MALL")) throw new ShortformError("몰에서는 몰 상품만 살 수 있어요. 몰 상품을 하나 이상 연결해 주세요.");
  if (sf.mallStatus === "PENDING" || sf.mallStatus === "APPROVED") return sf;
  return prisma.shortForm.update({ where: { id }, data: { mallStatus: "PENDING", mallRequestedAt: new Date(), mallRejectReason: null } });
}

export { clampShortformDiscount };
