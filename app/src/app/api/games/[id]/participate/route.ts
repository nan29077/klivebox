import { NextRequest, NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { usesParticipants } from "@/lib/gameTypes";

export const dynamic = "force-dynamic";

function parseConfig(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

// BOX_OPEN: 확률(prob) 가중치에 따라 박스 하나를 뽑는다
function pickBox(cfg: Record<string, unknown>) {
  const boxes = Array.isArray(cfg.boxes) ? (cfg.boxes as Record<string, unknown>[]) : [];
  if (boxes.length === 0) return { label: "결과 없음", kind: "MISS", boxIndex: -1 };
  const weights = boxes.map((b) => Math.max(0, Number(b.prob) || 0));
  const totalW = weights.reduce((a, b) => a + b, 0);
  let pickIdx = 0;
  if (totalW > 0) {
    let r = Math.random() * totalW;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        pickIdx = i;
        break;
      }
    }
  } else {
    pickIdx = Math.floor(Math.random() * boxes.length);
  }
  const box = boxes[pickIdx] || { label: "결과 없음", kind: "MISS" };
  return { label: String(box.label ?? ""), kind: String(box.kind ?? "MISS"), boxIndex: pickIdx };
}

// POST: 게임 참여 등록 (★ 로그인 필수)
//
// 예전에는 비회원도 이름만 적으면 참여할 수 있었는데, 그 이름이 곧 신원이라
// 두 가지 구멍이 있었다.
//   1) 익명 투표는 이름조차 없어 중복 판정이 아예 안 걸렸다. 시크릿 창을 열면
//      한 사람이 원하는 만큼 투표할 수 있어, 투표로 상품을 정하면 조작이 됐다.
//   2) 남의 이름을 그대로 적고 참여하면 그 사람의 답을 덮어썼다.
//      선착순 키워드에서 남을 탈락시킬 수 있었다.
// 계정을 신원으로 삼으면 둘 다 한 번에 닫힌다. 당첨 쿠폰도 계정이 있어야
// 받을 수 있으니 참여자에게도 이득이다.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } },
) {
  try {
    const { id } = await Promise.resolve(params);
    const game = await prisma.game.findUnique({
      where: { id },
      select: { id: true, type: true, status: true, config: true },
    });
    if (!game) return NextResponse.json({ error: "게임을 찾을 수 없습니다" }, { status: 404 });

    // ★ 로그인 필수 — 계정 하나가 한 사람이다.
    //   게임 상태를 알려주기 전에 먼저 막는다(로그인 안 한 쪽에는 아무것도 흘리지 않는다).
    // auth() 는 상황에 따라 그 자리에서 바로 예외를 던지기도 한다.
    // .catch() 만으로는 그 경우가 잡히지 않아 500 이 나가므로 try 로 감싼다.
    // 확인에 실패하면 '로그인 안 됨' 으로 보고 참여를 막는다(안전한 쪽으로).
    let userId: string | null = null;
    let sessionName: string | null = null;
    try {
      const session = await auth();
      userId = session?.user?.id ?? null;
      sessionName = session?.user?.name ?? null;
    } catch {
      userId = null;
      sessionName = null;
    }
    if (!userId) {
      return NextResponse.json(
        { error: "로그인 후 참여할 수 있습니다", needLogin: true },
        { status: 401 },
      );
    }

    // 시청자 참여형 게임만 참여 가능
    if (!usesParticipants(game.type)) {
      return NextResponse.json({ error: "시청자 참여가 없는 게임입니다" }, { status: 400 });
    }
    // 셀러가 '참여 열기'(RUNNING)한 동안에만 참여 가능
    if (game.status !== "RUNNING") {
      return NextResponse.json({ error: "현재 참여 가능한 게임이 아닙니다" }, { status: 400 });
    }

    const cfg = parseConfig(game.config);
    const body = await req.json().catch(() => ({}));
    const rawName = typeof body.name === "string" ? body.name.trim() : "";
    const rawEntry = body.entry != null ? String(body.entry).trim() : "";

    // 투표는 '누가 무엇을 골랐는지' 드러나면 안 된다(익명 투표가 원래 설계다).
    // 중복은 계정으로 막되, 저장·표시되는 이름은 '익명' 으로 둔다.
    const isVote = game.type === "VOTE";
    if (!isVote && !rawName && !sessionName) {
      return NextResponse.json({ error: "이름(닉네임)을 입력해주세요" }, { status: 400 });
    }
    const name = isVote ? "익명" : (rawName || sessionName || "참여자").slice(0, 40);

    // ── 타입별 입력 검증 & 저장값 결정 ──
    //
    // ★ 정답 여부(correct)는 응답에 담지 않는다.
    //   예전에는 제출하자마자 맞았는지 알려줬는데, 퀴즈는 답을 다시 낼 수 있어서
    //   1번→오답, 2번→오답, 3번→정답 식으로 네 번이면 반드시 맞힐 수 있었다.
    //   마지막에 저장된 답이 정답으로 남으니 사실상 전원 정답이 된다.
    //   정답은 셀러가 결과를 발표할 때(방송 화면) 공개한다.
    let entry: string | null = null;
    let result: string | undefined; // 응답에 포함할 즉시 결과 (BOX_OPEN — 서버가 뽑은 박스)

    switch (game.type) {
      case "SEQUENTIAL": {
        // 이름만 저장
        entry = null;
        break;
      }
      case "KEYWORD": {
        if (!rawEntry) return NextResponse.json({ error: "키워드를 입력해주세요" }, { status: 400 });
        entry = rawEntry.slice(0, 100);
        // 맞았는지는 알려주지 않는다 — 결과 발표 때 방송 화면에서 공개된다
        break;
      }
      case "NUMBER_GUESS": {
        const num = Number(rawEntry);
        if (rawEntry === "" || !Number.isFinite(num)) {
          return NextResponse.json({ error: "숫자를 입력해주세요" }, { status: 400 });
        }
        const min = Number.isFinite(Number(cfg.min)) ? Number(cfg.min) : -Infinity;
        const max = Number.isFinite(Number(cfg.max)) ? Number(cfg.max) : Infinity;
        if (num < min || num > max) {
          return NextResponse.json(
            { error: `${cfg.min ?? ""} ~ ${cfg.max ?? ""} 범위의 숫자를 입력해주세요` },
            { status: 400 },
          );
        }
        entry = String(num);
        break;
      }
      case "QUIZ":
      case "VOTE": {
        const choices = Array.isArray(cfg.choices) ? (cfg.choices as unknown[]) : [];
        const idx = Number(rawEntry);
        if (!Number.isInteger(idx) || idx < 0 || idx >= choices.length) {
          return NextResponse.json({ error: "선택지를 골라주세요" }, { status: 400 });
        }
        entry = String(idx);
        // 퀴즈 정답 여부도 알려주지 않는다 (위 설명 참고)
        break;
      }
      case "BOX_OPEN": {
        // 참여 즉시 확률에 따라 박스 오픈 → 결과 반환 & 저장
        const box = pickBox(cfg);
        entry = JSON.stringify(box);
        result = box.label;
        break;
      }
      default:
        entry = rawEntry ? rawEntry.slice(0, 100) : null;
    }

    // ── 중복 참여 방지: 계정 기준 ──
    // 이름으로 판단하던 시절에는 남의 이름을 적어 그 사람 답을 덮어쓸 수 있었다.
    // 이제는 자기 계정의 참여 기록만 찾으므로 남의 것을 건드릴 수 없다.
    const existing = await prisma.gameParticipant.findFirst({
      where: { gameId: id, userId },
      select: { id: true },
    });

    if (existing) {
      // BOX_OPEN 은 재오픈 불가 (이미 뽑음)
      if (game.type === "BOX_OPEN") {
        return NextResponse.json({ error: "이미 박스를 열었습니다" }, { status: 400 });
      }
      // 그 외는 입력값 갱신 허용 (재참여)
      await prisma.gameParticipant.update({
        where: { id: existing.id },
        data: { name, entry },
      });
      const count = await prisma.gameParticipant.count({ where: { gameId: id } });
      return NextResponse.json({ success: true, updated: true, count, result });
    }

    await prisma.gameParticipant.create({
      data: { gameId: id, userId, name, entry },
    });
    const count = await prisma.gameParticipant.count({ where: { gameId: id } });
    return NextResponse.json({ success: true, count, result }, { status: 201 });
  } catch (error) {
    console.error("Game participate error:", error);
    return NextResponse.json({ error: "참여에 실패했습니다" }, { status: 500 });
  }
}

// GET: 참여자 목록 (게임 오너 셀러만)
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> | { id: string } },
) {
  try {
    const { id } = await Promise.resolve(params);
    const session = await auth();
    if (!session) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });
    if (session.user.role !== "SELLER") {
      return NextResponse.json({ error: "라이브 셀러 전용" }, { status: 403 });
    }
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id } });
    if (!seller) return NextResponse.json({ error: "라이브 셀러 프로필 없음" }, { status: 400 });

    const game = await prisma.game.findUnique({ where: { id }, select: { sellerId: true } });
    if (!game || game.sellerId !== seller.id) {
      return NextResponse.json({ error: "이 게임에 대한 권한이 없습니다" }, { status: 403 });
    }

    const participants = await prisma.gameParticipant.findMany({
      where: { gameId: id },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, entry: true, userId: true, createdAt: true },
    });

    return NextResponse.json({
      participants: participants.map((p) => ({
        id: p.id,
        name: p.name,
        entry: p.entry,
        isMember: !!p.userId,
        createdAt: p.createdAt.toISOString(),
      })),
      count: participants.length,
    });
  } catch (error) {
    console.error("Game participants list error:", error);
    return NextResponse.json({ error: "조회 실패" }, { status: 500 });
  }
}
