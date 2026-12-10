// 채널 방송실에서 돌아가기 (2026-12-08, K 라이브 박스) — 방송실 세션(channelBack)일 때만. 돌아갈 곳: 파트너 /middle/live, 에이전시 /agency?tab=live
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { signChannelToken } from "@/lib/impersonation";
import { channelFail } from "../_shared";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const session = await auth();
    const back = session?.user?.channelBack;
    if (!back) return NextResponse.json({ error: "방송실 세션이 아니에요." }, { status: 400 });
    const user = await prisma.user.findUnique({ where: { id: back }, select: { id: true, isActive: true, role: true } });
    if (!user || !user.isActive) return NextResponse.json({ error: "돌아갈 계정을 찾을 수 없어요. 다시 로그인해 주세요." }, { status: 404 });
    return NextResponse.json({ token: signChannelToken(user.id, null), href: user.role === "MIDDLE_ADMIN" ? "/middle/live" : "/agency?tab=live" });
  } catch (e) {
    return channelFail(e, "exit");
  }
}
