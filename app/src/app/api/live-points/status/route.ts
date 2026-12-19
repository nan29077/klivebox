import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { pointStatus, requestCharge, walletLive } from "@/lib/live/pointDebt";
import { pointPayer } from "@/lib/live/pointCharge";

export const dynamic = "force-dynamic";

// 자체 송출 포인트 미납·남은 시간(2026-12-19) — 대시보드 빨간 안내용.
//  · 라이브 셀러(방송실 포함): 자기 지갑
//  · 파트너·에이전시 대표: 채널 지갑(방송실 1). 채널이 없으면 null
// POST { action: "charge_request", kind: "charge" | "debt" } — 본사에 충전·결제 요청(기록 + 알림)
export async function GET() {
  const t = await pointPayer(await auth());
  if (!t) return NextResponse.json({ status: null }, { headers: { "Cache-Control": "private, no-store" } });
  const status = await pointStatus(t.sellerId);
  // 채널 대표 화면은 방송실 중 하나라도 방송 중인지로 본다
  if (t.host) status.live = await walletLive(t.sellerId);
  return NextResponse.json({ status, host: t.host }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  if (req.headers.get("sec-fetch-site") === "cross-site") return NextResponse.json({ error: "요청을 확인해 주세요." }, { status: 403 });
  const t = await pointPayer(await auth());
  if (!t) return NextResponse.json({ error: "자체 송출을 쓰는 계정만 요청할 수 있어요." }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  if (body?.action !== "charge_request") return NextResponse.json({ error: "지원하지 않는 요청입니다." }, { status: 400 });
  const r = await requestCharge(t.sellerId, body.kind === "debt" ? "debt" : "charge", t.userId);
  return NextResponse.json({ ...r, message: r.again ? "이미 충전 요청을 보냈어요. 본사에서 확인하고 있어요." : "본사에 충전 요청을 보냈어요. 입금 안내를 받으면 결제해 주세요." });
}
