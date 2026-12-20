// 유튜브 채팅 전달 점검(2026-12-20): 자체 송출 + 유튜브 동시 송출 방송도 [YT채팅전달]이 켜져 있으면 우리 채팅을 유튜브로 보낸다.
// 실행: node --env-file=.env --require <server-only 빈 모듈 대체> --import tsx scripts/live-tests/yt-chat-forward-sim.ts (유튜브 API 는 가짜 응답)
import { prisma } from "@/lib/prisma";
import { forwardSiteChatToYoutube } from "@/lib/youtubeChatForward";
const calls: { url: string; body?: string }[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: any, init?: any) => {
  const u = String(url);
  if (u.includes("googleapis.com")) {
    calls.push({ url: u, body: init?.body });
    if (u.includes("/videos?")) return new Response(JSON.stringify({ items: [{ liveStreamingDetails: { activeLiveChatId: "CHAT-SIM" } }] }), { status: 200 });
    return new Response(JSON.stringify({ id: "m1" }), { status: 200 });
  }
  return realFetch(url, init);
}) as any;
(async () => {
  const seller = await prisma.sellerProfile.findFirstOrThrow({ where: { userId: "klb-dev-live" } });
  const before = { a: seller.youtubeAccessToken, r: seller.youtubeRefreshToken, e: seller.youtubeTokenExpiry };
  await prisma.sellerProfile.update({ where: { id: seller.id }, data: { youtubeAccessToken: "tok", youtubeRefreshToken: null, youtubeTokenExpiry: new Date(Date.now() + 3600_000) } });
  const live = await prisma.liveStream.create({ data: { sellerId: seller.id, shareCode: "yf" + Date.now().toString(36), title: "동시송출 채팅 전달", status: "LIVE", startedAt: new Date(), platform: "IVS", ytChatForward: true } });
  const ok = (c: boolean, m: string) => { if (!c) { throw new Error("실패: " + m); } console.log("✓", m); };
  try {
    await forwardSiteChatToYoutube(live.id, "시청자A", "안녕하세요");
    ok(calls.length === 0, "자체 송출인데 유튜브 동시 송출이 없으면 보내지 않음");
    await prisma.liveSimulcast.create({ data: { liveStreamId: live.id, sellerId: seller.id, broadcastId: "VID123", status: "LIVE" } });
    await forwardSiteChatToYoutube(live.id, "시청자A", "안녕하세요");
    const post = calls.find(c => c.url.includes("liveChat/messages"));
    ok(!!calls.find(c => c.url.includes("VID123")), "동시 송출 유튜브 방송(VID123)에서 채팅방 찾기");
    ok(!!post && String(post.body).includes("[K 라이브 박스] 시청자A: 안녕하세요") && String(post.body).includes("CHAT-SIM"), "유튜브 채팅에 \"[K 라이브 박스] 시청자A: 안녕하세요\" 게시");
    const n = calls.length;
    await prisma.liveStream.update({ where: { id: live.id }, data: { ytChatForward: false } });
    await forwardSiteChatToYoutube(live.id, "시청자A", "끈 뒤");
    ok(calls.length === n, "[YT채팅전달 OFF]면 보내지 않음");
    await prisma.liveStream.update({ where: { id: live.id }, data: { ytChatForward: true, platform: "FACEBOOK" } });
    await forwardSiteChatToYoutube(live.id, "시청자A", "페북");
    ok(calls.length === n, "페이스북 방송은 유튜브로 보내지 않음(기존대로)");
    await prisma.liveSimulcast.deleteMany({ where: { liveStreamId: live.id } });
    await prisma.liveStream.update({ where: { id: live.id }, data: { platform: "YOUTUBE", externalUrl: "https://www.youtube.com/watch?v=LINK9", ytLiveChatId: null } });
    await forwardSiteChatToYoutube(live.id, "시청자B", "링크 방송");
    ok(!!calls.slice(n).find(c => c.url.includes("LINK9")) && !!calls.slice(n).find(c => String(c.body).includes("시청자B: 링크 방송")), "유튜브 링크 방송은 기존처럼 전달");
  } finally {
    await prisma.liveSimulcast.deleteMany({ where: { liveStreamId: live.id } });
    await prisma.liveStream.delete({ where: { id: live.id } });
    await prisma.sellerProfile.update({ where: { id: seller.id }, data: { youtubeAccessToken: before.a, youtubeRefreshToken: before.r, youtubeTokenExpiry: before.e } });
    await prisma.$disconnect();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
