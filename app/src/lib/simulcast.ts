import "server-only";
// 자체 송출(IVS) → 셀러 YouTube 동시 송출.
// 셀러가 '숏폼·동시 송출 설정'에서 켜 두고 YouTube 채널을 연결해 두면, 방송을 시작할 때
//  1) 셀러 채널에 YouTube 방송·송출 스트림을 자동으로 만들고(lib/youtube/live)
//  2) 중계 작업(ECS Fargate 의 ffmpeg, infra/simulcast-relay)이 IVS 재생 영상을 받아 YouTube 로 그대로 보낸다.
// 방송을 끝내면 중계 작업을 멈추고 YouTube 방송도 종료한다. 실패해도 자체 송출 방송에는 영향을 주지 않는다.
//
// 환경변수(없으면 동시 송출은 '준비 중'으로 표시되고 아무것도 하지 않는다):
//   SIMULCAST_CLUSTER, SIMULCAST_TASK_DEFINITION, SIMULCAST_SUBNETS(쉼표), SIMULCAST_SECURITY_GROUPS(쉼표)
//   SIMULCAST_CONTAINER(기본 relay), SIMULCAST_ASSIGN_PUBLIC_IP(기본 ENABLED), SIMULCAST_REGION(기본 AWS 지역)
import { prisma } from "@/lib/prisma";
import { AWS_REGION, signedFetch } from "@/lib/shortform/aws";
import { completeYoutubeLive, createYoutubeLive, resumableYoutubeLive } from "@/lib/youtube/live";
import { youtubeQuotaRatio } from "@/lib/youtube/quota";
import { getValidYoutubeAccessToken } from "@/lib/youtubeOAuth";

const env = (k: string) => process.env[k]?.trim() || "";
const list = (k: string) => env(k).split(",").map((s) => s.trim()).filter(Boolean);
const region = () => env("SIMULCAST_REGION") || AWS_REGION;

export function simulcastConfigured() {
  return !!(env("SIMULCAST_CLUSTER") && env("SIMULCAST_TASK_DEFINITION") && list("SIMULCAST_SUBNETS").length);
}

async function ecs(target: "RunTask" | "StopTask" | "DescribeTasks", body: object) {
  const host = `ecs.${region()}.amazonaws.com`;
  const res = await signedFetch({
    service: "ecs",
    region: region(),
    method: "POST",
    host,
    path: "/",
    headers: { "content-type": "application/x-amz-json-1.1", "x-amz-target": `AmazonEC2ContainerServiceV20141113.${target}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`중계 작업 ${target} 실패(${res.status}) ${String(data?.message ?? data?.__type ?? "").slice(0, 160)}`);
  return data;
}

async function runRelay(liveStreamId: string, inputUrl: string, outputUrl: string) {
  const data = await ecs("RunTask", {
    cluster: env("SIMULCAST_CLUSTER"),
    taskDefinition: env("SIMULCAST_TASK_DEFINITION"),
    launchType: "FARGATE",
    count: 1,
    startedBy: `simulcast-${liveStreamId}`.slice(0, 36),
    networkConfiguration: {
      awsvpcConfiguration: {
        subnets: list("SIMULCAST_SUBNETS"),
        securityGroups: list("SIMULCAST_SECURITY_GROUPS"),
        assignPublicIp: env("SIMULCAST_ASSIGN_PUBLIC_IP") || "ENABLED",
      },
    },
    overrides: {
      containerOverrides: [
        {
          name: env("SIMULCAST_CONTAINER") || "relay",
          environment: [
            { name: "INPUT_URL", value: inputUrl },
            { name: "OUTPUT_URL", value: outputUrl },
          ],
        },
      ],
    },
  });
  const arn: string | undefined = data?.tasks?.[0]?.taskArn;
  if (!arn) throw new Error(`중계 작업을 시작하지 못했어요. ${String(data?.failures?.[0]?.reason ?? "")}`);
  return arn;
}

export async function getSimulcastSetting(sellerId: string) {
  try {
    const s = await prisma.sellerShortformSetting.findUnique({ where: { sellerId } });
    return { enabled: !!s?.ytSimulcastEnabled };
  } catch {
    return { enabled: false };
  }
}

/** 방송 시작 시 호출. 켜져 있지 않거나 준비가 안 됐으면 조용히 건너뛴다. 같은 방송은 한 번만 시작한다. */
export async function startSimulcast(liveStreamId: string): Promise<{ started: boolean; reason?: string }> {
  try {
    if (!simulcastConfigured()) return { started: false, reason: "not_configured" };
    const live = await prisma.liveStream.findUnique({
      where: { id: liveStreamId },
      select: { id: true, title: true, status: true, platform: true, shareCode: true, sellerId: true, seller: { select: { ivsPlaybackUrl: true, shopName: true } } },
    });
    if (!live || live.status !== "LIVE" || live.platform !== "IVS") return { started: false, reason: "not_ivs_live" };
    if (!(await getSimulcastSetting(live.sellerId)).enabled) return { started: false, reason: "off" };
    if (!live.seller.ivsPlaybackUrl) return { started: false, reason: "no_playback" };
    if ((await youtubeQuotaRatio()) >= 0.9) return record(live.id, live.sellerId, "오늘 YouTube 사용량이 많아 동시 송출을 건너뛰었어요.");

    // 중복 시작 방지: 진행 중(STARTING/LIVE) 기록이 있으면 그대로 둔다
    const existing = await prisma.liveSimulcast.findUnique({ where: { liveStreamId: live.id } });
    if (existing?.status === "LIVE") return healSimulcast(live.id);
    if (existing?.status === "STARTING") return { started: false, reason: "already" };
    await prisma.liveSimulcast.upsert({
      where: { liveStreamId: live.id },
      create: { liveStreamId: live.id, sellerId: live.sellerId, status: "STARTING" },
      update: { status: "STARTING", error: null, broadcastId: null, streamId: null, taskRef: null, startedAt: new Date(), endedAt: null },
    });

    const token = await getValidYoutubeAccessToken(live.sellerId);
    if (!token) return record(live.id, live.sellerId, "YouTube 채널이 연결되지 않아 동시 송출을 하지 못했어요.");
    const yt = await createYoutubeLive(token, {
      title: live.title,
      description: `${live.seller.shopName} 라이브 방송${live.shareCode ? `\n함께 쇼핑하기: ${(env("NEXT_PUBLIC_APP_URL") || env("AUTH_URL")).replace(/\/$/, "")}/live/${live.shareCode}` : ""}`,
    });
    await prisma.liveSimulcast.update({ where: { liveStreamId: live.id }, data: { broadcastId: yt.broadcastId, streamId: yt.streamId } });
    // YouTube 채팅 연동(youtube-sync)이 이 방송의 채팅을 바로 읽도록 채팅 ID 를 미리 넣어 둔다
    if (yt.liveChatId) await prisma.liveStream.update({ where: { id: live.id }, data: { ytLiveChatId: yt.liveChatId, ytNextPageToken: null } }).catch(() => {});
    const arn = await runRelay(live.id, live.seller.ivsPlaybackUrl, yt.rtmpUrl);
    await prisma.liveSimulcast.update({ where: { liveStreamId: live.id }, data: { taskRef: arn, status: "LIVE" } });
    return { started: true };
  } catch (e) {
    const msg = (e as Error).message || "동시 송출을 시작하지 못했어요.";
    console.error("[simulcast] 시작 실패", liveStreamId, msg);
    // 시작하지 못한 YouTube 방송의 채팅방이 남아 있으면 셀러가 직접 켠 방송의 채팅방을 찾지 못한다
    await prisma.liveStream.updateMany({ where: { id: liveStreamId }, data: { ytLiveChatId: null, ytNextPageToken: null } }).catch(() => {});
    await prisma.liveSimulcast.updateMany({ where: { liveStreamId }, data: { status: "FAILED", error: msg.slice(0, 500) } }).catch(() => {});
    return { started: false, reason: msg };
  }
}

/**
 * 방송 도중 중계 작업이 멈췄으면 다시 켠다(2026-12-22). 자동 종료 크론(5분)과 송출 재연결 때 부른다.
 * 유튜브 방송이 살아 있으면 같은 방송으로 이어 보내고, 이미 끝났으면 새 방송을 만든다.
 * 중계 상태를 확인할 수 없으면 겹쳐 보내지 않도록 아무것도 하지 않는다.
 */
export async function healSimulcast(liveStreamId: string): Promise<{ started: boolean; reason?: string }> {
  if (!simulcastConfigured()) return { started: false, reason: "not_configured" };
  try {
    const s = await prisma.liveSimulcast.findUnique({ where: { liveStreamId } });
    if (!s || s.status !== "LIVE" || !s.taskRef) return { started: false, reason: "not_running" };
    const live = await prisma.liveStream.findUnique({
      where: { id: liveStreamId }, select: { status: true, seller: { select: { ivsPlaybackUrl: true } } },
    });
    if (live?.status !== "LIVE" || !live.seller.ivsPlaybackUrl) return { started: false, reason: "not_ivs_live" };
    if (!(await getSimulcastSetting(s.sellerId)).enabled) return { started: false, reason: "off" };
    const data = await ecs("DescribeTasks", { cluster: env("SIMULCAST_CLUSTER"), tasks: [s.taskRef] });
    const task = data?.tasks?.[0];
    const gone = task ? task.lastStatus === "STOPPED" : data?.failures?.[0]?.reason === "MISSING";
    if (!gone) return { started: false, reason: "already" };
    // 두 곳에서 동시에 확인해도 한 곳만 다시 켠다
    const claimed = await prisma.liveSimulcast.updateMany({
      where: { liveStreamId, status: "LIVE", taskRef: s.taskRef }, data: { status: "STARTING", taskRef: null },
    });
    if (!claimed.count) return { started: false, reason: "already" };
    const token = await getValidYoutubeAccessToken(s.sellerId);
    const output = token && s.broadcastId && s.streamId ? await resumableYoutubeLive(token, s.broadcastId, s.streamId) : null;
    if (!output) {
      await prisma.liveSimulcast.update({ where: { liveStreamId }, data: { status: "FAILED", error: "유튜브 방송이 끝나 새 방송으로 다시 시작합니다." } });
      return startSimulcast(liveStreamId);
    }
    const arn = await runRelay(liveStreamId, live.seller.ivsPlaybackUrl, output);
    await prisma.liveSimulcast.update({ where: { liveStreamId }, data: { taskRef: arn, status: "LIVE", error: null } });
    return { started: true };
  } catch (e) {
    const msg = (e as Error).message || "동시 송출을 다시 시작하지 못했어요.";
    console.error("[simulcast] 중계 복구 실패", liveStreamId, msg);
    // 다시 켜는 도중 실패했을 때만 실패로 남긴다(상태 확인 실패는 다음 확인 때 다시 본다)
    await prisma.liveSimulcast.updateMany({ where: { liveStreamId, status: "STARTING", taskRef: null }, data: { status: "FAILED", error: msg.slice(0, 500) } }).catch(() => {});
    return { started: false, reason: msg };
  }
}

async function record(liveStreamId: string, sellerId: string, error: string) {
  await prisma.liveSimulcast
    .upsert({
      where: { liveStreamId },
      create: { liveStreamId, sellerId, status: "FAILED", error },
      update: { status: "FAILED", error },
    })
    .catch(() => {});
  return { started: false, reason: error };
}

/** 방송 종료 시 호출. 중계 작업을 멈추고 YouTube 방송을 끝낸다. */
export async function stopSimulcast(liveStreamId: string) {
  try {
    const s = await prisma.liveSimulcast.findUnique({ where: { liveStreamId } });
    if (!s || s.status === "ENDED") return;
    if (s.taskRef && simulcastConfigured()) {
      await ecs("StopTask", { cluster: env("SIMULCAST_CLUSTER"), task: s.taskRef, reason: "live ended" }).catch((e) => console.error("[simulcast] 중계 중지 실패", e.message));
    }
    if (s.broadcastId) {
      const token = await getValidYoutubeAccessToken(s.sellerId);
      if (token) await completeYoutubeLive(token, s.broadcastId);
    }
    await prisma.liveSimulcast.update({ where: { liveStreamId }, data: { status: s.status === "FAILED" ? "FAILED" : "ENDED", endedAt: new Date() } });
  } catch (e) {
    if ((e as Error).message) console.error("[simulcast] 종료 처리 실패", liveStreamId, (e as Error).message);
  }
}

/** 우리 서버가 이 방송을 YouTube 로 중계하는 중인지(준비 중 포함) */
export async function simulcastRunning(liveStreamId: string): Promise<boolean> {
  try {
    return !!(await prisma.liveSimulcast.findFirst({ where: { liveStreamId, status: { in: ["STARTING", "LIVE"] } }, select: { liveStreamId: true } }));
  } catch {
    return false;
  }
}

/** 이 방송의 YouTube 동시 송출 영상 ID(채팅 연동용) */
export async function simulcastVideoId(liveStreamId: string): Promise<string | null> {
  try {
    const s = await prisma.liveSimulcast.findUnique({ where: { liveStreamId }, select: { broadcastId: true, status: true } });
    return s && (s.status === "LIVE" || s.status === "STARTING") ? s.broadcastId : null;
  } catch {
    return null;
  }
}

export async function simulcastStatus(liveStreamId: string) {
  try {
    const s = await prisma.liveSimulcast.findUnique({ where: { liveStreamId } });
    return s ? { status: s.status, error: s.error, youtubeUrl: s.broadcastId ? `https://www.youtube.com/watch?v=${s.broadcastId}` : null } : null;
  } catch {
    return null;
  }
}
