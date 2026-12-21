import { NextRequest, NextResponse } from "next/server";
import { roomAuth, studioAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { dec, enc, facebookStatus, facebookTablesReady, getFbConnection, saveFbConnection } from "@/lib/facebook/connection";
import { listFacebookPages } from "@/lib/facebook/graph";

// 셀러 Facebook 페이지 연결 관리 (2026-11-30)
// GET  → 연결 상태(+ 고를 페이지 목록)
// POST { action: "save_own_app", appId, appSecret }  셀러 개인 Meta 앱 저장
//      { action: "set_mode", mode: "SERVICE"|"OWN" }   연결 방식 바꾸기(바꾸면 기존 페이지 연결은 끊긴다)
//      { action: "pick_page", pageId }                 여러 페이지 중 하나 고르기
//      { action: "settings", maskName?, botSend? }     이름 가리기·챗봇 메시지 보내기
//      { action: "disconnect" }                        연결 끊기

async function sellerOf(readOnly = false) {
  const session = await (readOnly ? roomAuth() : auth());
  if (!session || session.user?.role !== "SELLER") return { error: NextResponse.json({ error: "라이브 셀러만 이용할 수 있어요." }, { status: 403 }) };
  const blocked = await influencerApiBlock(session);
  if (blocked) return { error: blocked };
  const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id }, select: { id: true } });
  if (!seller) return { error: NextResponse.json({ error: "라이브 셀러 정보를 찾을 수 없어요." }, { status: 404 }) };
  return { sellerId: seller.id };
}

export async function GET() {
  const s = await sellerOf(true);
  if ("error" in s) return s.error;
  const status = await facebookStatus(s.sellerId);
  let pages: { id: string; name: string }[] = [];
  if (status.needsPick) {
    const conn = await getFbConnection(s.sellerId);
    const token = dec(conn?.userToken);
    if (token) {
      const r = await listFacebookPages(token);
      if (r.ok) pages = r.data.map((p) => ({ id: p.id, name: p.name }));
    }
  }
  return NextResponse.json({ ...status, pages });
}

export async function POST(req: NextRequest) {
  const s = await sellerOf();
  if ("error" in s) return s.error;
  if (!(await facebookTablesReady())) return NextResponse.json({ error: "Facebook 연동을 준비하고 있어요. 준비되면 바로 연결할 수 있어요." }, { status: 503 });
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || "");
  const conn = await getFbConnection(s.sellerId);
  const cleared = { userToken: null, userTokenExp: null, pageId: null, pageName: null, pageToken: null, connectedAt: null, botSend: false };

  if (action === "save_own_app") {
    const appId = String(body.appId || "").trim();
    const appSecret = String(body.appSecret || "").trim();
    if (!/^\d{6,30}$/.test(appId)) return NextResponse.json({ error: "앱 ID는 Meta 개발자 화면에 보이는 숫자를 그대로 넣어 주세요." }, { status: 400 });
    if (!appSecret && !conn?.ownAppSecret) return NextResponse.json({ error: "앱 비밀 키를 넣어 주세요." }, { status: 400 });
    if (appSecret && !/^[0-9a-f]{16,64}$/i.test(appSecret)) return NextResponse.json({ error: "앱 비밀 키 형식이 맞지 않아요. Meta 앱 설정 › 기본 설정의 '앱 시크릿 코드'를 그대로 복사해 넣어 주세요." }, { status: 400 });
    const appChanged = conn?.ownAppId && conn.ownAppId !== appId;
    await saveFbConnection(s.sellerId, {
      mode: "OWN",
      ownAppId: appId,
      ...(appSecret ? { ownAppSecret: enc(appSecret) } : {}),
      // 다른 앱으로 바꾸면 그 앱으로 받은 연결은 쓸 수 없어 끊는다
      ...(appChanged || conn?.mode !== "OWN" ? cleared : {}),
    });
    return NextResponse.json({ ok: true, status: await facebookStatus(s.sellerId) });
  }

  if (action === "set_mode") {
    const mode = body.mode === "OWN" ? "OWN" : "SERVICE";
    if ((conn?.mode === "OWN" ? "OWN" : "SERVICE") !== mode) await saveFbConnection(s.sellerId, { mode, ...cleared });
    return NextResponse.json({ ok: true, status: await facebookStatus(s.sellerId) });
  }

  if (action === "pick_page") {
    const pageId = String(body.pageId || "");
    const token = dec(conn?.userToken);
    if (!token) return NextResponse.json({ error: "Facebook 로그인이 만료됐어요. 다시 연결해 주세요." }, { status: 400 });
    const r = await listFacebookPages(token);
    if (!r.ok) return NextResponse.json({ error: "페이지 목록을 불러오지 못했어요. 다시 연결해 주세요." }, { status: 400 });
    const p = r.data.find((x) => x.id === pageId);
    if (!p) return NextResponse.json({ error: "고른 페이지를 찾을 수 없어요." }, { status: 400 });
    await saveFbConnection(s.sellerId, { pageId: p.id, pageName: p.name.slice(0, 190), pageToken: enc(p.access_token), connectedAt: new Date() });
    return NextResponse.json({ ok: true, status: await facebookStatus(s.sellerId) });
  }

  if (action === "settings") {
    const data: { maskName?: boolean; botSend?: boolean } = {};
    if (typeof body.maskName === "boolean") data.maskName = body.maskName;
    if (typeof body.botSend === "boolean") {
      if (body.botSend && !(conn?.pageId && conn?.pageToken)) return NextResponse.json({ error: "Facebook 페이지를 먼저 연결해 주세요." }, { status: 400 });
      data.botSend = body.botSend;
    }
    await saveFbConnection(s.sellerId, data);
    return NextResponse.json({ ok: true, status: await facebookStatus(s.sellerId) });
  }

  if (action === "disconnect") {
    if (conn) await saveFbConnection(s.sellerId, cleared);
    return NextResponse.json({ ok: true, status: await facebookStatus(s.sellerId) });
  }

  return NextResponse.json({ error: "알 수 없는 요청이에요." }, { status: 400 });
}
