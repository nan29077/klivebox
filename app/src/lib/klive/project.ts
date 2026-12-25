import { sceneArt } from "./art";
import { pointStatus } from "@/lib/live/pointDebt";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { isOwnUploadUrl } from "@/lib/ownUploadUrl";
import {
  allImages,
  blankScene,
  emptyLibrary,
  librarySchema,
  sceneSchema,
  stickers,
  type Scene,
  publicArt,
} from "./model";
import { type Actor, StudioError, ownedLive, secretSchema } from "./auth";
import { notifyStudio } from "./events";
import { notifyLiveProducts } from "@/lib/live/productEvents";

const sk = (sellerId: string, scope: string) => ({
  sellerId_scope: { sellerId, scope },
});
export async function readScene(sellerId: string, id: string) {
  const item = await prisma.studioProject.findUnique({
    where: sk(sellerId, id),
  });
  return {
    revision: item?.revision ?? 0,
    data: item ? sceneSchema.parse(JSON.parse(item.body)) : blankScene(),
  };
}
export async function readLibrary(sellerId: string) {
  const item = await prisma.studioProject.findUnique({
    where: sk(sellerId, "library"),
  });
  return {
    revision: item?.revision ?? 0,
    data: item ? librarySchema.parse(JSON.parse(item.body)) : emptyLibrary(),
  };
}
export async function saveProject(actor: Actor, b: Record<string, unknown>) {
  const { sellerId } = actor;
  const scope =
    b.action === "library"
      ? "library"
      : b.liveId === "draft"
        ? "draft"
        : (await ownedLive(sellerId, b.liveId)).id;
  const revision = z.number().int().nonnegative().parse(b.revision);
  const data =
    scope === "library"
      ? librarySchema.parse(b.data)
      : sceneSchema.parse(b.data);
  const scenes =
    "layers" in data ? [data] : data.saved.map((item) => item.scene);
  const urls = [
    ...new Set([
      ...scenes.flatMap(allImages),
      ...("images" in data
        ? [...data.images, ...data.clips.flatMap((c) => [c.src, c.sheet])]
        : []),
    ]),
  ].filter(
    (u) =>
      !sceneArt.includes(u) &&
      !stickers.some((s) => s.src === u) &&
      !/^\/hq\/chat-effects\/[\w-]+\.webp$/.test(u),
  );
  const registered = urls.length
    ? await prisma.studioProject.findMany({
        where: {
          sellerId,
          scope: { startsWith: "asset-" },
          body: { in: urls },
        },
        select: { body: true },
      })
    : [];
  if (
    urls.some(
      (u) => !isOwnUploadUrl(u) || !registered.some((x) => x.body === u),
    ) ||
    scenes.some((s) => s.layers.some((l) => l.art && !publicArt.has(l.art)))
  )
    throw new StudioError("본인 보관함의 이미지만 사용해 주세요.");
  const body = JSON.stringify(data);
  if (Buffer.byteLength(body) > 1800000)
    throw new StudioError("디자인 보관함 용량을 확인해 주세요.");
  const conflict = () =>
    new StudioError(
      "다른 기기에서 먼저 수정했습니다. 최신 설정을 받은 후 다시 적용해 주세요.",
      409,
    );
  if (!revision) {
    try {
      await prisma.studioProject.create({ data: { sellerId, scope, body } });
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") throw conflict();
      throw e;
    }
  } else {
    const changed = await prisma.studioProject.updateMany({
      where: { sellerId, scope, revision },
      data: { body, revision: { increment: 1 } },
    });
    if (!changed.count) throw conflict();
  }
  notifyStudio(sellerId, "design");
  return { revision: revision + 1, data };
}
export async function acknowledge(a: Actor, b: Record<string, unknown>) {
  if (!a.deviceId) throw new StudioError("기기 인증이 필요합니다.", 403);
  const live = await ownedLive(a.sellerId, b.liveId);
  const lease = await prisma.studioLease.findUnique({
    where: { sellerId: a.sellerId },
  });
  const revision = z.number().int().min(-1).parse(b.revision);
  if (
    !lease ||
    lease.nonce !== secretSchema.parse(b.nonce) ||
    lease.liveId !== live.id ||
    lease.deviceId !== a.deviceId ||
    live.status !== "LIVE" ||
    lease.applied === -2 ||
    !lease.streamId ||
    lease.streamId !== live.ivsStreamId
  )
    throw new StudioError("송출 연결이 변경되었습니다.", 409);
  const current = await readScene(a.sellerId, live.id);
  const applied = revision === current.revision ? revision : -1;
  const ok = await prisma.studioLease.updateMany({
    where: {
      sellerId: a.sellerId,
      nonce: lease.nonce,
      // 서버와 잠시 연락이 끊겨 만료됐어도 영상이 이어지고 다른 기기가 이어받지 않았으면 되살린다(2026-12-22).
    },
    data: { applied, expiresAt: new Date(Date.now() + 90000) },
  });
  if (!ok.count) throw new StudioError("송출 연결이 변경되었습니다.", 409);
  if (lease.applied !== applied) {
    notifyStudio(a.sellerId, "applied");
    notifyLiveProducts(live.id);
  }
  // 2026-12-19 앱 방송 화면에 남은 방송 가능 시간과 경고를 보여 준다(약 24초마다 갱신)
  const points = await pointStatus(a.sellerId).catch(() => null);
  return { ok: true, revision: current.revision, paused: live.isPaused, points };
}
export async function purchaseOutput(
  sellerId: string,
  liveId: string,
): Promise<Scene["purchase"]> {
  const row = await prisma.studioProject.findUnique({
    where: sk(sellerId, liveId),
  });
  if (!row) return "web";
  const source = sceneSchema.parse(JSON.parse(row.body)).purchase;
  if (source !== "app") return source;
  const lease = await prisma.studioLease.findFirst({
    where: {
      sellerId,
      liveId,
      streamId: { not: null },
      applied: row.revision,
      expiresAt: { gt: new Date() },
    },
  });
  return lease ? "app" : "web";
}
