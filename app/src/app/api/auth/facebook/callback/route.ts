import { NextRequest, NextResponse } from "next/server";
import { hostRoomSession, studioReturnPath } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { absoluteUrl } from "@/lib/appUrl";
import { appCredsFor, enc, facebookRedirectUri, getFbConnection, saveFbConnection, type FbMode } from "@/lib/facebook/connection";
import { exchangeFacebookCode, listFacebookPages } from "@/lib/facebook/graph";

// GET /api/auth/facebook/callback — Facebook 로그인 후 돌아오는 곳 (2026-11-30)
// code → 장기 사용자 토큰 → 내 페이지 목록. 페이지가 1개면 바로 연결, 여러 개면 화면에서 고르게 한다.
// 리다이렉트는 공개 주소(NEXTAUTH_URL) 기준으로 만든다(nginx 뒤 내부 주소 방지).

export async function GET(req: NextRequest) {
  const cookieState = req.cookies.get("fb_oauth_state")?.value;
  const parts = cookieState?.split(".");
  const room = parts?.length === 3 ? parts[1] : "";
  const session = await hostRoomSession(room, true);
  const target = await studioReturnPath(room, "channels");
  const back = (q: string) => {
    const res = NextResponse.redirect(absoluteUrl(`${target}ch=facebook&facebook=${q}`));
    res.cookies.delete("fb_oauth_state");
    return res;
  };
  if (!session || session.user?.role !== "SELLER") return NextResponse.redirect(absoluteUrl("/auth/login"));
  const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id }, select: { id: true } });
  if (!seller) return back("error");

  const sp = new URL(req.url).searchParams;
  const code = sp.get("code");
  const state = sp.get("state");
  if (!code || !state || !cookieState || state !== cookieState) return back("cancelled");
  const mode: FbMode = state.endsWith(".OWN") ? "OWN" : "SERVICE";

  const conn = await getFbConnection(seller.id);
  const creds = appCredsFor(conn, mode);
  if (!creds) return back(mode === "OWN" ? "own_missing" : "env_missing");

  const tok = await exchangeFacebookCode(creds.appId, creds.appSecret, facebookRedirectUri(), code);
  if (!tok.ok) return back("error");
  const userToken = tok.data.access_token;
  const pages = await listFacebookPages(userToken);
  if (!pages.ok) return back("error");

  const base = {
    mode,
    userToken: enc(userToken),
    userTokenExp: new Date(Date.now() + (Number(tok.data.expires_in) || 60 * 24 * 3600) * 1000),
  };
  try {
    if (pages.data.length === 0) {
      await saveFbConnection(seller.id, { ...base, pageId: null, pageName: null, pageToken: null, connectedAt: null });
      return back("no_page");
    }
    if (pages.data.length === 1) {
      const p = pages.data[0];
      await saveFbConnection(seller.id, { ...base, pageId: p.id, pageName: p.name.slice(0, 190), pageToken: enc(p.access_token), connectedAt: new Date() });
      return back("connected");
    }
    // 여러 페이지 — 화면에서 고르게 한다(고르기 전에는 연결 안 됨)
    await saveFbConnection(seller.id, { ...base, pageId: null, pageName: null, pageToken: null, connectedAt: null });
    return back("pick");
  } catch (e) {
    console.error("[facebook/callback]", (e as Error)?.message);
    return back("error");
  }
}
