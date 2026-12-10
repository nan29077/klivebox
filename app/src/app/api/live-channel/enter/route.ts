// 채널 방송실 들어가기 (2026-12-08, K 라이브 박스) — POST { slotNo } → 짧게 쓰는 서명 토큰. 화면이 signIn("channel") 으로 그 방송실 계정에 들어간다.
// 방송실 안에서는 셀러 라이브 스튜디오를 그대로 쓰고, 위 띠의 [채널로 돌아가기]로 본인 계정에 돌아온다(/api/live-channel/exit).
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { requireHost, slotUserId } from "@/lib/liveChannel";
import { signChannelToken } from "@/lib/impersonation";
import { channelFail } from "../_shared";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const host = await requireHost(await auth());
    const body = await req.json().catch(() => ({}));
    const slotNo = Math.floor(Number(body?.slotNo));
    const userId = await slotUserId(host.hostType, host.hostId, slotNo);
    return NextResponse.json({ token: signChannelToken(userId, host.userId) });
  } catch (e) {
    return channelFail(e, "enter");
  }
}
