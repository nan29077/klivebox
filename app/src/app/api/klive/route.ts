import { connectDirect, mobileRooms, mobileSetup, saveMobileShow } from "@/lib/klive/mobile";
import { isIvsConfigured } from "@/lib/ivs";
import { readRoomTitle } from "@/lib/live/room";
import { channelLiveInfo } from "@/lib/liveChannel";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { lookupBlocked, overLimit } from "@/lib/simpleRateLimit";
import {
  StudioError,
  login,
  refresh,
  identify,
  claim,
  newPair,
  switchRoom,
  redeem,
  ownedLive,
  ownedShow,
} from "@/lib/klive/auth";
import { studioId } from "@/lib/klive/model";
import { notifyStudio, studioEvents } from "@/lib/klive/events";
import {
  readScene,
  readLibrary,
  saveProject,
  acknowledge,
} from "@/lib/klive/project";
import { confirm, takeControl, finish } from "@/lib/klive/lease";
import { salesSnapshot } from "@/lib/klive/sales";
import { pointStatus } from "@/lib/live/pointDebt";

export const dynamic = "force-dynamic";
const json = (obj: unknown, status = 200) =>
  NextResponse.json(obj, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
function fail(e: unknown) {
  if (e instanceof StudioError) return json({ error: e.message }, e.status);
  if (e instanceof z.ZodError)
    return json({ error: "입력한 값과 파일 형식을 확인해 주세요." }, 400);
  return json(
    { error: "K-LIVE 연결을 확인해 주세요. 잠시 후 다시 시도해 주세요." },
    503,
  );
}
export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams;
    const a = await identify(req, q.has("events") ? q.get("room") || "" : ""),
      { sellerId, deviceId } = a;
    const id = q.get("liveId");
    const mobile = !!deviceId && q.has("mobile");
    const getShow = deviceId && q.has("setup") ? ownedShow : ownedLive;
    const live = id && id !== "draft" ? await getShow(sellerId, id) : null;
    if (q.has("events"))
      return studioEvents(sellerId, live?.id ?? "", req.signal);
    if (q.has("sales")) {
      if (
        !deviceId ||
        !live ||
        live.status !== "LIVE" ||
        !live.startedAt ||
        live.isPaused
      )
        throw new StudioError("현재 판매 정보가 없습니다.", 409);
      const lease = await prisma.studioLease.findFirst({
        where: {
          sellerId,
          deviceId,
          liveId: live.id,
          streamId: live.ivsStreamId ?? "",
          applied: { gte: -1 },
          expiresAt: { gt: new Date() },
        },
      });
      if (!lease)
        throw new StudioError("연결된 기기만 사용할 수 있습니다.", 403);
      return json(await salesSnapshot(sellerId, live.id, live.startedAt));
    }
    if (q.has("setup")) return json(await mobileSetup(a, live?.id, live?.status === "LIVE"));
    const now = new Date();
    const [shows, devices, pairs, lease, scene, library] = await Promise.all([
      prisma.liveStream.findMany({
        where: {
          sellerId,
          ...(mobile ? {} : { platform: "IVS" }),
          status: { in: ["SCHEDULED", "LIVE"] },
        },
        select: { id: true, title: true, scheduledAt: true, status: true, platform: true, startedAt: true, externalUrl: true, streamKey: true },
        orderBy: [{ startedAt: "desc" }, { createdAt: "desc" }],
      }),
      deviceId
        ? []
        : prisma.studioDevice.findMany({
            where: { sellerId, expiresAt: { gt: now } },
            select: { id: true, name: true, updatedAt: true },
            orderBy: { updatedAt: "desc" },
          }),
      deviceId
        ? []
        : prisma.studioPair.findMany({
            where: {
              sellerId,
              expiresAt: { gt: now },
              claimHash: { not: null },
            },
            select: {
              id: true,
              name: true,
              claimHash: true,
              approved: true,
              liveId: true,
            },
          }),
      prisma.studioLease.findFirst({
        where: { sellerId, expiresAt: { gt: now } },
        select: { liveId: true, deviceId: true, applied: true, streamId: true },
      }),
      id ? readScene(sellerId, id) : null,
      readLibrary(sellerId),
    ]);
    const [roomTitle, presenters, rooms] = await Promise.all([
      readRoomTitle(sellerId), channelLiveInfo(shows.map(show => ({ id: show.id, sellerId }))),
      !id && a.hostUserId ? mobileRooms(sellerId) : undefined,
    ]);
    return json({
      name: a.name,
      roomId: sellerId, rooms,
      rehearsal: !isIvsConfigured(),
      roomTitle,
      shows: shows.map(({ externalUrl, streamKey, ...show }) => ({
        ...show,
        canConnect: (show.platform === "YOUTUBE" || show.platform === null) && !externalUrl && !streamKey,
        presenter: presenters.get(show.id)?.appear?.shopName ?? null,
      })),
      devices,
      pairs: pairs.map(({ claimHash, ...r }) => ({
        ...r,
        match: claimHash?.slice(0, 6).toUpperCase(),
      })),
      scene,
      library,
      live: live
        ? { id: live.id, status: live.status, paused: live.isPaused }
        : null,
      lease: lease
        ? {
            id: lease.liveId,
            applied: lease.applied,
            connected: !!lease.streamId && lease.applied !== -2,
            mine: deviceId === lease.deviceId,
          }
        : null,
      // 2026-12-19 남은 방송 가능 시간·미납(셀러 기기 전용)
      points: await pointStatus(sellerId).catch(() => null),
      serverTime: Date.now(),
    });
  } catch (e) {
    return fail(e);
  }
}
export async function POST(req: NextRequest) {
  try {
    if (
      req.headers.get("content-type")?.split(";")[0].trim() !==
        "application/json" ||
      req.headers.get("sec-fetch-site") === "cross-site" ||
      Number(req.headers.get("content-length")) > 2_000_000
    )
      return json({ error: "요청 형식을 확인해 주세요." }, 400);
    const origin = req.headers.get("origin");
    if (origin && new URL(origin).host !== req.headers.get("host"))
      return json({ error: "다른 사이트에서 연결할 수 없습니다." }, 403);
    const b = z
      .record(z.string(), z.unknown())
      .parse(await req.json().catch(() => null));
    const action = b.action;
    if (
      ["login", "claim", "redeem", "refresh"].includes(String(action)) &&
      lookupBlocked(req, "klive", 90, 60000)
    )
      throw new StudioError("잠시 후 다시 시도해 주세요.", 429);
    if (action === "login") return json(await login(req, b));
    if (action === "refresh") return json(await refresh(b.refresh));
    if (action === "claim") {
      const { sellerId, ...data } = await claim(b);
      notifyStudio(sellerId);
      return json(data);
    }
    if (action === "redeem") {
      const { sellerId, ...data } = await redeem(b.claim);
      notifyStudio(sellerId);
      return json(data);
    }
    const a = await identify(req),
      { sellerId, deviceId } = a;
    if (action === "connectDirect") return json(await connectDirect(a, b));
    if (action === "switchRoom") return json(await switchRoom(a, b.roomId));
    if (action === "createShow" || action === "saveProducts" || action === "manageProduct") return await saveMobileShow(a, b);
    if (action === "scene" || action === "library")
      return json(await saveProject(a, b));
    if (action === "take" || action === "resume")
      return json(await takeControl(a, b));
    if (action === "confirm") return json(await confirm(a, b));
    if (action === "finish") return json(await finish(a, b));
    if (action === "ack") return json(await acknowledge(a, b));
    if (action === "revoke" || action === "logout") {
      const id = deviceId ?? studioId.parse(b.id);
      await prisma.$transaction([
        prisma.studioDevice.deleteMany({ where: { sellerId, id } }),
        prisma.studioLease.deleteMany({ where: { sellerId, deviceId: id } }),
      ]);
      notifyStudio(sellerId, "devices");
      return json({ ok: true });
    }
    if (deviceId) throw new StudioError("PC에서만 사용할 수 있습니다.", 403);
    if (action === "pair") {
      if (overLimit("studioqr:" + sellerId, 15, 60000))
        throw new StudioError("잠시 후 다시 발급해 주세요.", 429);
      return json(await newPair(sellerId, b.liveId));
    }
    const id = studioId.parse(b.id);
    if (action === "approve") {
      const change = await prisma.studioPair.updateMany({
        where: {
          id,
          sellerId,
          expiresAt: { gt: new Date() },
          claimHash: { not: null },
          approved: false,
        },
        data: { approved: true },
      });
      if (!change.count)
        throw new StudioError("유효한 연결 요청이 없습니다.", 410);
    } else if (action === "cancel") {
      await prisma.studioPair.deleteMany({ where: { sellerId, id } });
    } else throw new StudioError("지원하지 않는 요청입니다.");
    notifyStudio(sellerId);
    return json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
