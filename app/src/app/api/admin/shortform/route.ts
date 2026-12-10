// 최고관리자 숏폼 관리 — 몰 노출 승인/반려, 몰 진열 순서, 전체 현황, YouTube 쿼터 사용량
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, resolveLinkedProducts, shortformDemo, shortformErrorResponse, ShortformError } from "@/lib/shortform/server";
import { readOnlyGuard } from "@/lib/shortform/studio";
import { quotaSnapshot } from "@/lib/youtube/quota";

export const dynamic = "force-dynamic";

const STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;

export async function GET(req: NextRequest) {
  try {
    await requireAdmin();
    const quota = await quotaSnapshot().catch(() => null);
    if (await shortformDemo()) return NextResponse.json({ demo: true, items: [], overview: null, quota });
    const status = (STATUSES as readonly string[]).includes(req.nextUrl.searchParams.get("status") ?? "") ? (req.nextUrl.searchParams.get("status") as (typeof STATUSES)[number]) : "PENDING";
    const rows = await prisma.shortForm.findMany({
      where: { mallStatus: status, sellerId: { not: null } },
      orderBy: status === "APPROVED" ? [{ mallSortOrder: "asc" }, { mallReviewedAt: "desc" }] : [{ mallRequestedAt: "desc" }],
      take: 200,
      include: { products: { orderBy: { sortOrder: "asc" } } },
    });
    const sellerIds = [...new Set(rows.map((r) => r.sellerId!))];
    const sellers = await prisma.sellerProfile.findMany({ where: { id: { in: sellerIds } }, select: { id: true, shopName: true, slug: true } });
    const smap = new Map(sellers.map((s) => [s.id, s]));
    const items = await Promise.all(
      rows.map(async (r) => {
        const products = await resolveLinkedProducts(r.sellerId, r.products);
        return {
          id: r.id, title: r.title, description: r.description, videoUrl: r.videoUrl, coverUrl: r.coverUrl, durationSec: r.durationSec, status: r.status, isPublished: r.isPublished,
          mallStatus: r.mallStatus, mallRequestedAt: r.mallRequestedAt, mallReviewedAt: r.mallReviewedAt, mallRejectReason: r.mallRejectReason, mallSortOrder: r.mallSortOrder,
          seller: smap.get(r.sellerId!) ?? null,
          mallProducts: products.filter((p) => p.kind === "MALL").map((p) => ({ name: p.name, price: p.price, available: p.available })),
          otherProducts: products.filter((p) => p.kind !== "MALL").length,
          stats: { views: r.viewCount, clicks: r.clickCount, orders: r.orderCount, likes: r.likeCount },
        };
      }),
    );
    const [counts, totals, adminCount] = await Promise.all([
      prisma.shortForm.groupBy({ by: ["mallStatus"], _count: { _all: true }, where: { sellerId: { not: null } } }),
      prisma.shortForm.aggregate({ _count: { _all: true }, _sum: { viewCount: true, clickCount: true, orderCount: true, likeCount: true, watchSeconds: true, completeCount: true } }),
      prisma.shortForm.count({ where: { sellerId: null } }),
    ]);
    const published = await prisma.shortForm.count({ where: { isPublished: true, status: "READY" } });
    return NextResponse.json({
      demo: false,
      items,
      counts: Object.fromEntries(counts.map((c) => [c.mallStatus, c._count._all])),
      overview: {
        total: totals._count._all, published, adminShorts: adminCount,
        views: totals._sum.viewCount ?? 0, clicks: totals._sum.clickCount ?? 0, orders: totals._sum.orderCount ?? 0, likes: totals._sum.likeCount ?? 0,
        watchSeconds: totals._sum.watchSeconds ?? 0, completes: totals._sum.completeCount ?? 0,
      },
      quota,
    });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), id: z.string().min(1) }),
  z.object({ action: z.literal("reject"), id: z.string().min(1), reason: z.string().trim().min(1, "반려 사유를 입력해 주세요.").max(200) }),
  z.object({ action: z.literal("unapprove"), id: z.string().min(1), reason: z.string().trim().max(200).optional() }),
  z.object({ action: z.literal("sort"), ids: z.array(z.string().min(1)).max(500) }),
]);

export async function POST(req: NextRequest) {
  try {
    await requireAdmin();
    readOnlyGuard(await shortformDemo());
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new ShortformError(parsed.error.issues[0]?.message ?? "요청이 올바르지 않아요.");
    const b = parsed.data;
    if (b.action === "sort") {
      await prisma.$transaction(b.ids.map((id, i) => prisma.shortForm.updateMany({ where: { id, mallStatus: "APPROVED" }, data: { mallSortOrder: i } })));
      return NextResponse.json({ ok: true });
    }
    const sf = await prisma.shortForm.findUnique({ where: { id: b.id }, select: { id: true, sellerId: true, status: true, isPublished: true, mallStatus: true } });
    if (!sf || !sf.sellerId) throw new ShortformError("숏폼을 찾을 수 없어요.", 404);
    if (b.action === "approve") {
      if (sf.status !== "READY" || !sf.isPublished) throw new ShortformError("완성되고 셀러가 공개한 숏폼만 승인할 수 있어요.");
      const top = await prisma.shortForm.aggregate({ _min: { mallSortOrder: true }, where: { mallStatus: "APPROVED" } });
      await prisma.shortForm.update({ where: { id: sf.id }, data: { mallStatus: "APPROVED", mallReviewedAt: new Date(), mallRejectReason: null, mallSortOrder: (top._min.mallSortOrder ?? 0) - 1 } });
    } else if (b.action === "reject") {
      await prisma.shortForm.update({ where: { id: sf.id }, data: { mallStatus: "REJECTED", mallReviewedAt: new Date(), mallRejectReason: b.reason } });
    } else {
      await prisma.shortForm.update({ where: { id: sf.id }, data: { mallStatus: "REJECTED", mallReviewedAt: new Date(), mallRejectReason: b.reason || "몰 노출이 중단됐어요." } });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
