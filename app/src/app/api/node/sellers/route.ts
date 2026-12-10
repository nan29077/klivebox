// 총판 예전 화면용 API — 2026-11-24 사용 중지
// 총판 화면은 '총판 관리'(/node/mall, /api/network)로 모두 옮겨져 이 API 를 쓰는 화면이 없다.
// 예전 코드는 전체 셀러·브랜드 목록을 보여 주고, 바로 승인된 셀러·브랜드·중간 계정을 만들 수 있어
// (실서버 테스트 로그인 계정으로도 쓸 수 있는 구멍) 닫아 둔다. 예전 코드는 git 기록에 남아 있다.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const gone = () =>
  NextResponse.json({ error: "이 기능은 '총판 관리' 화면으로 옮겨졌어요." }, { status: 410 });

export const GET = gone;
export const POST = gone;
export const PATCH = gone;
export const PUT = gone;
export const DELETE = gone;
