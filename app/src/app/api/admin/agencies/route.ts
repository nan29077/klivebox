// 에이전시 관리·월 정산 API (최고관리자 전용, 2026-11-24)
// GET                      → 에이전시 목록 + 기본 수수료
// GET ?report=YYYY-MM      → 그달 에이전시별 소속 셀러·매출·수수료·입금 기록(셀러 목록 포함)
// POST { action: "save", id?, ...필드 } | "regenerate" | "defaults" | "import" | "paid" | "unpaid"
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  AgencyError,
  agencyReport,
  agencyTablesReady,
  getAgencyDefaults,
  importPartnersAsAgencies,
  kstMonth,
  listAgencies,
  markAgencyPaid,
  regenerateAgencyCode,
  saveAgency,
  saveAgencyDefaults,
  unmarkAgencyPaid,
} from "@/lib/agency";
import { AGENCY_MAIN_CHANNEL, AGENCY_MAIN_TAG } from "@/lib/accountLabels";
import { agencyLoginReady, approveAgency, explainDbError, linkAgencyLogin, listAgencyAccounts, rejectAgency } from "@/lib/agencyAccount";
import { isReadonlyPreview } from "@/lib/izbeau/readonly";

export const dynamic = "force-dynamic";
const db = prisma as any;

async function admin() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "SUPER_ADMIN") throw new AgencyError("권한이 없습니다.", 403);
  return session.user.id as string;
}
function fail(e: unknown) {
  if (e instanceof AgencyError) return NextResponse.json({ error: e.message }, { status: e.status });
  // 2026-11-28 등록이 안 되던 원인 표시: 읽기 전용 미리보기(운영 DB 보호)·표 없음·옛 Prisma 클라이언트는 이유를 그대로 알려 준다
  const known = explainDbError(e);
  if (known) return NextResponse.json({ error: known.message }, { status: known.status });
  console.error("[admin/agencies]", e);
  return NextResponse.json({ error: "처리 중 오류가 발생했습니다." }, { status: 500 });
}

export async function GET(req: NextRequest) {
  try {
    await admin();
    const ready = await agencyTablesReady();
    const month = req.nextUrl.searchParams.get("report");
    if (month) return NextResponse.json(await agencyReport(db, month, { withSellers: true }));
    const loginReady = ready ? await agencyLoginReady() : false;
    return NextResponse.json({
      ready,
      loginReady,
      readonlyPreview: isReadonlyPreview(),
      mainChannel: AGENCY_MAIN_CHANNEL,
      mainTag: AGENCY_MAIN_TAG,
      thisMonth: kstMonth(),
      defaults: await getAgencyDefaults(),
      agencies: ready ? await listAgencies(db) : [],
      // 로그인 계정이 연결된 에이전시(직접 가입 신청 포함) — 승인 대기·반려 상태
      accounts: loginReady ? await listAgencyAccounts(db) : [],
    });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const adminId = await admin();
    const b = await req.json().catch(() => ({}));
    const action = String(b.action ?? "");
    if (action === "save") return NextResponse.json({ ok: true, agency: await saveAgency(db, b, b.id ? String(b.id) : null) });
    if (action === "regenerate") return NextResponse.json({ ok: true, agency: await regenerateAgencyCode(db, String(b.id ?? "")) });
    if (action === "defaults") return NextResponse.json({ ok: true, defaults: await saveAgencyDefaults(b) });
    if (action === "import") return NextResponse.json(await importPartnersAsAgencies(db));
    if (action === "paid") return NextResponse.json(await markAgencyPaid(db, adminId, b));
    if (action === "unpaid") return NextResponse.json(await unmarkAgencyPaid(db, b));
    // 2026-11-28 에이전시 직접 가입 승인·반려, 대리 등록 에이전시에 로그인 계정 연결
    if (action === "approveApply") return NextResponse.json(await approveAgency(db, adminId, String(b.agencyId ?? "")));
    if (action === "rejectApply") return NextResponse.json(await rejectAgency(db, adminId, String(b.agencyId ?? ""), b.reason));
    if (action === "linkLogin") return NextResponse.json(await linkAgencyLogin(db, adminId, String(b.agencyId ?? ""), b.email));
    return NextResponse.json({ error: "알 수 없는 요청입니다." }, { status: 400 });
  } catch (e) {
    return fail(e);
  }
}
