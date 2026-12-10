import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  MO_CODE_LENGTH,
  formatMoNumber,
  isValidMoCode,
  moRepresentative,
  nextAvailableMoCode,
} from "@/lib/moTemplate";

export const dynamic = "force-dynamic";

/**
 * 셀러 고유번호 배정.
 *
 * 1588 대표번호(MO_REPRESENTATIVE_NUMBER) 뒤에 셀러마다 다른 4자리를 붙여 쓴다.
 *   1588-1234-0007  ←  대표번호 15881234 + 셀러코드 0007
 * 대표번호는 모두가 공유하므로 DB 에는 4자리 코드만 저장한다.
 */

/**
 * Prisma 오류를 사람이 읽을 수 있는 JSON 으로 바꾼다.
 * 그냥 던지면 Next 가 본문 없는 500 을 내려 화면에 "Unexpected end of JSON input" 이 뜬다.
 */
function toJsonError(e: unknown) {
  const code = (e as { code?: string })?.code;
  const msg = (e as { message?: string })?.message ?? "";
  // P2002 = unique 제약 충돌 (동시 요청 경합으로 같은 코드가 중복 배정될 때)
  if (code === "P2002") {
    return NextResponse.json(
      { error: "방금 다른 셀러에게 배정된 번호입니다. 다시 시도해 주세요." },
      { status: 409 },
    );
  }
  // P2022 = DB 에 컬럼이 없음 (마이그레이션 SQL 미적용). moCode 문자열은 제외.
  if (code === "P2022" || /Unknown column/i.test(msg)) {
    return NextResponse.json(
      {
        error:
          "DB 에 셀러 고유번호(moCode) 칸이 아직 없습니다. scripts/sql/2026-08-28_mo_code.sql 을 먼저 실행해 주세요.",
      },
      { status: 500 },
    );
  }
  console.error("[mo-number]", msg || e);
  return NextResponse.json({ error: "처리 중 오류가 발생했습니다." }, { status: 500 });
}

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.id) return { error: "로그인이 필요합니다.", status: 401 as const };
  if ((session.user as any).role !== "SUPER_ADMIN") {
    return { error: "관리자만 접근할 수 있습니다.", status: 403 as const };
  }
  return { ok: true as const };
}

function representative(): string {
  return moRepresentative();
}

// GET: 셀러별 고유번호 배정 현황
export async function GET(request: Request) {
  try {
    const guard = await requireAdmin();
    if ("error" in guard) {
      return NextResponse.json({ error: guard.error }, { status: guard.status });
    }

    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") || "").trim();

    // 번호는 "셀러(사람)"에게 배정한다 — 이름·이메일로도 찾을 수 있게 한다.
    const rows = await prisma.sellerProfile.findMany({
      where: q
        ? {
            OR: [
              { shopName: { contains: q } },
              { user: { name: { contains: q } } },
              { user: { email: { contains: q } } },
            ],
          }
        : undefined,
      orderBy: { shopName: "asc" },
      take: 300,
      select: {
        id: true,
        shopName: true,
        slug: true,
        moCode: true,
        moEnabled: true,
        user: { select: { name: true, email: true } },
      },
    });

    const rep = representative();
    const sellers = rows.map((r) => ({
      id: r.id,
      sellerName: r.user?.name || "(이름 없음)",
      sellerEmail: r.user?.email || "",
      shopName: r.shopName,
      slug: r.slug,
      moCode: r.moCode,
      /** 화면에 그대로 보여줄 전체 번호 */
      moNumber: formatMoNumber(rep, r.moCode) || null,
      moEnabled: r.moEnabled,
    }));

    return NextResponse.json({ sellers, representativeNumber: rep });
  } catch (e) {
    return toJsonError(e);
  }
}

// PATCH: 특정 셀러의 고유번호 배정 / 자동발급 / 해제 / moEnabled 토글
export async function PATCH(request: Request) {
  try {
    const guard = await requireAdmin();
    if ("error" in guard) {
      return NextResponse.json({ error: guard.error }, { status: guard.status });
    }

    const body = await request.json().catch(() => ({}));
    const sellerId = String(body?.sellerId || "");
    if (!sellerId) {
      return NextResponse.json({ error: "셀러를 지정해 주세요." }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};

    // ── moEnabled 토글 (단독 또는 moCode 변경과 같이) ──
    if (typeof body?.moEnabled === "boolean") {
      updateData.moEnabled = body.moEnabled;
    }

    // ── moCode 변경이 필요한 경우에만 처리 ──
    const hasCodeChange = body?.auto === true || "moCode" in body;
    if (hasCodeChange) {
      let moCode: string | null;

      if (body?.auto === true) {
        // 자동 발급 — 이미 쓰고 있는 코드를 피해서 가장 작은 빈 번호를 준다
        const used = await prisma.sellerProfile.findMany({
          where: { moCode: { not: null } },
          select: { moCode: true },
        });
        moCode = nextAvailableMoCode(
          used.map((u) => u.moCode).filter((c): c is string => Boolean(c)),
        );
        if (!moCode) {
          return NextResponse.json(
            { error: "남은 번호가 없습니다. 자릿수를 늘려야 합니다." },
            { status: 400 },
          );
        }
      } else {
        const raw = body?.moCode;
        const trimmed = String(raw ?? "").trim();
        if (raw === null || trimmed === "") {
          moCode = null;
        } else {
          // 7 처럼 짧게 적어도 0007 로 채워 준다
          const padded = trimmed.replace(/[^0-9]/g, "").padStart(MO_CODE_LENGTH, "0");
          if (!isValidMoCode(padded)) {
            return NextResponse.json(
              { error: `고유번호는 숫자 ${MO_CODE_LENGTH}자리여야 합니다.` },
              { status: 400 },
            );
          }
          if (Number(padded) === 0) {
            return NextResponse.json(
              { error: "0000 은 미배정과 헷갈려 사용할 수 없습니다." },
              { status: 400 },
            );
          }
          moCode = padded;
        }
      }

      // 다른 셀러가 이미 쓰는 번호인지 확인 (DB unique 제약과 별개로 친절한 메시지)
      if (moCode) {
        const taken = await prisma.sellerProfile.findFirst({
          where: { moCode, NOT: { id: sellerId } },
          select: { shopName: true },
        });
        if (taken) {
          return NextResponse.json(
            { error: `이미 '${taken.shopName}' 셀러가 쓰고 있는 번호입니다.` },
            { status: 400 },
          );
        }
      }

      updateData.moCode = moCode;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: "변경할 내용이 없습니다." }, { status: 400 });
    }

    const updated = await prisma.sellerProfile.update({
      where: { id: sellerId },
      data: updateData,
      select: { id: true, moCode: true, moEnabled: true },
    });

    return NextResponse.json({
      success: true,
      id: updated.id,
      moCode: updated.moCode,
      moNumber: formatMoNumber(representative(), updated.moCode) || null,
      moEnabled: updated.moEnabled,
    });
  } catch (e) {
    return toJsonError(e);
  }
}
