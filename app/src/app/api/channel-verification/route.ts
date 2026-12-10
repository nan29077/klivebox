import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// SNS 채널 구독 인증(PICK 채널 인증 할인)은 2026-11-23 폐지됐다.
// 지난 인증 기록(channel_verifications)은 지우지 않고 보존하며, 새 신청·승인·조회는 받지 않는다.
const closed = () => NextResponse.json({ error: "채널 인증은 종료됐어요. 셀러 구독·알림을 이용해 주세요." }, { status: 410 });

export async function GET() {
  return NextResponse.json({ verifications: [], closed: true });
}
export async function POST() {
  return closed();
}
export async function PATCH() {
  return closed();
}
