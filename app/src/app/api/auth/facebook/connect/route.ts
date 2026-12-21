import { NextRequest, NextResponse } from "next/server";
import { hostRoomSession, studioReturnPath } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { absoluteUrl } from "@/lib/appUrl";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { appCredsFor, facebookRedirectUri, facebookTablesReady, getFbConnection, type FbMode } from "@/lib/facebook/connection";
import { buildFacebookAuthUrl } from "@/lib/facebook/graph";

// GET /api/auth/facebook/connect?mode=SERVICE|OWN — Facebook 로그인(페이지 권한 동의) 화면으로 보낸다 (셀러 전용, 2026-11-30)
// state 를 쿠키에 저장해 callback 에서 확인(CSRF 방지). 준비가 안 됐으면 라이브 화면으로 돌려보내며 이유를 알려 준다.

export async function GET(req: NextRequest) {
  const room = req.nextUrl.searchParams.get("room") || "";
  const session = await hostRoomSession(room, true);
  const target = await studioReturnPath(room, "channels");
  const back = (q: string) => NextResponse.redirect(absoluteUrl(`${target}ch=facebook&facebook=${q}`));
  if (!session || session.user?.role !== "SELLER") return NextResponse.redirect(absoluteUrl("/auth/login"));
  if (await influencerApiBlock(session)) return back("not_allowed");
  const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id }, select: { id: true } });
  if (!seller) return back("error");
  if (!(await facebookTablesReady())) return back("db_not_ready");

  const mode: FbMode = new URL(req.url).searchParams.get("mode") === "OWN" ? "OWN" : "SERVICE";
  const conn = await getFbConnection(seller.id);
  const creds = appCredsFor(conn, mode);
  if (!creds) return back(mode === "OWN" ? "own_missing" : "env_missing");

  const state = `${crypto.randomUUID() + (room ? "." + room : "")}.${mode}`;
  const res = NextResponse.redirect(buildFacebookAuthUrl(creds.appId, facebookRedirectUri(), state));
  res.cookies.set("fb_oauth_state", state, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 600, path: "/" });
  return res;
}
