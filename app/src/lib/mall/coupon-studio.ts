import "server-only";
import { createHash, randomBytes } from "crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma";
import { MallError, isCodeTaken, sellerEffectiveRates } from "./core";
import { getMallAccount } from "./accounts";
import { validateCouponDesign, type CouponDesign } from "./coupon-design";

const DESIGN_PREFIX = "mall.coupon.design.";
const REQUEST_PREFIX = "mall.coupon.request.";
type Actor = { userId: string; sellerId: string; shopName: string };
type StoredDesign = CouponDesign & {
  version: 1;
  issuerUserId: string;
  issuerName: string;
  createdAt: string;
  delivery?: { images: number; links: number; lastAt: string | null };
  events?: { action: string; at: string }[];
};
const mask = (v: string) => v.replace(/^(\d{3})(\d+)(\d{4})$/, "$1-****-$3");
export function personalCouponStatus(
  row: { usedAt: Date | null; expiresAt: Date },
  code?: {
    isActive: boolean;
    startAt: Date | null;
    endAt: Date | null;
    maxUses: number | null;
    usedCount: number;
  } | null,
  now = new Date(),
) {
  if (row.usedAt) return "USED";
  if (row.expiresAt <= now) return "EXPIRED";
  if (
    !code ||
    !code.isActive ||
    (code.endAt && code.endAt < now) ||
    (code.startAt && code.startAt > now) ||
    (code.maxUses !== null && code.usedCount >= code.maxUses)
  )
    return "BLOCKED";
  return "ACTIVE";
}
export const COUPON_STATUS_LABEL: Record<string, string> = {
  ACTIVE: "등록 대기",
  USED: "등록 완료",
  EXPIRED: "기간 만료·회수",
  BLOCKED: "원본 코드 사용 불가",
};
function readDesign(value?: string | null): StoredDesign | null {
  try {
    const b = JSON.parse(value || "");
    return {
      ...validateCouponDesign(b),
      version: 1,
      issuerUserId: String(b.issuerUserId),
      issuerName: String(b.issuerName),
      createdAt: String(b.createdAt),
      delivery: {
        images: Math.max(0, Number(b.delivery?.images) || 0),
        links: Math.max(0, Number(b.delivery?.links) || 0),
        lastAt:
          typeof b.delivery?.lastAt === "string" ? b.delivery.lastAt : null,
      },
      events: Array.isArray(b.events) ? b.events.slice(-20) : [],
    };
  } catch {
    return null;
  }
}
async function existingRequest(
  db: PrismaClient | Prisma.TransactionClient,
  key: string,
  fingerprint: string,
) {
  const row = await db.setting.findUnique({ where: { key } });
  if (!row) return null;
  const b = JSON.parse(row.value);
  if (b.fingerprint !== fingerprint)
    throw new MallError(
      "같은 발급 요청의 내용이 달라졌어요. 화면을 새로 열어 주세요.",
      409,
    );
  const invite = await db.mallPersonalInvite.findUnique({
    where: { id: b.id },
  });
  if (!invite)
    throw new MallError(
      "발급 기록을 확인할 수 없어요. 관리자에게 문의해 주세요.",
      409,
    );
  return {
    id: invite.id,
    token: invite.token,
    expiresAt: invite.expiresAt,
    reused: true,
  };
}
export async function createDesignCoupon(
  db: PrismaClient,
  actor: Actor,
  raw: unknown,
) {
  const b =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  let design: CouponDesign;
  try {
    design = validateCouponDesign(b);
  } catch (e) {
    throw new MallError((e as Error).message);
  }
  const phone = String(b.phone ?? "").replace(/[^0-9]/g, "");
  if (!/^01[016789][0-9]{7,8}$/.test(phone))
    throw new MallError("받는 분의 휴대폰 번호를 정확히 입력해 주세요.");
  const codeId = typeof b.codeId === "string" ? b.codeId : "";
  const requestId = typeof b.requestId === "string" ? b.requestId : "";
  if (!/^[a-zA-Z0-9-]{16,80}$/.test(requestId))
    throw new MallError("발급 요청을 확인해 주세요.");
  const days = Number(b.days);
  if (!Number.isInteger(days) || days < 1 || days > 30)
    throw new MallError("등록 유효기간은 1~30일로 정해 주세요.");
  const key = REQUEST_PREFIX + actor.sellerId + "." + requestId;
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ phone, codeId, days, ...design }))
    .digest("hex");
  const previous = await existingRequest(db, key, fingerprint);
  if (previous) return previous;
  try {
    return await db.$transaction(
      async (tx) => {
        const again = await existingRequest(tx, key, fingerprint);
        if (again) return again;
        const code = await tx.mallSellerCode.findFirst({
          where: { id: codeId, sellerId: actor.sellerId },
        });
        const now = new Date();
        if (!code)
          throw new MallError(
            "내 쿠폰·코드에서 사용할 코드를 먼저 만들어 주세요.",
            404,
          );
        if (
          !code.isActive ||
          (code.startAt && code.startAt > now) ||
          (code.endAt && code.endAt <= now) ||
          (code.maxUses !== null && code.usedCount >= code.maxUses)
        )
          throw new MallError(
            "지금 등록할 수 있는 원본 코드를 선택해 주세요.",
            409,
          );
        const member = await tx.mallMember.findUnique({
          where: { phone },
          select: { userId: true },
        });
        if (member)
          throw new MallError(
            "이미 폐쇄몰에 등록된 번호예요. 이 쿠폰은 신규 회원 초대용이에요.",
            409,
          );
        const duplicate = await tx.mallPersonalInvite.findFirst({
          where: {
            sellerId: actor.sellerId,
            phone,
            usedAt: null,
            expiresAt: { gt: now },
          },
        });
        if (duplicate)
          throw new MallError(
            "이 번호에 아직 유효한 초대가 있어요. 기존 초대를 사용하거나 기간이 끝난 뒤 발급해 주세요.",
            409,
          );
        const today = new Date(now.getTime() - 86400_000);
        if (
          (await tx.mallPersonalInvite.count({
            where: { sellerId: actor.sellerId, createdAt: { gte: today } },
          })) >= 500
        )
          throw new MallError(
            "하루 발급 한도에 도달했어요. 내일 다시 시도해 주세요.",
            429,
          );
        let token = "";
        for (let i = 0; i < 5; i++) {
          const candidate = "P" + randomBytes(15).toString("hex").toUpperCase();
          if (!(await isCodeTaken(tx, candidate))) {
            token = candidate;
            break;
          }
        }
        if (!token)
          throw new MallError(
            "쿠폰 번호를 만들지 못했어요. 다시 시도해 주세요.",
            409,
          );
        const expiry = new Date(now.getTime() + days * 86400_000);
        const expiresAt =
          code.endAt && code.endAt < expiry ? code.endAt : expiry;
        const invite = await tx.mallPersonalInvite.create({
          data: { token, sellerId: actor.sellerId, codeId, phone, expiresAt },
        });
        const saved: StoredDesign = {
          ...design,
          version: 1,
          issuerUserId: actor.userId,
          issuerName: actor.shopName,
          createdAt: now.toISOString(),
        };
        await tx.setting.create({
          data: {
            key: DESIGN_PREFIX + invite.id,
            value: JSON.stringify(saved),
          },
        });
        await tx.setting.create({
          data: { key, value: JSON.stringify({ id: invite.id, fingerprint }) },
        });
        return {
          id: invite.id,
          token: invite.token,
          expiresAt: invite.expiresAt,
          reused: false,
        };
      },
      { isolationLevel: "Serializable" },
    );
  } catch (e) {
    if (["P2002", "P2034"].includes(String((e as { code?: string })?.code))) {
      const done = await existingRequest(db, key, fingerprint);
      if (done) return done;
      throw new MallError(
        "다른 발급 요청과 겹쳤어요. 잠시 뒤 다시 시도해 주세요.",
        409,
      );
    }
    throw e;
  }
}
export async function getPublicCoupon(db: PrismaClient, token: string) {
  if (!/^P[A-F0-9]{30}$/.test(token)) return null;
  const invite = await db.mallPersonalInvite.findUnique({ where: { token } });
  if (!invite) return null;
  const row = await db.setting.findUnique({
    where: { key: DESIGN_PREFIX + invite.id },
  });
  const design = readDesign(row?.value);
  if (!design) return null;
  const code = await db.mallSellerCode.findUnique({
    where: { id: invite.codeId },
  });
  const rates = await sellerEffectiveRates(db, invite.sellerId);
  // 공개 링크에는 전화번호·실사용자·발급자 계정 ID·원본 다인용 코드를 포함하지 않는다.
  return {
    id: invite.id,
    token: invite.token,
    design: {
      templateId: design.templateId,
      title: design.title,
      message: design.message,
      footer: design.footer,
    },
    issuerName: design.issuerName,
    expiresAt: invite.expiresAt.toISOString(),
    discountRate: rates.discountRate,
    status: personalCouponStatus(invite, code),
  };
}
export async function revokeDesignCoupon(
  db: PrismaClient,
  sellerId: string,
  id: string,
) {
  return db.$transaction(async (tx) => {
    const own = await tx.mallPersonalInvite.findFirst({
      where: { id, sellerId },
    });
    if (
      !own ||
      !(await tx.setting.findUnique({ where: { key: DESIGN_PREFIX + own.id } }))
    )
      throw new MallError("내가 발급한 디자인 쿠폰을 찾을 수 없어요.", 404);
    const r = await tx.mallPersonalInvite.updateMany({
      where: { id, sellerId, usedAt: null },
      data: { expiresAt: new Date() },
    });
    if (r.count !== 1)
      throw new MallError(
        "이미 등록한 쿠폰은 회수할 수 없어요. 회원가 관리를 이용해 주세요.",
        409,
      );
    return { ok: true };
  });
}
async function paidSummary(
  db: PrismaClient,
  where: Prisma.MallOrderWhereInput,
) {
  const [paid, cancelled] = await Promise.all([
    db.mallOrder.aggregate({
      where: {
        ...where,
        paidAt: { not: null },
        status: { notIn: ["PENDING", "CANCELLED", "RETURNED"] },
      },
      _count: true,
      _sum: { finalAmount: true },
    }),
    db.mallOrder.aggregate({
      where: {
        ...where,
        paidAt: { not: null },
        status: { in: ["CANCELLED", "RETURNED"] },
      },
      _count: true,
      _sum: { finalAmount: true },
    }),
  ]);
  return {
    paidOrders: paid._count,
    revenue: Number(paid._sum.finalAmount ?? 0),
    cancelledOrders: cancelled._count,
    cancelledAmount: Number(cancelled._sum.finalAmount ?? 0),
  };
}
export async function listCouponInvites(
  db: PrismaClient,
  opts: { sellerId?: string; page: number; q?: string; status?: string },
) {
  const page =
      Number.isSafeInteger(opts.page) && opts.page > 0
        ? Math.min(opts.page, 1000000)
        : 1,
    take = 20,
    now = new Date(),
    q = (opts.q || "").trim().slice(0, 80);
  const owners = q
    ? await db.sellerProfile.findMany({
        where: {
          OR: [
            { shopName: { contains: q } },
            { user: { name: { contains: q } } },
          ],
        },
        select: { id: true },
        take: 500,
      })
    : [];
  const base: Prisma.MallPersonalInviteWhereInput = {
    ...(opts.sellerId ? { sellerId: opts.sellerId } : {}),
    ...(q
      ? {
          OR: [
            { sellerId: { in: owners.map((o) => o.id) } },
            {
              codeId: {
                in: (
                  await db.mallSellerCode.findMany({
                    where: {
                      OR: [
                        { code: { contains: q } },
                        { name: { contains: q } },
                      ],
                    },
                    select: { id: true },
                    take: 500,
                  })
                ).map((c) => c.id),
              },
            },
          ],
        }
      : {}),
  };
  const where: Prisma.MallPersonalInviteWhereInput = {
    ...base,
    ...(opts.status === "USED"
      ? { usedAt: { not: null } }
      : opts.status === "PENDING"
        ? { usedAt: null, expiresAt: { gt: now } }
        : opts.status === "EXPIRED"
          ? { usedAt: null, expiresAt: { lte: now } }
          : {}),
  };
  const [total, issued, used, rows] = await Promise.all([
    db.mallPersonalInvite.count({ where }),
    db.mallPersonalInvite.count({ where: base }),
    db.mallPersonalInvite.count({ where: { ...base, usedAt: { not: null } } }),
    db.mallPersonalInvite.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * take,
      take,
    }),
  ]);
  const [settings, codes, sellers, users] = await Promise.all([
    db.setting.findMany({
      where: { key: { in: rows.map((r) => DESIGN_PREFIX + r.id) } },
    }),
    db.mallSellerCode.findMany({
      where: { id: { in: rows.map((r) => r.codeId) } },
    }),
    db.sellerProfile.findMany({
      where: { id: { in: rows.map((r) => r.sellerId) } },
      select: {
        id: true,
        userId: true,
        shopName: true,
        user: { select: { name: true } },
      },
    }),
    db.user.findMany({
      where: {
        id: {
          in: rows.flatMap((r) => (r.usedByUserId ? [r.usedByUserId] : [])),
        },
      },
      select: { id: true, name: true },
    }),
  ]);
  const accountRows = await Promise.all(
    sellers.map(async (seller) => ({
      userId: seller.userId,
      type: (await getMallAccount(db, seller.userId))?.type ?? "SELLER",
    })),
  );
  const sm = new Map(settings.map((s) => [s.key, readDesign(s.value)])),
    cm = new Map(codes.map((c) => [c.id, c])),
    pm = new Map(sellers.map((s) => [s.id, s])),
    um = new Map(users.map((u) => [u.id, u.name])),
    am = new Map(accountRows.map((a) => [a.userId, a.type]));
  const items = await Promise.all(
    rows.map(async (r) => {
      const design = sm.get(DESIGN_PREFIX + r.id),
        code = cm.get(r.codeId),
        seller = pm.get(r.sellerId);
      const sales =
        r.usedByUserId && r.usedAt
          ? await paidSummary(db, {
              userId: r.usedByUserId,
              captainSellerId: r.sellerId,
              entryType: "SELLER",
              createdAt: { gte: r.usedAt },
            })
          : {
              paidOrders: 0,
              revenue: 0,
              cancelledOrders: 0,
              cancelledAmount: 0,
            };
      return {
        id: r.id,
        ...(opts.sellerId ? { token: r.token } : {}),
        code: code?.code ?? "-",
        codeName: code?.name ?? "-",
        sellerId: r.sellerId,
        issuerName: seller?.shopName ?? "-",
        issuerUserName: seller?.user.name ?? "-",
        accountType: seller ? (am.get(seller.userId) ?? "SELLER") : "SELLER",
        design: design
          ? {
              templateId: design.templateId,
              title: design.title,
              message: design.message,
              footer: design.footer,
            }
          : null,
        delivery: design?.delivery ?? { images: 0, links: 0, lastAt: null },
        phoneHint: mask(r.phone),
        createdAt: r.createdAt.toISOString(),
        expiresAt: r.expiresAt.toISOString(),
        usedAt: r.usedAt?.toISOString() ?? null,
        usedByName: r.usedByUserId
          ? (um.get(r.usedByUserId) ?? "탈퇴 회원")
          : null,
        status: personalCouponStatus(r, code),
        ...sales,
      };
    }),
  );
  return {
    items,
    total,
    page,
    take,
    summary: { issued, used },
    revenueScope:
      "가입 이후 해당 발급자에게 귀속된 결제 완료 주문의 실결제액. 취소·반품 완료 제외, 배송비 포함.",
  };
}
function codeOrderScope(sellerId: string, members: { userId: string; joinedAt: Date }[]): Prisma.MallOrderWhereInput {
  return {
    captainSellerId: sellerId,
    entryType: "SELLER",
    OR: members.map(({ userId, joinedAt }) => ({ userId, createdAt: { gte: joinedAt } })),
  };
}

export async function listCodePerformance(
  db: PrismaClient,
  opts: { page: number; q?: string },
) {
  const page =
      Number.isSafeInteger(opts.page) && opts.page > 0
        ? Math.min(opts.page, 1000000)
        : 1,
    take = 20,
    q = (opts.q || "").trim().slice(0, 80);
  const ownerIds = q
    ? (
        await db.sellerProfile.findMany({
          where: {
            OR: [
              { shopName: { contains: q } },
              { user: { name: { contains: q } } },
            ],
          },
          select: { id: true },
          take: 500,
        })
      ).map((o) => o.id)
    : [];
  const where: Prisma.MallSellerCodeWhereInput = q
    ? {
        OR: [
          { code: { contains: q } },
          { name: { contains: q } },
          { sellerId: { in: ownerIds } },
        ],
      }
    : {};
  const [total, rows] = await Promise.all([
    db.mallSellerCode.count({ where }),
    db.mallSellerCode.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * take,
      take,
    }),
  ]);
  const sellers = await db.sellerProfile.findMany({
    where: { id: { in: rows.map((r) => r.sellerId) } },
    select: { id: true, shopName: true, user: { select: { name: true } } },
  });
  const sm = new Map(sellers.map((s) => [s.id, s]));
  const items = await Promise.all(
    rows.map(async (c) => {
      const [members, invites] = await Promise.all([
        db.mallMember.findMany({
          where: {
            sellerCodeId: c.id,
          },
          select: { userId: true, joinedAt: true },
        }),
        db.mallPersonalInvite.count({
          where: { codeId: c.id, sellerId: c.sellerId },
        }),
      ]);
      const sales = members.length
        ? await paidSummary(db, codeOrderScope(c.sellerId, members))
        : { paidOrders: 0, revenue: 0, cancelledOrders: 0, cancelledAmount: 0 };
      return {
        id: c.id,
        code: c.code,
        name: c.name,
        issuerName: sm.get(c.sellerId)?.shopName ?? "-",
        issuerUserName: sm.get(c.sellerId)?.user.name ?? "-",
        createdAt: c.createdAt.toISOString(),
        isActive: c.isActive,
        joined: members.length,
        usedCount: c.usedCount,
        issued: invites,
        ...sales,
      };
    }),
  );
  return { items, page, take, total };
}

/** 브라우저에서 확인한 저장 요청/링크 복사. 외부 전송 완료로 해석하지 않는다. */
export async function recordCouponDelivery(
  db: PrismaClient,
  sellerId: string,
  id: string,
  action: string,
) {
  if (action !== "IMAGE_SAVED" && action !== "LINK_COPIED")
    throw new MallError("기록할 동작을 확인해 주세요.");
  const invite = await db.mallPersonalInvite.findFirst({
    where: { id, sellerId },
  });
  if (!invite) throw new MallError("내 쿠폰을 찾을 수 없어요.", 404);
  const key = DESIGN_PREFIX + invite.id;
  for (let i = 0; i < 3; i++) {
    const row = await db.setting.findUnique({ where: { key } }),
      design = readDesign(row?.value);
    if (!row || !design) throw new MallError("디자인 쿠폰 기록이 없어요.", 404);
    const at = new Date().toISOString(),
      old = design.delivery ?? { images: 0, links: 0, lastAt: null };
    const next = {
      ...design,
      delivery: {
        images: old.images + (action === "IMAGE_SAVED" ? 1 : 0),
        links: old.links + (action === "LINK_COPIED" ? 1 : 0),
        lastAt: at,
      },
      events: [...(design.events ?? []), { action, at }].slice(-20),
    };
    const saved = await db.setting.updateMany({
      where: { key, value: row.value },
      data: { value: JSON.stringify(next) },
    });
    if (saved.count === 1) return { ok: true };
  }
  throw new MallError("기록 요청이 겹쳤어요. 잠시 뒤 다시 시도해 주세요.", 409);
}

/** 최고관리자가 쿠폰/원본 코드에 귀속된 주문을 페이지별로 추적한다. */
export async function couponUsageOrders(
  db: PrismaClient,
  input: { inviteId?: string; codeId?: string; page: number },
) {
  const page =
      Number.isSafeInteger(input.page) && input.page > 0
        ? Math.min(input.page, 1000000)
        : 1,
    take = 20;
  let where: Prisma.MallOrderWhereInput;
  if (input.inviteId) {
    const invite = await db.mallPersonalInvite.findUnique({
      where: { id: input.inviteId },
    });
    if (!invite) throw new MallError("발급 기록을 찾을 수 없어요.", 404);
    if (!invite.usedByUserId || !invite.usedAt)
      return { items: [], total: 0, page, take };
    where = {
      userId: invite.usedByUserId,
      captainSellerId: invite.sellerId,
      entryType: "SELLER",
      createdAt: { gte: invite.usedAt },
    };
  } else {
    const code = await db.mallSellerCode.findUnique({
      where: { id: input.codeId || "" },
    });
    if (!code) throw new MallError("원본 코드를 찾을 수 없어요.", 404);
    const members = await db.mallMember.findMany({
      where: {
        sellerCodeId: code.id,
      },
      select: { userId: true, joinedAt: true },
    });
    where = codeOrderScope(code.sellerId, members);
  }
  const [total, rows] = await Promise.all([
    db.mallOrder.count({ where }),
    db.mallOrder.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * take,
      take,
      select: {
        id: true,
        orderNumber: true,
        status: true,
        finalAmount: true,
        createdAt: true,
        paidAt: true,
      },
    }),
  ]);
  return {
    items: rows.map((r) => ({
      ...r,
      finalAmount: Number(r.finalAmount),
      createdAt: r.createdAt.toISOString(),
      paidAt: r.paidAt?.toISOString() ?? null,
    })),
    total,
    page,
    take,
  };
}
