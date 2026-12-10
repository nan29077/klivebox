/**
 * MO/MT 제공업체 연동 어댑터.
 *
 * ┌─────────────────────────────────────────────────────────────────────┐
 * │  ★ 업체 계약이 끝나면 이 파일 한 곳만 고치면 됩니다.                 │
 * │    (1) .env 에 아래 환경변수를 넣고                                  │
 * │    (2) parseInboundMo() 의 필드 이름을 업체 규격에 맞추고            │
 * │    (3) sendMt() 의 요청 형식을 업체 API 문서대로 채우면 끝입니다.    │
 * │  나머지 코드(수신 처리·유튜브 노출·회신 제한·화면)는 손댈 필요 없음. │
 * └─────────────────────────────────────────────────────────────────────┘
 *
 * 필요한 환경변수
 *   MO_PROVIDER_NAME     업체 이름 (표시용, 예: "m2net")
 *   MO_PROVIDER_API_KEY  발급받은 API 키
 *   MO_PROVIDER_API_SECRET  (업체가 요구하는 경우)
 *   MO_PROVIDER_SEND_URL MT 발송 엔드포인트
 *   MO_PROVIDER_SENDER   MT 발신번호 (보통 셀러의 MO 번호를 그대로 사용)
 *   MO_INBOUND_SECRET    수신 webhook 인증용 공유 비밀값 (업체에 등록)
 *   MO_REPRESENTATIVE_NUMBER  1588 대표번호 (예: 15881234). 셀러 고유번호 4자리를 뒤에 붙여 쓴다.
 */

export interface InboundMo {
  /** 수신 번호 = 1588 대표번호 + 셀러 고유번호 4자리 (업체가 통째로 주는 경우) */
  toNumber: string;
  /**
   * 셀러 고유번호 4자리 — 업체가 대표번호와 코드를 따로 주는 경우에만 채워진다.
   * 인포뱅크 규격 확정 전이라 두 형태를 모두 받아 둔다.
   */
  toCode?: string | null;
  /** 발신자 전화번호 */
  fromPhone: string;
  /** 문자 본문 */
  body: string;
  /** 업체 메시지 ID — 중복 수신 방지용 (없으면 null) */
  providerMessageId: string | null;
}

export interface MtSendResult {
  ok: boolean;
  error?: string;
  providerMessageId?: string;
}

export function isMoProviderConfigured(): boolean {
  return Boolean(process.env.MO_PROVIDER_API_KEY && process.env.MO_PROVIDER_SEND_URL);
}

export function moProviderName(): string {
  return process.env.MO_PROVIDER_NAME || "미연동";
}

/** 전화번호 정규화 — 숫자만 남긴다 */
export function normalizePhone(raw: unknown): string {
  return String(raw ?? "").replace(/[^0-9]/g, "");
}

/** 화면 노출용 — 끝 4자리만 (전체 번호는 절대 노출하지 않는다) */
export function maskPhone(raw: unknown): string {
  const digits = normalizePhone(raw);
  return digits ? digits.slice(-4) : "----";
}

/**
 * 수신 webhook 인증.
 * 업체가 헤더/쿼리 중 무엇으로 주는지에 맞춰 확인한다.
 * MO_INBOUND_SECRET 이 없으면 운영(production)에서는 거부하고, 개발 환경에서만 검사를 건너뛴다.
 */
export function verifyInboundSecret(request: Request, body: Record<string, unknown>): boolean {
  const expected = process.env.MO_INBOUND_SECRET;

  // ★ 운영에서는 시크릿이 반드시 있어야 한다.
  //   없으면 누구나 이 주소로 요청을 보내 방송 채팅에 글을 밀어넣거나
  //   MT 발송(=문자 비용)을 유발할 수 있으므로 차단한다.
  //   개발 환경에서만 시뮬레이션 편의를 위해 검사를 건너뛴다.
  if (!expected) return process.env.NODE_ENV !== "production";

  const url = new URL(request.url);
  const provided =
    request.headers.get("x-mo-secret") ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    url.searchParams.get("secret") ||
    (typeof body.secret === "string" ? body.secret : "");

  return provided === expected;
}

/**
 * 업체가 보낸 수신 문자 payload 를 우리 형식으로 변환한다.
 *
 * ★ 업체 규격 확정 시 아래 후보 키 목록만 실제 필드명으로 바꾸면 된다.
 *   지금은 흔히 쓰이는 이름들을 모두 받아들이도록 해 두었다.
 */
export function parseInboundMo(payload: Record<string, unknown>): InboundMo | null {
  const pick = (...keys: string[]): string => {
    for (const k of keys) {
      const v = payload[k];
      if (v !== undefined && v !== null && String(v).trim() !== "") return String(v).trim();
    }
    return "";
  };

  const toNumber = normalizePhone(
    pick("toNumber", "to", "recvNumber", "receiveNumber", "callback", "dstNumber", "rcvPhone"),
  );
  const fromPhone = normalizePhone(
    pick("fromPhone", "from", "sendNumber", "senderNumber", "srcNumber", "phone", "sndPhone"),
  );
  const body = pick("body", "message", "msg", "content", "text", "smsMsg");
  const providerMessageId =
    pick("providerMessageId", "messageId", "msgId", "mid", "id", "seqNo") || null;
  // 대표번호와 셀러 고유번호를 나눠서 주는 업체를 대비한 필드
  const toCode =
    normalizePhone(pick("toCode", "subNumber", "extension", "extNo", "innerNumber", "sellerCode")) ||
    null;

  if (!toNumber || !fromPhone) return null;

  return { toNumber, toCode, fromPhone, body, providerMessageId };
}

/**
 * MT(회신 문자) 발송.
 *
 * ★ 업체 API 문서에 맞춰 요청 형식을 채우면 된다.
 *   지금은 키가 없으면 발송하지 않고 이유만 돌려준다(기능 전체는 정상 동작).
 */
export async function sendMt(opts: {
  /** 받는 사람 (구독자) */
  to: string;
  /** 보내는 번호 — 보통 셀러의 MO 번호 */
  from: string;
  text: string;
}): Promise<MtSendResult> {
  if (!isMoProviderConfigured()) {
    return { ok: false, error: "MO/MT 제공업체가 아직 연동되지 않았습니다." };
  }

  const to = normalizePhone(opts.to);
  const from = normalizePhone(opts.from) || normalizePhone(process.env.MO_PROVIDER_SENDER);
  const text = String(opts.text ?? "").trim();

  if (!to || !text) {
    return { ok: false, error: "수신번호 또는 문자 내용이 비어 있습니다." };
  }

  try {
    // ── 업체 규격에 맞춰 이 블록을 교체 ──────────────────────────────
    const res = await fetch(process.env.MO_PROVIDER_SEND_URL as string, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.MO_PROVIDER_API_KEY}`,
      },
      body: JSON.stringify({ to, from, text }),
    });

    if (!res.ok) {
      return { ok: false, error: `발송 실패 (HTTP ${res.status})` };
    }

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const providerMessageId =
      typeof data.messageId === "string"
        ? data.messageId
        : typeof data.msgId === "string"
          ? data.msgId
          : undefined;

    return { ok: true, providerMessageId };
    // ────────────────────────────────────────────────────────────────
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "알 수 없는 오류";
    return { ok: false, error: `발송 중 오류: ${message}` };
  }
}
