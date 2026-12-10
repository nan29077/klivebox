import { NextResponse } from "next/server";
import { getAppOrigin } from "@/lib/appOrigin";
import { handleInboundMo } from "@/lib/moInbound";
import { parseInboundMo, verifyInboundSecret } from "@/lib/moProvider";

export const dynamic = "force-dynamic";

/**
 * MO 수신 webhook — 제공업체가 문자 수신 시 호출하는 주소.
 *
 * 업체에 등록할 주소:  https://<도메인>/api/mo/inbound
 * 인증: MO_INBOUND_SECRET 환경변수를 설정하면
 *       헤더 x-mo-secret / Authorization: Bearer / ?secret= 중 하나로 검사한다.
 *
 * JSON 과 form 형식을 모두 받는다 (업체마다 다르므로).
 */
export async function POST(request: Request) {
  try {
    const contentType = request.headers.get("content-type") || "";
    let payload: Record<string, unknown> = {};

    if (contentType.includes("application/json")) {
      payload = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    } else {
      const form = await request.formData().catch(() => null);
      if (form) payload = Object.fromEntries(form.entries()) as Record<string, unknown>;
    }

    if (!verifyInboundSecret(request, payload)) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }

    const mo = parseInboundMo(payload);
    if (!mo) {
      return NextResponse.json({ error: "invalid payload" }, { status: 400 });
    }

    const result = await handleInboundMo(mo, getAppOrigin(request));

    // 업체 재시도를 막기 위해 처리 실패(셀러 없음 등)도 200 으로 응답한다.
    return NextResponse.json({ ok: result.ok, reason: result.reason ?? null });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "unknown";
    console.error("[mo/inbound]", message);
    // 서버 오류는 재시도 받을 수 있도록 500
    return NextResponse.json({ error: "internal error" }, { status: 500 });
  }
}

// 업체가 연결 확인용으로 GET 을 호출하는 경우가 있어 응답만 돌려준다.
export async function GET() {
  return NextResponse.json({ ok: true, endpoint: "mo-inbound" });
}
