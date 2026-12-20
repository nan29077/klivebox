import { prisma } from "@/lib/prisma";
import { notifyAdmins } from "@/lib/notifications";
import { notifyPointRecipients } from "@/lib/live/pointRecipients";

// 자체 송출 포인트 알림(2026-12-16, 2026-12-19 구영 님 결정으로 변경)
//  ① 방송 밖에서 포인트가 바닥나 키를 회수하면 셀러에게 알림(공개 방송 중에는 끊지 않는다 — 무제한 유예)
//  ② 충전으로 새 키가 발급되면 "OBS·PRISM에 새 키를 다시 넣어 주세요" 알림 + 방송실 안내
//  ③ 송출 중 남은 시간이 30분·10분·5분 아래로 내려갈 때마다 한 번씩 경고(셀러 + 채널 대표 계정)
//  ④ 방송 중 잔액이 0 아래로 내려가면 "미납으로 이어 가요" 안내, 미납이 1시간분을 넘을 때마다 본사 알림
//  ⑤ 미납이 남은 채 방송이 끝나면 미납 금액과 결제 안내
// 상태는 설정 표(settings) livePoints.alert.{셀러 id} 에 둔다(DB 변경 없음).
export const LOW_BALANCE_MINUTES = 30;
export const WARN_LEVELS = [30, 10, 5] as const;

export type PointAlertState = {
  revokedAt: number | null;   // 잔액 부족으로 키를 회수한 시각
  newKeyAt: number | null;    // 충전 후 새 키를 발급한 시각(셀러가 확인하면 비움)
  lowWarnedAt: number | null; // 마지막으로 남은 시간 경고를 보낸 시각(충전되면 비움)
  warned: number[];           // 이미 보낸 경고 단계(분). 30분 이상으로 회복되면 비움
  debtStep: number;           // 방송 중 본사에 알린 미납 단계(1시간분 단위)
  minutesLeft: number | null; // 마지막 계량 때 추정한 남은 송출 시간(분)
  checkedAt: number | null;
  // 2026-12-20 스트림 키가 바뀐 시각(직접 재발급·충전 후 재발급). 새 키로 송출 신호가 들어오거나 방송을 시작하면 비운다.
  //  이 값이 있는 동안에는 새 자체 송출 라이브를 만들 때도 "OBS·PRISM에 새 키를 넣어 주세요" 안내를 함께 보낸다.
  keyChangedAt?: number | null;
};

const EMPTY: PointAlertState = { revokedAt: null, newKeyAt: null, lowWarnedAt: null, warned: [], debtStep: 0, minutesLeft: null, checkedAt: null, keyChangedAt: null };
const key = (sellerId: string) => `livePoints.alert.${sellerId}`;

export async function readPointAlert(sellerId: string): Promise<PointAlertState> {
  const row = await prisma.setting.findUnique({ where: { key: key(sellerId) } }).catch(() => null);
  if (!row?.value) return EMPTY;
  try {
    const v = { ...EMPTY, ...JSON.parse(row.value) } as PointAlertState;
    return { ...v, warned: Array.isArray(v.warned) ? v.warned.filter((n) => typeof n === "number") : [], debtStep: Number(v.debtStep) || 0 };
  } catch { return EMPTY; }
}

async function writePointAlert(sellerId: string, next: PointAlertState) {
  await prisma.setting.upsert({
    where: { key: key(sellerId) },
    update: { value: JSON.stringify(next) },
    create: { key: key(sellerId), value: JSON.stringify(next) },
  });
}

const fmt = (n: number) => `${Math.max(0, Math.floor(n)).toLocaleString()}P`;

/** ① 방송 밖 송출에서 잔액이 바닥나 송출을 끊고 키를 회수했을 때 */
export async function alertKeyRevokedForPoints(sellerId: string, debt = 0) {
  const s = await readPointAlert(sellerId);
  const now = Date.now();
  await writePointAlert(sellerId, { ...s, revokedAt: now, newKeyAt: null, minutesLeft: 0, checkedAt: now });
  await notifyPointRecipients(sellerId,
    debt > 0 ? "자체 송출 미납을 결제해 주세요" : "자체 송출이 멈췄어요",
    debt > 0
      ? `방송이 끝나 송출 키를 회수했어요. 미납 ${fmt(debt)}를 결제(충전)하면 미납이 먼저 빠지고, 새 스트림 키가 발급돼요. 미납이 있는 동안에는 새 자체 송출 방송을 시작할 수 없어요.`
      : "자체 송출 포인트가 모두 떨어져 송출을 끊었어요. 포인트를 충전하면 새 스트림 키가 발급돼요. 충전 후 OBS·PRISM에 새 키를 넣어 주세요.",
    `points-revoked-${now}`);
}

/** ② 키가 (다시) 준비됐을 때 — 회수 뒤 처음 발급된 키면 알린다 */
export async function alertStreamKeyReissued(sellerId: string) {
  const s = await readPointAlert(sellerId);
  if (!s.revokedAt) return;
  const now = Date.now();
  await writePointAlert(sellerId, { ...s, revokedAt: null, newKeyAt: now, keyChangedAt: now, lowWarnedAt: null, warned: [], debtStep: 0, minutesLeft: null, checkedAt: now });
  await notifyPointRecipients(sellerId,
    "새 스트림 키가 발급됐어요",
    "포인트가 충전돼 새 스트림 키를 발급했어요. 예전 키로는 송출이 안 되니 OBS·PRISM에 새 키를 다시 넣어 주세요. (방송실 > 송출 설정) K-LIVE 앱은 따로 입력하지 않아도 돼요.",
    `points-newkey-${now}`);
}

const KEY_GUIDE = "예전 키로는 송출이 안 되니 OBS·PRISM에 새 키를 다시 넣어 주세요. (방송실 > 송출 설정) K-LIVE 앱은 새 키를 자동으로 받아 따로 입력하지 않아도 돼요.";

/** 2026-12-20 셀러가 [스트림 키 재발급]을 직접 눌렀을 때 — 방송실 셀러와 채널 대표에게 알린다 */
export async function alertStreamKeyRotated(sellerId: string) {
  const s = await readPointAlert(sellerId);
  const now = Date.now();
  await writePointAlert(sellerId, { ...s, revokedAt: null, newKeyAt: now, keyChangedAt: now, checkedAt: now });
  await notifyPointRecipients(sellerId,
    "스트림 키가 새로 발급됐어요",
    `방송실에서 스트림 키를 재발급했어요. ${KEY_GUIDE}`,
    `stream-key-rotated-${now}`);
}

/** 2026-12-20 키가 바뀐 뒤 아직 새 키로 방송하지 않았으면 그 시각(없으면 null) */
export async function pendingKeyChange(sellerId: string): Promise<number | null> {
  const s = await readPointAlert(sellerId);
  return s.keyChangedAt ?? null;
}

/** 2026-12-20 새 키로 송출 신호가 들어왔거나 방송을 시작했으면 '키 바뀜' 안내를 끝낸다 */
export async function clearKeyChange(sellerId: string) {
  const s = await readPointAlert(sellerId);
  if (!s.keyChangedAt) return;
  await writePointAlert(sellerId, { ...s, keyChangedAt: null });
}

/** 2026-12-20 키가 바뀐 뒤 새 자체 송출 라이브를 만들 때 함께 보내는 안내 */
export async function alertKeyChangedOnCreate(sellerId: string, liveId: string, title: string) {
  await notifyPointRecipients(sellerId,
    "스트림 키가 바뀌었어요 — 새 라이브 송출 전 확인",
    `"${title}" 방송을 만들었어요. 최근 스트림 키가 바뀌어서 ${KEY_GUIDE}`,
    `stream-key-on-create-${liveId}`);
}

/** 셀러가 방송실에서 새 키 안내를 확인했을 때 */
export async function dismissNewKeyNotice(sellerId: string) {
  const s = await readPointAlert(sellerId);
  if (!s.newKeyAt) return;
  await writePointAlert(sellerId, { ...s, newKeyAt: null });
}

/**
 * ③④ 계량 때마다 남은 송출 시간을 갱신하고 단계별 경고를 보낸다.
 *  - minutesLeft: 남은 분(송출 중이 아니면 null)
 *  - live: 공개 방송 중인지(방송 중에는 끊지 않으므로 "미납으로 이어 가요" 문구)
 *  - debt: 지금 미납 포인트, hourPoints: 시청자 없이 1시간 송출 포인트(본사 알림 단위)
 */
export async function updateLowBalanceAlert(
  sellerId: string,
  minutesLeft: number | null,
  opts: { live?: boolean; debt?: number; hourPoints?: number; label?: string } = {},
) {
  const s = await readPointAlert(sellerId);
  const now = Date.now();
  const next: PointAlertState = { ...s, minutesLeft: minutesLeft === null ? null : Math.max(0, Math.floor(minutesLeft)), checkedAt: now };
  // 이번에 새로 넘어간 단계(가장 낮은 단계 하나만 알린다)
  let level: number | null = null;
  if (minutesLeft !== null && minutesLeft < LOW_BALANCE_MINUTES) {
    const crossed = [...WARN_LEVELS, 0].filter((l) => (l === 0 ? minutesLeft <= 0 : minutesLeft < l));
    const fresh = crossed.filter((l) => !s.warned.includes(l));
    if (fresh.length) {
      level = Math.min(...fresh);
      next.warned = [...new Set([...s.warned, ...crossed])].sort((a, b) => b - a);
      next.lowWarnedAt = now;
    }
  } else if ((minutesLeft === null && !opts.live) || (minutesLeft !== null && minutesLeft >= LOW_BALANCE_MINUTES)) {
    // 방송 중 신호가 잠깐 끊겨 남은 시간을 모를 때(null)는 이미 보낸 경고 단계를 유지한다(재연결마다 같은 경고 반복 방지)
    next.lowWarnedAt = null;
    next.warned = [];
  }
  // 방송 중 미납이 1시간분을 넘을 때마다 본사에 알린다(방송은 끊지 않음)
  const debt = opts.debt ?? 0;
  const step = opts.live && opts.hourPoints && opts.hourPoints > 0 ? Math.floor(debt / opts.hourPoints) : 0;
  const adminAlert = opts.live && step > s.debtStep;
  if (adminAlert) next.debtStep = step;
  if (!opts.live && debt === 0) next.debtStep = 0;

  const changed = JSON.stringify(next) !== JSON.stringify(s);
  if (changed) await writePointAlert(sellerId, next);
  if (level !== null) {
    const live = opts.live !== false;
    await notifyPointRecipients(sellerId,
      level === 0 ? "자체 송출 포인트가 모두 사용됐어요" : `자체 송출 포인트가 약 ${Math.max(0, Math.floor(minutesLeft!))}분 남았어요`,
      level === 0
        ? (live
          ? "방송은 끊지 않고 이어 가요. 지금부터 사용분은 미납으로 쌓이고, 방송이 끝난 뒤 결제해야 다음 자체 송출을 시작할 수 있어요. [바로 충전]을 눌러 충전을 요청해 주세요."
          : "포인트가 모두 떨어졌어요. 충전해야 자체 송출을 이어 갈 수 있어요.")
        : (live
          ? `지금 속도라면 약 ${Math.max(0, Math.floor(minutesLeft!))}분 뒤 포인트가 바닥나요. 방송은 끊기지 않지만 부족분은 방송이 끝난 뒤 결제해야 해요. 미리 충전해 주세요.`
          : `지금 송출 속도라면 약 ${Math.max(0, Math.floor(minutesLeft!))}분 뒤 포인트가 떨어져 송출이 멈춰요. 미리 충전해 주세요.`),
      `points-low-${level}-${now}`);
  }
  if (adminAlert) {
    await notifyAdmins({
      title: "자체 송출 미납 · 방송 중",
      message: `${opts.label ?? "셀러"} 방송이 미납 ${fmt(debt)} 상태로 계속되고 있어요(방송은 끊지 않음). 셀러에게 연락하거나 필요하면 방송 상태를 확인해 주세요.`,
      type: "system",
      linkUrl: "/admin/live-costs",
    });
  }
}

/** ⑤ 미납이 남은 채 공개 방송이 끝났을 때(키 회수 알림과 함께 보낸다) */
export { alertKeyRevokedForPoints as alertDebtAfterLive };
