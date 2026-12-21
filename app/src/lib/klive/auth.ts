import { requireApprovedAgency } from "@/lib/agencyAccount";
import { prisma } from "@/lib/prisma";
import { ensureSlots, getHostSettings, personalLiveBlock, liveChannelReady, requireHost, slotOf } from "@/lib/liveChannel";
import {
  loginLockKeys,
  loginLocked,
  recordLoginFail,
  clearLoginFails,
} from "@/lib/loginLock";
import { getFeatureFlags } from "@/lib/settings";
import { isInfluencerOnly } from "@/lib/kliveboxGuard";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { studioId } from "./model";

export class StudioError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
export const randomToken = () => randomBytes(32).toString("base64url");
export const digest = (v: string) =>
  createHash("sha256").update(v).digest("hex");
export const secretSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const deviceName = z.string().trim().min(1).max(64);
const plus = (seconds: number) => new Date(Date.now() + seconds * 1000);
const denied = () =>
  new StudioError("라이브 권한이 있는 셀러 또는 승인된 채널 운영자만 연결할 수 있습니다.", 403);
const expired = () =>
  new StudioError("인증이 만료되었습니다. 다시 로그인해 주세요.", 401);
export async function checkSeller(where: { id: string } | { userId: string }) {
  const seller = await prisma.sellerProfile.findUnique({
    where,
    select: {
      id: true,
      userId: true,
      isApproved: true,
      shopName: true,
      groupStore: { select: { sellerId: true } },
      user: { select: { isActive: true, role: true, mustResetPassword: true } },
    },
  });
  if (
    !seller ||
    seller.user.role !== "SELLER" ||
    !seller.user.isActive ||
    !seller.isApproved ||
    seller.user.mustResetPassword ||
    seller.groupStore
  )
    throw denied();
  const [slot, active, blocked, flags, ready] = await Promise.all([
    prisma.kliveboxLiveChannelSlot.findUnique({
      where: { sellerId: seller.id },
    }),
    isInfluencerOnly(seller.userId),
    personalLiveBlock(seller.id),
    getFeatureFlags(),
    liveChannelReady(),
  ]);
  if (active || blocked || !flags.liveCommerce || !ready) throw denied();
  // 숨은 방송실 계정 자체의 비밀번호 로그인은 금지한다. 운영자 본인이나 그 방에서 승인한 QR 기기만 허용한다.
  if (slot) {
    if ("userId" in where || (slot.hostType !== "PARTNER" && slot.hostType !== "AGENCY")) throw denied();
    const settings = await getHostSettings(slot.hostType, slot.hostId);
    if (slot.slotNo < 1 || slot.slotNo > settings.maxConcurrent) throw denied();
    if (slot.hostType === "PARTNER") {
      const host = await prisma.middleAdminProfile.findUnique({
        where: { id: slot.hostId, isActive: true, isApproved: true, user: { isActive: true, role: "MIDDLE_ADMIN" } },
        select: { id: true },
      });
      if (!host) throw denied();
    } else {
      const account = await prisma.kliveboxAgencyAccount.findUnique({ where: { agencyId: slot.hostId } });
      const link = account && await requireApprovedAgency(account.userId).catch(() => null);
      if (!account || link?.agencyId !== slot.hostId || !(await prisma.user.findUnique({
        where: { id: account.userId, isActive: true }, select: { id: true },
      }))) throw denied();
    }
    return { sellerId: seller.id, name: seller.shopName + " · 방송실 " + slot.slotNo };
  }
  return { sellerId: seller.id, name: seller.shopName };
}
export type Actor = { sellerId: string; name: string; deviceId: string | null; hostUserId?: string | null };

async function getOperator(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId, isActive: true, mustResetPassword: false },
    select: { id: true, role: true },
  });
  if (!user || !["MIDDLE_ADMIN", "BUYER"].includes(user.role)) throw denied();
  const partner = user.role === "MIDDLE_ADMIN"
    ? await prisma.middleAdminProfile.findUnique({ where: { userId }, select: { id: true } })
    : null;
  if (user.role === "MIDDLE_ADMIN" && !partner) throw denied();
  return requireHost({ user: { ...user, middleAdminId: partner?.id } }).catch(() => { throw denied(); });
}

async function deviceSeller(device: { sellerId: string; hostUserId: string | null }) {
  const { sellerId, hostUserId } = device;
  if (hostUserId) {
    const [host, slot] = await Promise.all([getOperator(hostUserId), slotOf(sellerId)]);
    if (!slot || slot.hostType !== host.hostType || slot.hostId !== host.hostId) throw denied();
  }
  return checkSeller({ id: sellerId });
}

export async function switchRoom(a: Actor, target: unknown) {
  const { hostUserId, deviceId, sellerId } = a;
  if (!hostUserId || !deviceId) throw denied();
  const next = studioId.parse(target);
  await deviceSeller({ hostUserId, sellerId: next });
  const tokens = issue();
  await prisma.$transaction(async tx => {
    const changed = await tx.studioDevice.updateMany({
      where: { id: deviceId, hostUserId, sellerId, expiresAt: { gt: new Date() } },
      data: { sellerId: next, ...tokens.fields },
    });
    if (!changed.count) throw expired();
    if (await tx.studioLease.findFirst({ where: { deviceId, expiresAt: { gt: new Date() } } }))
      throw new StudioError("방송을 종료하고 송출이 끝난 뒤 방송실을 바꿔 주세요.", 409);
  });
  return tokens.client;
}

export async function identify(req: Request, eventRoom = ""): Promise<Actor> {
  const authorization = req.headers.get("authorization");
  if (authorization !== null) {
    if (!/^Bearer [a-zA-Z0-9_-]{43}$/.test(authorization)) throw expired();
    const d = await prisma.studioDevice.findUnique({
      where: { accessHash: digest(authorization.slice(7)) },
    });
    if (!d || d.accessUntil <= new Date() || d.expiresAt <= new Date())
      throw expired();
    return { ...(await deviceSeller(d)), deviceId: d.id, hostUserId: d.hostUserId };
  }
  // 웹 세션에만 Next.js의 요청 컨텍스트를 사용한다.
  const { hostRoomSession } = await import("@/lib/live/hostRoom");
  const room = req.headers.get("x-klb-live-room") || eventRoom;
  const session = await hostRoomSession(room);
  const u = session?.user;
  if (!u?.id) throw expired();
  if (
    u.role !== "SELLER" ||
    u.impersonating ||
    u.mustResetPassword
  )
    throw denied();
  if (u.channelBack || u.channelSlotNo) {
    if (!room || !u.channelBack || !u.channelSlotNo) throw denied();
    return { ...(await checkSeller({ id: room })), deviceId: null };
  }
  return { ...(await checkSeller({ userId: u.id })), deviceId: null };
}
// 송출 권한과 효과 저장은 자체 송출로 제한한다. 외부 방송도 QR 연결과 상품 관리는 가능하다.
export function ownedLive(sellerId: string, id: unknown) {
  return ownedShow(sellerId, id, true);
}
export async function ownedShow(sellerId: string, id: unknown, directOnly = false) {
  const live = await prisma.liveStream.findFirst({
    where: {
      id: studioId.parse(id),
      sellerId,
      ...(directOnly ? { platform: "IVS" } : {}),
      status: { in: ["SCHEDULED", "LIVE"] },
    },
    select: {
      id: true,
      title: true,
      status: true,
      isPaused: true,
      ivsStreamId: true,
      startedAt: true,
    },
  });
  if (!live)
    throw new StudioError(
      directOnly ? "본인의 자체 송출 예정·진행 방송만 선택할 수 있습니다." : "이 방송실의 예정·진행 방송을 선택해 주세요.",
      404,
    );
  return live;
}
function issue() {
  const access = randomToken(),
    refresh = randomToken(),
    accessUntil = plus(15 * 60);
  return {
    fields: {
      accessUntil,
      accessHash: digest(access),
      refreshHash: digest(refresh),
      expiresAt: plus(30 * 86400),
    },
    client: { access, refresh, until: accessUntil.getTime() },
  };
}
export async function login(req: Request, b: Record<string, unknown>) {
  const email = z.string().trim().email().max(254).parse(b.email);
  const password = z.string().min(1).max(256).parse(b.password);
  const name = deviceName.parse(b.name);
  const keys = loginLockKeys(email, req);
  if (loginLocked(keys))
    throw new StudioError("잠시 후 다시 로그인해 주세요.", 429);
  const u = await prisma.user.findUnique({
    where: { email },
    select: { id: true, password: true, isActive: true, role: true, mustResetPassword: true },
  });
  if (
    !u?.password ||
    !u.isActive ||
    !(await bcrypt.compare(password, u.password)) ||
    !["SELLER", "MIDDLE_ADMIN", "BUYER"].includes(u.role)
  ) {
    recordLoginFail(keys);
    throw new StudioError("이메일과 비밀번호를 확인해 주세요.", 401);
  }
  if (u.mustResetPassword) throw new StudioError("웹에서 비밀번호를 먼저 변경해 주세요.", 403);
  let sellerId: string;
  const hostUserId = u.role === "SELLER" ? null : u.id;
  if (hostUserId) {
    const host = await getOperator(hostUserId);
    const slots = await ensureSlots(host.hostType, host.hostId);
    const available = slots.filter(s => !s.locked);
    const running = await prisma.liveStream.findFirst({
      where: { sellerId: { in: available.map(s => s.sellerId) }, status: "LIVE" },
      orderBy: { startedAt: "desc" }, select: { sellerId: true },
    });
    const first = available.find(s => s.sellerId === running?.sellerId) ?? available[0];
    if (!first) throw denied();
    sellerId = first.sellerId;
    await checkSeller({ id: sellerId });
  } else {
    sellerId = (await checkSeller({ userId: u.id })).sellerId;
  }
  clearLoginFails(keys);
  const tokens = issue();
  await prisma.studioDevice.create({
    data: { sellerId, hostUserId, name, ...tokens.fields },
  });
  return tokens.client;
}
export async function refresh(raw: unknown) {
  const refreshHash = digest(secretSchema.parse(raw));
  const device = await prisma.studioDevice.findUnique({
    where: { refreshHash },
  });
  if (!device || device.expiresAt <= new Date()) throw expired();
  await deviceSeller(device);
  const tokens = issue();
  const result = await prisma.studioDevice.updateMany({
    where: { id: device.id, refreshHash, expiresAt: { gt: new Date() } },
    data: tokens.fields,
  });
  if (!result.count) throw expired();
  return tokens.client;
}
const invalidPair = () =>
  new StudioError(
    "이미 사용했거나 만료된 QR입니다. 새 QR을 만들어 주세요.",
    410,
  );
export async function newPair(sellerId: string, liveId: unknown) {
  const id = liveId ? (await ownedShow(sellerId, liveId)).id : null;
  const code = randomToken();
  const [, , pair] = await prisma.$transaction([
    prisma.studioPair.deleteMany({
      where: {
        sellerId,
        OR: [{ expiresAt: { lte: new Date() } }, { liveId: id }],
      },
    }),
    prisma.studioDevice.deleteMany({
      where: { sellerId, expiresAt: { lte: new Date() } },
    }),
    prisma.studioPair.create({
      data: {
        sellerId,
        liveId: id,
        codeHash: digest(code),
        expiresAt: plus(60),
      },
    }),
  ]);
  return {
    code: "klive:v1:" + code,
    id: pair.id,
    expiresAt: pair.expiresAt.getTime(),
  };
}
export async function claim(b: Record<string, unknown>) {
  const code = z
    .string()
    .regex(/^klive:v1:[a-zA-Z0-9_-]{43}$/)
    .parse(b.code);
  const codeHash = digest(code.slice(9)),
    claim = randomToken(),
    name = deviceName.parse(b.name);
  const result = await prisma.studioPair.updateMany({
    where: { codeHash, expiresAt: { gt: new Date() }, claimHash: null },
    data: { name, claimHash: digest(claim) },
  });
  if (!result.count) throw invalidPair();
  const pair = await prisma.studioPair.findUnique({ where: { codeHash } });
  if (!pair) throw invalidPair();
  return {
    sellerId: pair.sellerId,
    claim,
    match: digest(claim).slice(0, 6).toUpperCase(),
  };
}
export async function redeem(raw: unknown) {
  const claimHash = digest(secretSchema.parse(raw));
  const pair = await prisma.studioPair.findUnique({ where: { claimHash } });
  if (!pair || !pair.name || pair.expiresAt <= new Date()) throw invalidPair();
  if (!pair.approved)
    throw new StudioError(
      "PC 화면의 확인 번호를 비교하고 연결을 승인해 주세요.",
      409,
    );
  const { sellerId } = await checkSeller({ id: pair.sellerId });
  if (pair.liveId) await ownedShow(sellerId, pair.liveId);
  const tokens = issue();
  await prisma.$transaction(async (tx) => {
    const result = await tx.studioPair.deleteMany({
      where: {
        claimHash,
        sellerId,
        approved: true,
        expiresAt: { gt: new Date() },
      },
    });
    if (!result.count) throw invalidPair();
    await tx.studioDevice.create({
      data: { name: pair.name!, sellerId, ...tokens.fields },
    });
  });
  return { sellerId, ...tokens.client, liveId: pair.liveId };
}
