import { prisma } from "@/lib/prisma";

// 셀러의 "라이브 스튜디오" = 라이브 송출 입구(/live/코드) (2026-11-24)
// 입구 주소는 방송마다 만들어지므로, 셀러별로 보여줄 방송 하나를 고른다.
// 우선순위: 지금 방송 중 → 가장 가까운 예약 방송 → 가장 최근에 끝난 방송.
// 하나도 없으면 고르지 않는다(화면에서 "방송 준비 중"으로 표시, 프로필은 셀러샵).

export type StudioStreamRow = {
  sellerId: string;
  shareCode: string | null;
  status: string;
  scheduledAt: Date | string | null;
  createdAt: Date | string;
};

const RANK: Record<string, number> = { LIVE: 0, SCHEDULED: 1, ENDED: 2 };
const time = (v: Date | string | null | undefined) => {
  if (!v) return NaN;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : NaN;
};

// 같은 셀러의 두 방송 중 입구로 보여줄 방송이 a 이면 true
function better(a: StudioStreamRow, b: StudioStreamRow) {
  const ra = RANK[a.status] ?? 9,
    rb = RANK[b.status] ?? 9;
  if (ra !== rb) return ra < rb;
  if (a.status === "SCHEDULED") {
    // 예약 시각이 가까운 순(시각 없는 예약은 뒤로)
    const sa = time(a.scheduledAt),
      sb = time(b.scheduledAt);
    if (Number.isFinite(sa) !== Number.isFinite(sb)) return Number.isFinite(sa);
    if (Number.isFinite(sa) && sa !== sb) return sa < sb;
  }
  return (time(a.createdAt) || 0) > (time(b.createdAt) || 0);
}

/** 방송 목록에서 셀러별 입구 코드를 고른다(순수 함수 — 점검용으로 따로 둔다) */
export function pickStudioCodes(rows: StudioStreamRow[]): Map<string, string> {
  const best = new Map<string, StudioStreamRow>();
  for (const r of rows) {
    if (!r?.sellerId || !r.shareCode || !(r.status in RANK)) continue;
    const cur = best.get(r.sellerId);
    if (!cur || better(r, cur)) best.set(r.sellerId, r);
  }
  return new Map([...best].map(([id, r]) => [id, r.shareCode as string]));
}

/** 셀러 id 목록 → 셀러별 라이브 스튜디오(입구) 코드. 조회에 실패해도 화면이 깨지지 않게 빈 결과를 돌려준다. */
export async function liveStudioCodes(sellerIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(sellerIds.filter(Boolean))];
  if (!ids.length) return new Map();
  try {
    const rows = await prisma.liveStream.findMany({
      where: { sellerId: { in: ids }, status: { in: ["LIVE", "SCHEDULED", "ENDED"] } },
      select: { sellerId: true, shareCode: true, status: true, scheduledAt: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });
    return pickStudioCodes(rows);
  } catch (e) {
    console.error("[liveStudioCodes]", e);
    return new Map();
  }
}
