import { cache } from "react";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import {
  ApplyError,
  approveApplicationIn,
  rejectApplicationIn,
} from "@/lib/accountApply";
import { sellerApprovalProfile } from "./sellerApprovalProfile";
import { resolveAgencyJoinCode } from "@/lib/partnerAgency";
import { forgetAccountState } from "@/lib/sessionGuard";
import {
  writeAdminNotifications,
  writeNotifications,
} from "@/lib/notifications";
import {
  type RequestKind,
  type ReviewItem,
  type ReviewData,
  requestLabels,
  reviewPath,
} from "./sellerReviewTypes";
type Db = Prisma.TransactionClient;
type Viewer = {
  id: string;
  role: string;
  impersonating?: unknown;
  channelBack?: unknown;
  channelSlotNo?: unknown;
  mustResetPassword?: boolean;
};
type Scope = {
  role: "ADMIN" | "PARTNER" | "AGENCY";
  id: string;
  userId: string;
};
const denied = () =>
  new ApplyError("승인 권한이 없거나 소속이 변경됐습니다.", 403);
const stale = () =>
  new ApplyError(
    "이미 처리했거나 신청 정보가 변경됐습니다. 목록을 새로고침해 주세요.",
    409,
  );
export async function reviewScope(db: Db, viewer: Viewer): Promise<Scope> {
  if (
    !viewer?.id ||
    viewer.impersonating ||
    viewer.channelBack ||
    viewer.channelSlotNo ||
    viewer.mustResetPassword
  )
    throw denied();
  const u = await db.user.findUnique({
    where: { id: viewer.id },
    select: { id: true, role: true, isActive: true, mustResetPassword: true },
  });
  if (!u?.isActive || u.mustResetPassword || viewer.role !== u.role)
    throw denied();
  if (u.role === "SUPER_ADMIN")
    return { role: "ADMIN", id: u.id, userId: u.id };
  if (u.role === "MIDDLE_ADMIN") {
    const p = await db.middleAdminProfile.findUnique({
      where: { userId: u.id },
      select: { id: true, isActive: true, isApproved: true },
    });
    if (p?.isActive && p.isApproved)
      return { role: "PARTNER", id: p.id, userId: u.id };
  }
  if (u.role === "BUYER") {
    const a = await db.kliveboxAgencyAccount.findUnique({
      where: { userId: u.id },
    });
    if (
      a?.status === "APPROVED" &&
      (await db.mallAgency.count({ where: { id: a.agencyId, isActive: true } }))
    )
      return { role: "AGENCY", id: a.agencyId, userId: u.id };
  }
  throw denied();
}
type Affiliation = { partnerId: string | null; agencyId: string | null };
function allowed(scope: Scope, row: Affiliation) {
  return (
    scope.role === "ADMIN" ||
    (scope.role === "PARTNER" ? row.partnerId : row.agencyId) === scope.id
  );
}
const selectUser = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  isActive: true,
} as const;
type Candidate = Affiliation & {
  userId: string;
  kind: RequestKind;
  submittedAt: Date;
  sellerId: string | null;
  name: string;
  email: string;
  phone: string;
  shop: string;
  channel?: string;
  detail?: string;
  source?: string;
};
function keyFor(r: Candidate) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        r.kind,
        r.userId,
        r.sellerId,
        r.submittedAt,
        r.partnerId,
        r.agencyId,
        r.name,
        r.email,
        r.phone,
        r.shop,
        r.channel,
        r.detail,
      ]),
    )
    .digest("hex");
}
function info(raw: string | null): Record<string, string> {
  try {
    const data = JSON.parse(raw || "{}");
    return Object.fromEntries(
      Object.entries(data).filter(([, v]) => typeof v === "string"),
    ) as Record<string, string>;
  } catch {
    return {};
  }
}
async function pending(db: Db, scope: Scope, target?: string) {
  const userId = target ? { userId: target } : {};
  const [apps, access, rooms, holds] = await Promise.all([
    db.accountApplication.findMany({
      where: { ...userId, status: "PENDING", type: "INFLUENCER" },
      select: {
        userId: true,
        submittedAt: true,
        data: true,
        name: true,
        phone: true,
        email: true,
      },
    }),
    db.mallAccountProfile.findMany({
      where: {
        ...userId,
        type: "INFLUENCER",
        kliveboxEnabled: false,
        sellerRequestedAt: { not: null },
      },
      select: { userId: true, sellerRequestedAt: true },
    }),
    db.kliveboxLiveChannelSlot.findMany({ select: { sellerId: true } }),
    db.sellerReview.findMany({
      where: { ...userId, heldSellerId: { not: null } },
      select: { heldSellerId: true },
    }),
  ]);
  const times = new Map(access.map((x) => [x.userId, x.sellerRequestedAt!]));
  const agencyMembers =
    !target && scope.role === "AGENCY"
      ? await db.mallSellerTag.findMany({
          where: { agencyId: scope.id },
          select: { userId: true },
        })
      : null;
  const profiles = await db.sellerProfile.findMany({
    where: {
      ...userId,
      ...(scope.role === "PARTNER" ? { middleAdminId: scope.id } : {}),
      ...(agencyMembers
        ? { userId: { in: agencyMembers.map((x) => x.userId) } }
        : {}),
      id: {
        notIn: [
          ...rooms.map((x) => x.sellerId),
          ...holds.map((x) => x.heldSellerId!),
        ],
      },
      user: { isActive: true, role: { in: ["SELLER", "BUYER"] } },
      OR: [{ isApproved: false }, { userId: { in: [...times.keys()] } }],
    },
    select: {
      id: true,
      userId: true,
      createdAt: true,
      isApproved: true,
      middleAdminId: true,
      shopName: true,
      youtubeUrl: true,
      groupStore: { select: { sellerId: true } },
      user: { select: selectUser },
    },
  });
  const ids = profiles.map((p) => p.userId);
  const [tags, regs, reapplied, mallUsers] = await Promise.all([
    db.mallSellerTag.findMany({
      where: { userId: { in: ids } },
      select: { userId: true, agencyId: true },
    }),
    db.kliveboxAgencySellerReg.findMany({
      where: { userId: { in: ids } },
      select: { userId: true, agencyId: true },
    }),
    db.sellerReview.groupBy({
      by: ["sellerId"],
      where: {
        sellerId: { in: profiles.map((p) => p.id) },
        reappliedAt: { not: null },
      },
      _max: { reappliedAt: true },
    }),
    db.user.findMany({
      where: {
        id: { in: apps.map((a) => a.userId) },
        role: "BUYER",
        isActive: true,
      },
      select: { id: true },
    }),
  ]);
  const agency = new Map(tags.map((t) => [t.userId, t.agencyId])),
    reg = new Map(regs.map((t) => [t.userId, t.agencyId])),
    retries = new Map(reapplied.map((r) => [r.sellerId, r._max.reappliedAt]));
  const out: Candidate[] = [];
  const add = (r: Candidate) => {
    if (allowed(scope, r) && r.userId !== scope.userId) out.push(r);
  };
  for (const p of profiles) {
    const u = p.user;
    const kind = p.isApproved
      ? "ACCESS"
      : p.groupStore
        ? "GROUP"
        : u.role === "BUYER"
          ? "BUYER"
          : "LIVE";
    if (kind === "ACCESS" && (u.role !== "SELLER" || p.groupStore)) continue;
    const agencyId = agency.get(u.id) ?? null;
    add({
      userId: u.id,
      kind,
      sellerId: p.id,
      partnerId: p.middleAdminId,
      agencyId,
      submittedAt: p.isApproved
        ? times.get(u.id)!
        : (retries.get(p.id) ?? p.createdAt),
      name: u.name || p.shopName,
      email: u.email || "",
      phone: u.phone || "",
      shop: p.shopName,
      channel: p.youtubeUrl ?? undefined,
      source:
        agencyId && reg.get(u.id) === agencyId ? "에이전시 등록" : undefined,
    });
  }
  const eligible = new Set(mallUsers.map((u) => u.id));
  const codes = new Map<
    string,
    Awaited<ReturnType<typeof resolveAgencyJoinCode>>
  >();
  for (const app of apps) {
    if (!eligible.has(app.userId)) continue;
    const d = info(app.data),
      code = d.agencyCode;
    if (code && !codes.has(code))
      codes.set(code, await resolveAgencyJoinCode(db, code));
    const link = codes.get(code);
    add({
      userId: app.userId,
      kind: "MALL",
      sellerId: null,
      partnerId: link?.middleAdminId ?? null,
      agencyId: link?.agency.id ?? null,
      submittedAt: app.submittedAt,
      name: app.name,
      email: app.email || "",
      phone: app.phone,
      shop: d.channelName || d.companyName || "",
      channel: d.channelUrl,
      detail: [
        d.occupation,
        d.subscribers && "구독자 " + d.subscribers + "명",
        code && !link && "현재 유효하지 않은 소속 코드",
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
  return out;
}
// 메뉴와 대시보드가 한 번의 렌더링에서 같은 집계만 조회한다. 명단이나 연락처는 읽지 않는다.
export const pendingSellerTotal = cache(async () => {
  const [row] = await prisma.$queryRaw<{ total: bigint }[]>`
    SELECT (
      SELECT COUNT(*) FROM seller_profiles s
      JOIN users u ON u.id = s.userId AND u.isActive = 1 AND u.role IN ('SELLER', 'BUYER')
      LEFT JOIN klivebox_seller_reviews held ON held.heldSellerId = s.id
      LEFT JOIN klivebox_live_channel_slots room ON room.sellerId = s.id
      LEFT JOIN mall_account_profiles m ON m.userId = s.userId
      LEFT JOIN klivebox_group_stores g ON g.sellerId = s.id
      WHERE held.heldSellerId IS NULL AND room.sellerId IS NULL
        AND (s.isApproved = 0 OR (u.role = 'SELLER' AND g.sellerId IS NULL
             AND m.type = 'INFLUENCER' AND m.kliveboxEnabled = 0 AND m.sellerRequestedAt IS NOT NULL))
    ) + (
      SELECT COUNT(*) FROM account_applications a
      JOIN users u ON u.id = a.userId AND u.isActive = 1 AND u.role = 'BUYER'
      WHERE a.status = 'PENDING' AND a.type = 'INFLUENCER'
    ) AS total
  `;
  return Number(row.total);
});

export async function listReviews(
  viewer: Viewer,
  q: URLSearchParams,
): Promise<ReviewData> {
  const scope = await reviewScope(prisma, viewer);
  const rows = await pending(prisma, scope);
  const status = q.get("status") || "PENDING",
    kind = q.get("kind"),
    search = (q.get("q") || "").trim().toLowerCase().slice(0, 80);
  // 소속 변경 후 이전 담당자는 검색과 건수에서도 해당 계정을 볼 수 없다.
  const where =
    scope.role === "ADMIN"
      ? {}
      : scope.role === "PARTNER"
        ? {
            partnerId: scope.id,
            userId: {
              in: (
                await prisma.sellerProfile.findMany({
                  where: { middleAdminId: scope.id },
                  select: { userId: true },
                })
              ).map((p) => p.userId),
            },
          }
        : {
            agencyId: scope.id,
            userId: {
              in: (
                await prisma.mallSellerTag.findMany({
                  where: { agencyId: scope.id },
                  select: { userId: true },
                })
              ).map((p) => p.userId),
            },
          };
  const counts = await prisma.sellerReview.groupBy({
    by: ["approved"],
    where,
    _count: { _all: true },
  });
  const count = (v: boolean) =>
    counts.find((x) => x.approved === v)?._count._all ?? 0;
  const approved = count(true),
    rejected = count(false);
  const list: ReviewItem[] = [];
  if (["PENDING", "ALL"].includes(status)) {
    const [partners, agencies] = await Promise.all([
      prisma.middleAdminProfile.findMany({
        where: {
          id: { in: rows.flatMap((r) => (r.partnerId ? [r.partnerId] : [])) },
        },
        select: { id: true, name: true },
      }),
      prisma.mallAgency.findMany({
        where: {
          id: { in: rows.flatMap((r) => (r.agencyId ? [r.agencyId] : [])) },
        },
        select: { id: true, name: true },
      }),
    ]);
    const p = new Map(partners.map((v) => [v.id, v.name])),
      a = new Map(agencies.map((v) => [v.id, v.name]));
    for (const r of rows.sort(
      (a, b) => a.submittedAt.getTime() - b.submittedAt.getTime(),
    )) {
      list.push({
        key: keyFor(r),
        userId: r.userId,
        kind: r.kind,
        status: "PENDING",
        name: r.name,
        shop: r.shop,
        email: r.email,
        phone: r.phone,
        partner: p.get(r.partnerId || "") || "",
        agency: a.get(r.agencyId || "") || "",
        submittedAt: r.submittedAt.toISOString(),
        channel: r.channel,
        detail: r.detail,
        source: r.source,
      });
    }
  }
  const page = Math.min(
      1000000,
      Math.max(1, Math.trunc(Number(q.get("page")) || 1)),
    ),
    size = 15;
  const filtered = list.filter(
    (x) =>
      (!kind || kind === x.kind) &&
      (!search ||
        [x.name, x.shop, x.phone, x.email, x.partner, x.agency]
          .join(" ")
          .toLowerCase()
          .includes(search)),
  );
  const offset = (page - 1) * size;
  const items = filtered.slice(offset, offset + size);
  let total = filtered.length;
  if (status !== "PENDING") {
    const hits = search
      ? await prisma.user.findMany({
          where: {
            id: where.userId,
            OR: [
              { name: { contains: search } },
              { email: { contains: search } },
              { phone: { contains: search } },
              { sellerProfile: { shopName: { contains: search } } },
            ],
          },
          select: { id: true },
        })
      : null;
    const terms = {
      AND: [where],
      ...(kind ? { kind } : {}),
      ...(status === "ALL" ? {} : { approved: status === "APPROVED" }),
      ...(hits ? { userId: { in: hits.map((x) => x.id) } } : {}),
    };
    const history = await prisma.sellerReview.findMany({
      where: terms,
      orderBy: [{ reviewedAt: "desc" }, { id: "desc" }],
      skip: Math.max(0, offset - filtered.length),
      take: size - items.length,
    });
    total += await prisma.sellerReview.count({ where: terms });
    const users = await prisma.user.findMany({
      where: { id: { in: history.flatMap((h) => [h.userId, h.reviewerId]) } },
      select: {
        ...selectUser,
        sellerProfile: { select: { shopName: true, middleAdminId: true } },
      },
    });
    const us = new Map(users.map((u) => [u.id, u]));
    const tags = await prisma.mallSellerTag.findMany({
      where: { userId: { in: history.map((h) => h.userId) } },
      select: { userId: true, agencyId: true },
    });
    for (const h of history) {
      const u = us.get(h.userId);
      const own = allowed(scope, {
        agencyId: tags.find((t) => t.userId === h.userId)?.agencyId ?? null,
        partnerId: u?.sellerProfile?.middleAdminId ?? null,
      });
      const admin = scope.role === "ADMIN";
      const visible = admin || own;
      items.push({
        key: h.id,
        userId: visible ? h.userId : "",
        kind: h.kind as RequestKind,
        status: h.approved ? "APPROVED" : "REJECTED",
        name: visible ? u?.name || "탈퇴 회원" : "이전 소속 신청",
        shop: visible ? u?.sellerProfile?.shopName || "" : "",
        email: admin ? u?.email || "" : "",
        phone: admin ? u?.phone || "" : "",
        partner: "",
        agency: "",
        submittedAt: h.submittedAt.toISOString(),
        reviewedAt: h.reviewedAt.toISOString(),
        reviewer: [
          { ADMIN: "최고관리자", PARTNER: "파트너", AGENCY: "에이전시" }[
            h.reviewerRole
          ],
          admin || h.reviewerId === viewer.id ? us.get(h.reviewerId)?.name : "",
        ]
          .filter(Boolean)
          .join(" · "),
        reason: visible ? (h.reason ?? undefined) : undefined,
      });
    }
  }
  return {
    items,
    pending: rows.length,
    approved,
    rejected,
    total,
    page,
    pages: Math.max(1, Math.ceil(total / size)),
  };
}

// 처리 시점에 신청자와 담당자 양쪽의 계정, 소속, 신청 상태를 잠근 뒤 재검증한다.
export async function decideSeller(
  viewer: Viewer,
  input: { userId: string; key: string; approve: boolean; reason?: string },
) {
  const { userId, approve } = input;
  const reason = input.reason?.trim() || "";
  if (!approve && (!reason || reason.length > 500))
    throw new ApplyError("반려 사유를 1~500자로 작성해 주세요.");
  if (userId === viewer.id) throw denied();
  const result = await prisma.$transaction(
    async (tx) => {
      for (const id of [viewer.id, userId].sort())
        await tx.$queryRaw`SELECT id FROM users WHERE id=${id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM middle_admin_profiles WHERE userId=${viewer.id} FOR UPDATE`;
      await tx.$queryRaw`SELECT agencyId FROM klivebox_agency_accounts WHERE userId=${viewer.id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM mall_agencies WHERE id=(SELECT agencyId FROM klivebox_agency_accounts WHERE userId=${viewer.id}) FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM seller_profiles WHERE userId=${userId} FOR UPDATE`;
      await tx.$queryRaw`SELECT userId FROM mall_seller_tags WHERE userId=${userId} FOR UPDATE`;
      await tx.$queryRaw`SELECT userId FROM account_applications WHERE userId=${userId} FOR UPDATE`;
      await tx.$queryRaw`SELECT userId FROM mall_account_profiles WHERE userId=${userId} FOR UPDATE`;
      const scope = await reviewScope(tx, viewer);
      const matches = await pending(tx, scope, userId);
      const row = matches.find(
        (x) => x.userId === userId && keyFor(x) === input.key,
      );
      if (!row) {
        if (scope.role !== "ADMIN" && !matches.length) throw denied();
        throw stale();
      }
      const { kind, submittedAt, partnerId, agencyId } = row;
      if (
        approve &&
        (kind === "MALL" || kind === "BUYER") &&
        (await tx.kliveboxAgencyAccount.count({ where: { userId } }))
      )
        throw new ApplyError(
          "에이전시 로그인 계정은 셀러로 전환할 수 없습니다.",
          409,
        );
      let sellerId = row.sellerId;
      let heldSellerId: string | null = null;
      if (kind === "MALL") {
        if (approve) {
          if (await tx.sellerProfile.findUnique({ where: { userId } }))
            throw new ApplyError(
              "다른 셀러 신청이 있어요. 최고관리자에게 확인해 주세요.",
              409,
            );
          const result = await approveApplicationIn(tx, viewer.id, userId);
          if (result.type !== "INFLUENCER") throw stale();
          const seller = await tx.sellerProfile.findUniqueOrThrow({
            where: { userId },
            select: { id: true, middleAdminId: true },
          });
          const tag = await tx.mallSellerTag.findUnique({ where: { userId } });
          if (
            (tag?.agencyId ?? null) !== agencyId ||
            seller.middleAdminId !== partnerId
          )
            throw stale();
          sellerId = seller.id;
        } else await rejectApplicationIn(tx, viewer.id, userId, reason);
      } else {
        if (kind === "ACCESS") {
          const changed = await tx.mallAccountProfile.updateMany({
            where: {
              userId,
              type: "INFLUENCER",
              kliveboxEnabled: false,
              sellerRequestedAt: submittedAt,
            },
            data: { sellerRequestedAt: null, kliveboxEnabled: approve },
          });
          if (!changed.count) throw stale();
        } else if (approve) {
          if (
            await tx.accountApplication.count({
              where: { userId, status: "PENDING" },
            })
          )
            throw new ApplyError(
              "브랜드몰 신청도 접수돼 있습니다. 중복 신청을 먼저 정리해 주세요.",
              409,
            );
          const user = await tx.user.findUniqueOrThrow({
            where: { id: userId },
            select: { role: true, avatar: true, image: true },
          });
          await tx.user.update({
            where: { id: userId },
            data: sellerApprovalProfile(user, partnerId),
          });
          const change = await tx.sellerProfile.updateMany({
            where: { id: sellerId!, userId, isApproved: false },
            data: { isApproved: true },
          });
          if (!change.count) throw stale();
        } else heldSellerId = sellerId;
        await writeNotifications(tx, [
          {
            userId,
            title: requestLabels[kind] + (approve ? " 승인" : " 반려"),
            type: "system",
            message: approve
              ? "신청이 승인됐습니다. 로그인 후 이용해 주세요."
              : "반려 사유 · " + reason,
            linkUrl:
              kind === "ACCESS" && !approve
                ? "/seller/mall"
                : !approve
                  ? kind === "BUYER"
                    ? "/seller-apply"
                    : "/auth/login"
                  : kind === "GROUP"
                    ? "/group-seller"
                    : "/seller",
          },
        ]);
      }
      if (approve)
        await tx.sellerProfile.updateMany({
          where: {
            userId,
            isApproved: true,
            ...(kind === "ACCESS" ? {} : { approvedAt: null }),
          },
          data: { approvedAt: new Date() },
        });
      await tx.sellerReview.create({
        data: {
          userId,
          sellerId,
          heldSellerId,
          requestKey: input.key,
          kind,
          partnerId,
          agencyId,
          submittedAt,
          approved: approve,
          reason: approve ? null : reason,
          reviewerRole: scope.role,
          reviewerId: viewer.id,
        },
      });
      return { ok: true };
    },
    { timeout: 15000, maxWait: 8000 },
  );
  forgetAccountState(userId);
  return result;
}

export async function reopenProfile(
  db: Db,
  userId: string,
  sellerId: string,
  holdId: string,
) {
  const r = await db.sellerReview.updateMany({
    where: { id: holdId, userId, heldSellerId: sellerId, approved: false },
    data: { heldSellerId: null, reappliedAt: new Date() },
  });
  if (!r.count) throw stale();
  await writeAdminNotifications(db, {
    title: "셀러 재신청",
    message: "반려된 셀러 신청이 다시 접수됐습니다.",
    type: "system",
    linkUrl: reviewPath,
  });
}
