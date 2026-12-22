import { prisma } from "@/lib/prisma";
import { invalidateHotCache } from "@/lib/hotCache";
import type { Prisma } from "@/generated/prisma";
import { getIvsStreamState, isIvsConfigured } from "@/lib/ivs";
import { canIssueSellerStreamKey } from "@/lib/livePoints";
import { debtBlockMessage, debtOf } from "@/lib/live/pointDebt";
import { startLiveProblem } from "@/lib/liveChannel";
import { notifyLiveStartToFollowers } from "@/lib/liveNotify";
import { createLiveStartNotifications } from "@/lib/notifications";
import { startSimulcast } from "@/lib/simulcast";
import { notifyLiveProducts } from "@/lib/live/productEvents";
import { lockLiveProducts } from "@/lib/live/productLock";
import { afterLiveEnd, endFields, endedData } from "@/lib/liveEnd";
import {
  Actor,
  randomToken,
  StudioError,
  ownedLive,
  secretSchema,
} from "./auth";
import { hasActiveLease } from "./active";
import { notifyStudio } from "./events";

type Tx = Prisma.TransactionClient;
const conflict = (
  s = "다른 기기 또는 방송에서 사용 중입니다. 기존 송출을 먼저 확인해 주세요.",
) => new StudioError(s, 409);
const expires = () => new Date(Date.now() + 90000);
async function lock(tx: Tx, sellerId: string) {
  await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id=${sellerId} FOR UPDATE`;
}
async function validate(tx: Tx, actor: Actor, id: string, nonce: string, resume = false) {
  const lease = await tx.studioLease.findUnique({
    where: { sellerId: actor.sellerId },
  });
  if (
    !actor.deviceId ||
    lease?.deviceId !== actor.deviceId ||
    lease.liveId !== id ||
    // 재연결 요청의 응답을 받지 못하면 앱은 이전 확인값을 갖고 있다. 재연결 중인 같은 기기만 다시 받게 한다.
    (lease.nonce !== nonce && !(resume && lease.applied === -2)) ||
    // 인터넷이 오래 끊겨 만료됐어도 다른 기기가 이어받지 않았으면(줄이 그대로면) 같은 기기가 이어 간다(2026-12-22).
    (lease.expiresAt <= new Date() && !lease.streamId)
  )
    throw conflict("휴대폰 송출 권한이 만료되었습니다.");
  return lease;
}
type Lease = Awaited<ReturnType<typeof validate>>;
/** 지금 방송에 붙어 있는 신호가 이 휴대폰의 것인지. 재연결 중에는 확인 전에 먼저 기록된 새 신호도 포함한다. */
async function ownSignal(tx: Tx, lease: Lease, streamId: string | null) {
  if (!lease.streamId || !streamId) return false;
  if (lease.streamId === streamId) return true;
  if (lease.applied !== -2) return false;
  const binding = await tx.ivsStreamBinding.findUnique({
    where: { sellerId_streamId: { sellerId: lease.sellerId, streamId } },
  });
  return (
    binding?.liveStreamId === lease.liveId &&
    binding.signalAt.getTime() >= lease.startedAt.getTime() - 3000
  );
}
export { hasActiveLease } from "./active";
async function channel(sellerId: string) {
  if (!isIvsConfigured())
    throw new StudioError("전용 IVS 연결을 준비 중입니다.", 503);
  const s = await prisma.sellerProfile.findUnique({
    where: { id: sellerId },
    select: {
      ivsChannelArn: true,
      ivsIngestEndpoint: true,
      ivsStreamKey: true,
      isManualLive: true,
    },
  });
  if (!s?.ivsChannelArn || !s.ivsIngestEndpoint || !s.ivsStreamKey)
    throw conflict("송출 설정에서 채널과 잔액을 확인해 주세요.");
  if (s.isManualLive) throw conflict();
  const state = await getIvsStreamState(s.ivsChannelArn).catch(() => null);
  if (!state)
    throw new StudioError("송출 신호를 확인할 수 없어 연결을 보류합니다.", 503);
  return {
    state,
    key: s.ivsStreamKey,
    endpoint: `rtmps://${s.ivsIngestEndpoint}/app`,
  };
}
export async function takeControl(a: Actor, b: Record<string, unknown>) {
  const { sellerId, deviceId } = a;
  if (!deviceId) throw new StudioError("앱 전용 요청입니다.", 403);
  const live = await ownedLive(sellerId, b.liveId);
  const liveId = live.id;
  const resume = b.action === "resume";
  const conflictMessage = await startLiveProblem(liveId, sellerId);
  if (conflictMessage) throw conflict(conflictMessage);
  const { state, endpoint, key } = await channel(sellerId);
  if (state.live || state.state !== "OFFLINE")
    throw conflict(
      "이미 송출 신호가 있습니다. PRISM·OBS 또는 다른 휴대폰의 송출을 종료한 뒤 신호가 사라지면 시작해 주세요.",
    );
  // 방송 중에 끊겨 다시 붙는 경우는 포인트가 모자라도 막지 않는다(방송 중 무제한 유예와 같은 기준, 2026-12-22).
  if (!resume && live.status !== "LIVE") {
    const issuable = await canIssueSellerStreamKey(sellerId);
    if (!issuable.ok) {
      const debt = debtOf(Number(issuable.balance ?? 0));
      const minStart = Number(issuable.minStartPoints ?? 0);
      throw new StudioError(
        debt
          ? debtBlockMessage(debt, minStart)
          : `자체 송출 포인트가 부족합니다.${minStart > 0 ? ` (최소 ${minStart.toLocaleString()}P 필요)` : ""} PC 방송 관리에서 충전을 요청해 주세요.`,
        402,
      );
    }
  }
  const nonce = randomToken();
  await prisma.$transaction(async (tx) => {
    await lock(tx, sellerId);
    if (a.hostUserId) {
      const device = await tx.studioDevice.updateMany({
        where: { id: deviceId, sellerId, hostUserId: a.hostUserId },
        data: { updatedAt: new Date() },
      });
      if (!device.count) throw conflict("현재 방송실을 다시 확인해 주세요.");
    }
    const current = await tx.sellerProfile.findUnique({
      where: { id: sellerId },
      select: { ivsStreamKey: true },
    });
    if (current?.ivsStreamKey !== key)
      throw conflict("스트림 키가 변경되었습니다. 송출 설정을 확인해 주세요.");
    const status = await lockLiveProducts(tx, liveId, sellerId);
    if (resume) {
      const previous = await validate(
        tx,
        a,
        liveId,
        secretSchema.parse(b.nonce),
        true,
      ).catch((e) => {
        // 409는 앱이 잠시 뒤 다시 시도하는 응답이라, 되돌릴 수 없는 경우는 410으로 구분한다.
        if (e instanceof StudioError) throw new StudioError(e.message, 410);
        throw e;
      });
      if (status !== "LIVE" || !(await ownSignal(tx, previous, live.ivsStreamId)))
        throw new StudioError("다른 기기에서 방송을 이어받았거나 방송이 종료되었습니다.", 410);
    } else {
      // 웹에서 먼저 공개한 같은 방송에도 신호가 없으면 휴대폰을 연결할 수 있다.
      // 연결 확인 전에는 기존 라이브의 시작 시각·신호 소유권을 건드리지 않는다.
      if (status !== "SCHEDULED" && status !== "LIVE")
        throw conflict("종료된 방송입니다. 방송 목록을 새로고침해 주세요.");
      // 앱이 꺼졌다 다시 켜진 같은 휴대폰은 이전 연결이 만료되기를 기다리지 않는다(신호가 없는 것은 위에서 확인).
      if (await hasActiveLease(tx, sellerId, { deviceId, liveId })) throw conflict();
      if (await tx.liveStream.count({ where: { sellerId, status: "LIVE", id: { not: liveId } } }))
        throw conflict("같은 방송실에서 다른 방송이 진행 중입니다. 진행 중인 방송을 선택해 주세요.");
    }
    // 재접속 확인 전에는 이전 신호의 소유권을 유지해 실패 시에도 본인 방송만 닫는다.
    const data = {
      deviceId,
      liveId,
      nonce,
      expiresAt: expires(),
      startedAt: new Date(),
      applied: resume ? -2 : -1,
      streamId: resume ? live.ivsStreamId : null,
    };
    await tx.studioLease.upsert({
      where: { sellerId },
      create: { sellerId, ...data },
      update: data,
    });
  });
  notifyStudio(sellerId);
  return { endpoint, key, nonce };
}
export async function confirm(a: Actor, b: Record<string, unknown>) {
  const { sellerId } = a;
  const { id } = await ownedLive(sellerId, b.liveId);
  const nonce = secretSchema.parse(b.nonce);
  const { state } = await channel(sellerId);
  const signal = state.startTime ? Date.parse(state.startTime) : NaN;
  if (
    !state.live ||
    !state.streamId ||
    !Number.isFinite(signal) ||
    state.health === "STARVING"
  )
    throw new StudioError("송출 신호 확인 중입니다.", 425);
  const streamId = state.streamId;
  const issue = await startLiveProblem(id, sellerId);
  if (issue) throw conflict(issue);
  const first = await prisma.$transaction(async (tx) => {
    await lock(tx, sellerId);
    const status = await lockLiveProducts(tx, id, sellerId);
    const lease = await validate(tx, a, id, nonce);
    if (
      signal < lease.startedAt.getTime() - 3000 ||
      !["SCHEDULED", "LIVE"].includes(status ?? "") ||
      (await tx.liveStream.count({
        where: { sellerId, status: "LIVE", id: { not: id } },
      }))
    )
      throw conflict();
    if (lease.applied === -2) {
      if (status !== "LIVE" || !lease.streamId || streamId === lease.streamId)
        throw conflict();
    } else if (lease.streamId && lease.streamId !== streamId) throw conflict();
    const binding = await tx.ivsStreamBinding.upsert({
      where: { sellerId_streamId: { sellerId, streamId } },
      create: {
        sellerId,
        streamId,
        liveStreamId: id,
        signalAt: new Date(signal),
      },
      update: {},
    });
    if (binding.liveStreamId !== id) throw conflict();
    const first = status === "SCHEDULED";
    if (first) {
      const allowed = await canIssueSellerStreamKey(sellerId);
      if (!allowed.ok) throw new StudioError("포인트를 확인해 주세요.", 402);
      // 준비 취소·미수신 시 기존 계량 기준을 변경하지 않는다.
      await tx.sellerProfile.updateMany({
        where: {
          id: sellerId,
          ivsMeteredUntil: null,
          selfStreamEnabledAt: null,
        },
        data: { selfStreamEnabledAt: new Date(signal) },
      });
      await tx.sellerProfile.update({
        where: { id: sellerId },
        data: { purchaseOverlayResetAt: new Date() },
      });
    }
    await tx.liveStream.update({
      where: { id },
      data: {
        ivsStreamId: streamId,
        ivsSignalAt: new Date(signal),
        ...(first
          ? { status: "LIVE", startedAt: new Date(), isPaused: false }
          : {}),
      },
    });
    await tx.studioLease.update({
      where: { sellerId },
      data: { streamId, expiresAt: expires(), applied: -1 },
    });
    return first;
  });
  invalidateHotCache("live-detail:");
  notifyLiveProducts(id);
  notifyStudio(sellerId);
  // 다시 연결했을 때 유튜브 중계가 멈춰 있으면 이어 준다
  if (!first) void startSimulcast(id).catch(() => {});
  if (first) {
    void notifyLiveStartToFollowers(id).catch(() => {});
    void createLiveStartNotifications(id).catch(() => {});
    void startSimulcast(id).catch(() => {});
  }
  return { ok: true };
}
/**
 * 휴대폰 송출 연결을 끝낸다.
 *  - end: true  → 셀러가 [방송 종료]를 눌렀다. 방송도 끝낸다.
 *  - end: false → 인터넷 끊김·발열 등으로 앱이 멈췄다. 방송은 그대로 두고 연결만 놓는다(2026-12-22, 끊김=방송사고 방지).
 *  - 값이 없는 예전 앱 → 재연결하던 중이면 끊김으로 보고, 아니면 예전처럼 방송을 끝낸다.
 */
export async function finish(a: Actor, b: Record<string, unknown>) {
  const { sellerId } = a;
  const id = String(b.liveId);
  const ended = await prisma.$transaction(async (tx) => {
    await lock(tx, sellerId);
    // 셀러가 직접 끝낼 때는 재연결 응답을 못 받아 확인값이 뒤처진 기기도 받아 준다.
    const lease = await validate(tx, a, id, secretSchema.parse(b.nonce), b.end === true);
    const live = await tx.liveStream.findFirst({
      where: { id, sellerId },
      select: { ...endFields, ivsStreamId: true, status: true },
    });
    await tx.studioLease.delete({ where: { sellerId } });
    const end = typeof b.end === "boolean" ? b.end : lease.applied !== -2;
    if (!end || live?.status !== "LIVE" || !(await ownSignal(tx, lease, live.ivsStreamId)))
      return null;
    const change = await tx.liveStream.updateMany({
      where: { id, sellerId, status: "LIVE", ivsStreamId: live.ivsStreamId },
      data: endedData(live),
    });
    return change.count ? live : null;
  });
  if (ended) {
    afterLiveEnd(ended);
    invalidateHotCache("live-detail:");
    notifyLiveProducts(id);
  }
  notifyStudio(sellerId);
  return { ok: true };
}
