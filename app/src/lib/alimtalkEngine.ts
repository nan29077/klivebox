import { prisma } from "@/lib/prisma";
import {
  sendAlimtalk,
  fetchAligoTemplates,
  isAligoConfigured,
  type AligoTemplate,
  type AligoButton,
  type AligoRecipient,
} from "@/lib/aligo";
import { logAligoSend } from "@/lib/aligoLog";

// ─────────────────────────────────────────────────────────────
// 용도(purpose) 레지스트리
// 각 용도에서 코드가 공급하는 변수 목록. 관리자가 템플릿을 매핑할 때
// 템플릿의 #{변수}가 이 목록 안에 있어야 발송 가능하다.
// ─────────────────────────────────────────────────────────────
export interface AlimtalkPurposeDef {
  label: string;
  description: string;
  variables: string[]; // 코드가 공급하는 변수명 (#{} 제외)
  sampleVariables: Record<string, string>; // 테스트 발송용 예시 값
}

export const ALIMTALK_PURPOSES: Record<string, AlimtalkPurposeDef> = {
  // ── 폐쇄몰(K 브랜드몰) 주문 알림 (2026-11-25) — 템플릿을 연결하면 lib/mall/orderNotify.ts 가 자동 발송
  MALL_ORDER_PAID: {
    label: "폐쇄몰 주문 완료 (구매자에게)",
    description: "폐쇄몰에서 결제가 완료되면 구매자에게 주문 완료를 안내",
    variables: ["고객명", "주문번호", "상품명", "결제금액", "택배사", "송장번호", "몰이름"],
    sampleVariables: { "고객명": "홍길동", "주문번호": "M20261125-0001", "상품명": "roseel Re+ 크림 외 1건", "결제금액": "53,200", "택배사": "CJ대한통운", "송장번호": "123456789012", "몰이름": "폐쇄몰" },
  },
  MALL_SHIPPING_START: {
    label: "폐쇄몰 배송 시작 (구매자에게)",
    description: "관리자가 송장을 입력해 배송을 시작하면 구매자에게 택배사·송장번호를 안내",
    variables: ["고객명", "주문번호", "상품명", "결제금액", "택배사", "송장번호", "몰이름"],
    sampleVariables: { "고객명": "홍길동", "주문번호": "M20261125-0001", "상품명": "roseel Re+ 크림 외 1건", "결제금액": "53,200", "택배사": "CJ대한통운", "송장번호": "123456789012", "몰이름": "폐쇄몰" },
  },
  MALL_DELIVERED: {
    label: "폐쇄몰 배송 완료 (구매자에게)",
    description: "배송 완료로 바뀌면 구매자에게 구매 확정을 안내",
    variables: ["고객명", "주문번호", "상품명", "결제금액", "택배사", "송장번호", "몰이름"],
    sampleVariables: { "고객명": "홍길동", "주문번호": "M20261125-0001", "상품명": "roseel Re+ 크림 외 1건", "결제금액": "53,200", "택배사": "CJ대한통운", "송장번호": "123456789012", "몰이름": "폐쇄몰" },
  },
  MALL_ORDER_CANCELLED: {
    label: "폐쇄몰 주문 취소·반품 (구매자에게)",
    description: "결제된 주문이 취소·반품 처리되면 구매자에게 환불을 안내",
    variables: ["고객명", "주문번호", "상품명", "결제금액", "택배사", "송장번호", "몰이름"],
    sampleVariables: { "고객명": "홍길동", "주문번호": "M20261125-0001", "상품명": "roseel Re+ 크림 외 1건", "결제금액": "53,200", "택배사": "CJ대한통운", "송장번호": "123456789012", "몰이름": "폐쇄몰" },
  },
  LIVE_START: {
    label: "라이브 방송시작 알림",
    description: "셀러가 방송을 시작하면 알림 수신에 동의한 팔로워에게 발송",
    variables: ["셀러명", "방송제목", "shopid", "livecode"],
    sampleVariables: { "셀러명": "테스트샵", "방송제목": "테스트 방송", shopid: "test", livecode: "test1234" },
  },
  ORDER_PLACED: {
    label: "주문접수 알림 (셀러에게)",
    description: "구매자 결제가 완료되면 해당 샵 셀러에게 주문 접수를 통보",
    variables: ["셀러샵명", "주문자명", "주문번호", "구/면", "동/리", "결제금액"],
    sampleVariables: { "셀러샵명": "테스트샵", "주문자명": "홍길동", "주문번호": "ORD-TEST-0001", "구/면": "강남구", "동/리": "역삼동", "결제금액": "10,000" },
  },
  SHIPPING_START: {
    label: "배송 시작 안내 (구매자에게)",
    description: "운송장 번호가 입력되면 구매자에게 배송 시작을 안내",
    variables: ["고객명", "셀러샵명", "택배발송 날짜", "송장번호"],
    sampleVariables: { "고객명": "홍길동", "셀러샵명": "테스트샵", "택배발송 날짜": "2026-07-22", "송장번호": "1234567890" },
  },
  SIGNUP_WELCOME: {
    label: "회원가입 환영 (구매자에게)",
    description: "구매자 회원가입 직후 환영 메시지 발송 (카카오 승인 조건: 가입 즉시 발송)",
    variables: ["고객명", "셀러샵명"],
    sampleVariables: { "고객명": "홍길동", "셀러샵명": "K 라이브 박스" },
  },
  SHOP_ORDER_FORM: {
    label: "주문서 발송 (구매자에게)",
    description:
      "셀러가 주문관리에서 작성된 주문서를 구매자에게 보내 금액 확인·입금/결제를 안내. " +
      "버튼 링크는 구매자 마이페이지의 해당 주문서로 연결된다.",
    variables: ["고객명", "셀러샵명", "주문서명", "금액", "주문서id"],
    sampleVariables: {
      "고객명": "홍길동",
      "셀러샵명": "테스트샵",
      "주문서명": "08.30 홍길동 주문건",
      "금액": "187,000",
      "주문서id": "cmtest0001",
    },
  },
  DEPOSIT_REQUEST: {
    label: "입금 요청 안내 (구매자에게)",
    description:
      "계좌 입금 주문서의 금액이 확정되면 구매자에게 입금 계좌·금액·주문 내역을 안내. " +
      "계좌 정보는 셀러가 등록한 입금 계좌를, 주문 내역은 셀러가 주문서에 적은 메모를 그대로 넣는다. " +
      "버튼 링크는 구매자 마이페이지의 해당 주문서로 연결된다.",
    variables: ["고객명", "셀러샵명", "주문서명", "주문내역", "금액", "은행", "계좌번호", "예금주", "주문서id"],
    sampleVariables: {
      "고객명": "홍길동",
      "셀러샵명": "테스트샵",
      "주문서명": "08.30 홍길동 주문건",
      "주문내역": "블라우스 2장 + 니트 1장 (배송비 포함)",
      "금액": "187,000",
      "은행": "국민은행",
      "계좌번호": "123456-01-123456",
      "예금주": "홍길동",
      "주문서id": "cmtest0001",
    },
  },
  DEPOSIT_CONFIRMED: {
    label: "입금 확인 안내 (구매자에게)",
    description:
      "셀러가 주문관리에서 입금 확인 처리를 하면 구매자에게 입금 확인과 배송 준비 시작을 안내. " +
      "버튼 링크는 구매자 마이페이지의 해당 주문서로 연결된다.",
    variables: ["고객명", "셀러샵명", "주문서명", "금액", "주문서id"],
    sampleVariables: {
      "고객명": "홍길동",
      "셀러샵명": "테스트샵",
      "주문서명": "08.30 홍길동 주문건",
      "금액": "187,000",
      "주문서id": "cmtest0001",
    },
  },
  MALL_INVITE: {
    label: "K 브랜드몰 회원 초대 (셀러 → 알림 구독 회원)",
    description:
      "셀러가 '폐쇄몰 쿠폰·코드'에서 알림 수신에 동의한 알림 구독 회원(팔로워)에게 K 브랜드몰 초대 코드·링크를 보낸다. " +
      "버튼 링크는 /mall/j/#{코드} 로 연결되며, K 라이브 박스 계정으로 로그인하면 따로 가입하지 않고 바로 연결된다.",
    variables: ["셀러명", "할인율", "코드"],
    sampleVariables: { "셀러명": "테스트샵", "할인율": "10", "코드": "STEST01" },
  },
};

// 템플릿 미매핑 시 env로 대체할 용도 (기존 동작 호환)
const ENV_FALLBACK_TPL: Record<string, string | undefined> = {
  LIVE_START: process.env.ALIGO_LIVE_START_TPL_CODE,
};

/**
 * 크레딧 잔액 부족 시 발송을 차단할 용도.
 *
 * 예전에는 라이브 방송시작(마케팅성)만 막고 주문접수·배송 등 거래 알림은
 * 음수 잔액을 허용했다. 운영 방침이 "선불 충전, 잔액이 없으면 발송하지 않는다"로
 * 정해져 모든 용도를 막는다. 대신 막힌 사실을 셀러에게 반드시 알린다.
 */
const BALANCE_BLOCKED_PURPOSES: Set<string> | null = null; // null = 모든 용도 차단

function isBalanceBlocked(purpose: string): boolean {
  return BALANCE_BLOCKED_PURPOSES === null || BALANCE_BLOCKED_PURPOSES.has(purpose);
}

/** 잔액이 이 수준 이하로 떨어지면 셀러에게 미리 알린다 (다 떨어진 뒤에 알면 늦다) */
export const LOW_BALANCE_THRESHOLD = 10;

// ─────────────────────────────────────────────────────────────
// 알리고 템플릿 캐시 (10분) — 발송 시 원문을 그대로 사용해
// 코드-템플릿 본문 불일치를 원천 차단한다.
// ─────────────────────────────────────────────────────────────
let templateCache: { at: number; list: AligoTemplate[] } | null = null;
const TEMPLATE_CACHE_MS = 10 * 60 * 1000;

export async function getAligoTemplates(force = false): Promise<AligoTemplate[]> {
  if (!force && templateCache && Date.now() - templateCache.at < TEMPLATE_CACHE_MS) {
    return templateCache.list;
  }
  const list = await fetchAligoTemplates();
  if (list.length > 0) templateCache = { at: Date.now(), list };
  return list;
}

/** 본문/버튼 URL의 #{변수}를 치환한다. 못 채운 변수 목록을 함께 반환. */
export function substituteTemplateVars(
  text: string,
  variables: Record<string, string>,
): { text: string; missing: string[] } {
  const missing: string[] = [];
  const out = text.replace(/#\{([^}]+)\}/g, (raw, name: string) => {
    const key = name.trim();
    if (variables[key] !== undefined) return variables[key];
    missing.push(key);
    return raw;
  });
  return { text: out, missing };
}

export interface TemplatedSendResult {
  notified: boolean;
  reason?: string;
  attempted?: number;
  successCount?: number;
  failCount?: number;
  mids?: number[];
  tplCode?: string;
  /** 크레딧 잔액이 모자라 막혔는가 — 화면에서 충전 안내를 띄우는 데 쓴다 */
  blockedByBalance?: boolean;
  /** 막힌 시점의 잔액 */
  balance?: number;
}

/**
 * 잔액이 모자라 발송이 막혔을 때 셀러에게 알린다.
 *
 * 로그에만 남기면 셀러는 알림톡이 안 나간 사실조차 모른다.
 * 앱 알림으로 사유와 다음에 할 일(충전)을 함께 알려 준다.
 * 알림 실패가 발송 흐름을 막으면 안 되므로 예외는 삼킨다.
 */
async function notifySellerBalanceBlocked(opts: {
  sellerId: string;
  purpose: string;
  balance: number;
  needed: number;
}): Promise<void> {
  try {
    const seller = await prisma.sellerProfile.findUnique({
      where: { id: opts.sellerId },
      select: { userId: true },
    });
    if (!seller?.userId) return;

    const label = ALIMTALK_PURPOSES[opts.purpose]?.label || opts.purpose;
    await prisma.notification.create({
      data: {
        userId: seller.userId,
        title: "알림톡이 발송되지 않았습니다",
        message:
          `${label} 발송이 크레딧 부족으로 중단되었습니다.\n` +
          `잔액 ${opts.balance.toLocaleString("ko-KR")}건 / 필요 ${opts.needed.toLocaleString("ko-KR")}건\n` +
          `충전 후 다시 보내주세요.`,
        type: "alimtalk_balance",
        linkUrl: "/seller/alimtalk",
      },
    });
  } catch (e) {
    console.error("[alimtalkEngine] 잔액 부족 알림 실패:", (e as any)?.message || e);
  }
}

/**
 * 잔액이 얼마 남지 않았을 때 미리 알린다.
 *
 * 다 떨어진 뒤에 알면 이미 놓친 알림이 생긴다. 발송 직후 잔액을 보고
 * 기준(LOW_BALANCE_THRESHOLD) 이하로 내려가는 '그 순간 한 번만' 알린다.
 * (매번 알리면 잔소리가 되어 셀러가 알림을 무시하게 된다)
 */
async function notifySellerLowBalance(sellerId: string, before: number, after: number): Promise<void> {
  if (after > LOW_BALANCE_THRESHOLD) return; // 아직 여유 있음
  if (before <= LOW_BALANCE_THRESHOLD) return; // 이미 알린 구간 — 중복 알림 방지
  try {
    const seller = await prisma.sellerProfile.findUnique({
      where: { id: sellerId },
      select: { userId: true },
    });
    if (!seller?.userId) return;
    await prisma.notification.create({
      data: {
        userId: seller.userId,
        title: "알림톡 크레딧이 얼마 남지 않았습니다",
        message:
          `남은 크레딧 ${after.toLocaleString("ko-KR")}건입니다.\n` +
          `모두 소진되면 알림톡이 발송되지 않습니다. 미리 충전해 주세요.`,
        type: "alimtalk_balance",
        linkUrl: "/seller/alimtalk",
      },
    });
  } catch (e) {
    console.error("[alimtalkEngine] 잔액 경고 알림 실패:", (e as any)?.message || e);
  }
}

/**
 * 용도(purpose) 기반 알림톡 발송.
 * DB 매핑 설정 → 알리고 템플릿 원문 조회 → 변수 치환 → 발송 → aligo_send_logs 기록.
 * 설정/승인/변수 문제는 에러가 아니라 "건너뜀"으로 처리해 호출측 흐름을 막지 않는다.
 */
export async function sendTemplatedAlimtalk(opts: {
  purpose: keyof typeof ALIMTALK_PURPOSES | string;
  variables: Record<string, string>;
  recipients: AligoRecipient[];
  sellerId?: string | null;
  liveStreamId?: string | null;
  /** 받는 사람마다 다른 변수(예: 1인 전용 초대 링크 코드). 공통 variables 위에 덮어쓴다 */
  recipientVariables?: (r: AligoRecipient) => Record<string, string>;
}): Promise<TemplatedSendResult> {
  const { purpose, variables } = opts;
  let recipients = opts.recipients;
  // 2026-12-08 2차: 채널 방송실이 보내는 알림톡은 채널(방송실 1) 계정·잔액으로 — 채널은 다섯 개여도 알림톡 관리는 한 곳
  if (opts.sellerId) {
    try {
      const { channelRootId } = await import("@/lib/liveChannel");
      opts = { ...opts, sellerId: await channelRootId(opts.sellerId) };
    } catch {
      /* 원래 셀러로 진행 */
    }
  }

  if (!isAligoConfigured()) return { notified: false, reason: "알리고 미설정" };
  if (recipients.length === 0) return { notified: false, reason: "발송 대상 없음" };

  // 1) 용도 → 템플릿 매핑 조회 (없으면 env fallback)
  const setting = await prisma.alimtalkTemplateSetting.findUnique({ where: { purpose } });
  if (setting && !setting.enabled) return { notified: false, reason: "관리자 설정에서 비활성화됨" };
  const tplCode = setting?.tplCode || ENV_FALLBACK_TPL[purpose] || "";
  if (!tplCode) return { notified: false, reason: "템플릿이 매핑되지 않음 (관리자 → 알림톡 관리)" };

  // 1.5) 마케팅성 발송은 잔액이 수신자 수 이상일 때만 발송 (선불 차단).
  // 차단 시도도 aligo_send_logs 에 남겨 셀러/관리자 화면에서 확인할 수 있게 한다.
  if (opts.sellerId && isBalanceBlocked(purpose)) {
    const account = await prisma.alimtalkAccount.findUnique({
      where: { sellerId: opts.sellerId },
      select: { balance: true },
    });
    // 계정이 아직 없는 셀러는 잔액 0 으로 본다 (충전하면 자동으로 만들어진다)
    const balance = account?.balance ?? 0;
    if (balance < recipients.length) {
      const reason = `크레딧 잔액 부족 (잔액 ${balance.toLocaleString("ko-KR")}건, 필요 ${recipients.length.toLocaleString("ko-KR")}건) — 알림톡 관리에서 충전 후 다시 시도해주세요`;
      await logAligoSend({
        sellerId: opts.sellerId, kind: "ALIMTALK", purpose, templateCode: tplCode,
        recipientCount: recipients.length, acceptedCount: 0, failCount: recipients.length,
        errorMessage: reason, liveStreamId: opts.liveStreamId,
      });
      // ★ 조용히 막히면 셀러는 알림톡이 안 나간 줄도 모른다. 반드시 알린다.
      await notifySellerBalanceBlocked({
        sellerId: opts.sellerId,
        purpose,
        balance,
        needed: recipients.length,
      });
      return { notified: false, reason, tplCode, blockedByBalance: true, balance };
    }
  }

  // 2) 알리고에서 템플릿 원문 조회
  const templates = await getAligoTemplates();
  const tpl = templates.find((t) => t.templtCode === tplCode);
  if (!tpl) return { notified: false, reason: `알리고에 템플릿 없음 (${tplCode})`, tplCode };
  if (tpl.inspStatus !== "APR") {
    return { notified: false, reason: `템플릿 미승인 상태 (${tplCode}, ${tpl.inspStatus === "REQ" || tpl.inspStatus === "REG" ? "검수중/등록" : "반려"})`, tplCode };
  }

  // 3) 변수 치환 (본문 + 버튼 URL) — 못 채운 변수가 있으면 발송하지 않는다
  // 받는 사람별 변수가 있으면 각자의 본문·버튼을 만든다(누락 검사는 첫 사람 기준 — 모두 같은 변수 이름을 쓴다)
  const firstVars = opts.recipientVariables ? { ...variables, ...opts.recipientVariables(recipients[0]) } : variables;
  const body = substituteTemplateVars(tpl.templtContent, firstVars);
  const missing = new Set(body.missing);
  const buttons: AligoButton[] = (tpl.buttons || []).map((b) => {
    const out: AligoButton = {
      name: b.name,
      linkType: b.linkType as AligoButton["linkType"],
      linkTypeName: b.linkTypeName,
    };
    if (b.linkMo) {
      const sub = substituteTemplateVars(b.linkMo, firstVars);
      sub.missing.forEach((m) => missing.add(m));
      out.linkMo = sub.text;
    }
    if (b.linkPc) {
      const sub = substituteTemplateVars(b.linkPc, firstVars);
      sub.missing.forEach((m) => missing.add(m));
      out.linkPc = sub.text;
    }
    return out;
  });
  if (missing.size > 0) {
    const reason = `템플릿 변수 누락: ${Array.from(missing).join(", ")}`;
    await logAligoSend({
      sellerId: opts.sellerId, kind: "ALIMTALK", purpose, templateCode: tplCode,
      recipientCount: recipients.length, acceptedCount: 0, failCount: recipients.length,
      errorMessage: reason, liveStreamId: opts.liveStreamId,
    });
    return { notified: false, reason, tplCode };
  }

  if (opts.recipientVariables) {
    const perVars = opts.recipientVariables;
    recipients = recipients.map((r) => {
      const v = { ...variables, ...perVars(r) };
      return {
        ...r,
        message: substituteTemplateVars(tpl.templtContent, v).text,
        buttons: (tpl.buttons || []).map((b) => ({
          name: b.name,
          linkType: b.linkType as AligoButton["linkType"],
          linkTypeName: b.linkTypeName,
          ...(b.linkMo ? { linkMo: substituteTemplateVars(b.linkMo, v).text } : {}),
          ...(b.linkPc ? { linkPc: substituteTemplateVars(b.linkPc, v).text } : {}),
        })),
      };
    });
  }

  // 4) 발송 + 기록
  const label = ALIMTALK_PURPOSES[purpose]?.label || purpose;
  const sendResult = await sendAlimtalk({
    tplCode,
    subject: label.slice(0, 40),
    message: body.text,
    buttons,
    recipients,
  });

  await logAligoSend({
    sellerId: opts.sellerId,
    kind: "ALIMTALK",
    purpose,
    templateCode: tplCode,
    recipientCount: sendResult.attempted,
    acceptedCount: sendResult.successCount,
    failCount: sendResult.failCount,
    cost: sendResult.cost,
    mids: sendResult.mids,
    errorMessage: sendResult.errors.join("; ") || null,
    liveStreamId: opts.liveStreamId,
  });

  // 셀러 귀속 발송은 접수 성공 수만큼 크레딧 차감.
  // 위에서 잔액을 미리 확인하고 막으므로 여기서 음수가 되는 일은 없다.
  // 차감 실패가 발송 흐름을 막지는 않는다(이미 나간 문자를 되돌릴 수 없다).
  if (opts.sellerId && sendResult.successCount > 0) {
    try {
      const acc = await prisma.alimtalkAccount.upsert({
        where: { sellerId: opts.sellerId },
        create: { sellerId: opts.sellerId, balance: -sendResult.successCount },
        update: { balance: { decrement: sendResult.successCount } },
        select: { balance: true },
      });
      // 얼마 안 남았으면 미리 알린다 (기준선을 막 넘어선 순간 한 번만)
      await notifySellerLowBalance(
        opts.sellerId,
        (acc?.balance ?? 0) + sendResult.successCount,
        acc?.balance ?? 0,
      );
    } catch (e) {
      console.error("[alimtalkEngine] 크레딧 차감 실패:", e);
    }
  }

  return {
    notified: sendResult.successCount > 0,
    reason: sendResult.ok ? undefined : sendResult.errors.join("; "),
    attempted: sendResult.attempted,
    successCount: sendResult.successCount,
    failCount: sendResult.failCount,
    mids: sendResult.mids,
    tplCode,
  };
}

/**
 * 용도에 매핑된 템플릿이 코드가 공급하는 변수만 요구하는지 검증한다.
 * 관리자 화면에서 매핑 저장 전 경고용.
 */
export function checkTemplateCompatibility(
  purpose: string,
  tpl: AligoTemplate,
): { ok: boolean; unknownVariables: string[] } {
  const def = ALIMTALK_PURPOSES[purpose];
  if (!def) return { ok: false, unknownVariables: [] };
  const provided = new Set(def.variables);
  const found = new Set<string>();
  const collect = (text?: string) => {
    for (const m of (text || "").matchAll(/#\{([^}]+)\}/g)) found.add(m[1].trim());
  };
  collect(tpl.templtContent);
  for (const b of tpl.buttons || []) {
    collect(b.linkMo);
    collect(b.linkPc);
  }
  const unknown = Array.from(found).filter((v) => !provided.has(v));
  return { ok: unknown.length === 0, unknownVariables: unknown };
}

// ─────────────────────────────────────────────────────────────
// 자유형식 발송 — 용도 매핑 없이 승인된 템플릿 코드로 관리자가 직접 보낸다.
// 변수 값은 관리자가 입력한 값을 모든 수신자에게 같이 쓰되,
// #{고객명} / #{이름} 은 수신자 이름으로 자동 채운다.
// ─────────────────────────────────────────────────────────────
export const FREE_SEND_PURPOSE = "FREE_SEND";
const FREE_SEND_MAX_RECIPIENTS = 5000;
const NAME_VARIABLES = ["고객명", "이름"];

export interface FreeSendRecipient {
  phone: string;
  name?: string | null;
}

export interface FreeSendResult {
  ok: boolean;
  reason?: string;
  tplCode: string;
  attempted: number;
  successCount: number;
  failCount: number;
  missingVariables?: string[];
}

/** 템플릿(본문+버튼)에 쓰인 #{변수} 목록 */
export function templateVariables(tpl: AligoTemplate): string[] {
  const found = new Set<string>();
  const collect = (text?: string) => {
    for (const m of (text || "").matchAll(/#\{([^}]+)\}/g)) found.add(m[1].trim());
  };
  collect(tpl.templtContent);
  for (const b of tpl.buttons || []) {
    collect(b.linkMo);
    collect(b.linkPc);
  }
  return Array.from(found);
}

export async function sendFreeAlimtalk(opts: {
  tplCode: string;
  variables: Record<string, string>;
  recipients: FreeSendRecipient[];
  /** 기록에 남길 발송 주체(관리자) 메모 */
  note?: string;
}): Promise<FreeSendResult> {
  const base: FreeSendResult = { ok: false, tplCode: opts.tplCode, attempted: 0, successCount: 0, failCount: 0 };
  if (!isAligoConfigured()) return { ...base, reason: "알리고 미설정" };

  const recipients = opts.recipients.slice(0, FREE_SEND_MAX_RECIPIENTS);
  if (recipients.length === 0) return { ...base, reason: "발송 대상 없음" };

  const templates = await getAligoTemplates();
  const tpl = templates.find((t) => t.templtCode === opts.tplCode);
  if (!tpl) return { ...base, reason: `알리고에 템플릿 없음 (${opts.tplCode})` };
  if (tpl.inspStatus !== "APR") return { ...base, reason: "카카오 승인 전 템플릿은 발송할 수 없습니다" };

  const needed = templateVariables(tpl);
  const usesName = needed.some((v) => NAME_VARIABLES.includes(v));
  const missing = needed.filter((v) => !NAME_VARIABLES.includes(v) && !(opts.variables[v] ?? "").trim());
  if (missing.length > 0) {
    return { ...base, reason: `변수 값 누락: ${missing.join(", ")}`, missingVariables: missing };
  }

  const buildFor = (name: string) => {
    const vars: Record<string, string> = { ...opts.variables };
    for (const v of NAME_VARIABLES) vars[v] = name || "고객";
    const body = substituteTemplateVars(tpl.templtContent, vars).text;
    const buttons: AligoButton[] = (tpl.buttons || []).map((b) => ({
      name: b.name,
      linkType: b.linkType as AligoButton["linkType"],
      linkTypeName: b.linkTypeName,
      ...(b.linkMo ? { linkMo: substituteTemplateVars(b.linkMo, vars).text } : {}),
      ...(b.linkPc ? { linkPc: substituteTemplateVars(b.linkPc, vars).text } : {}),
    }));
    return { body, buttons };
  };

  // 이름 변수를 쓰면 이름이 같은 수신자끼리 묶어 보낸다 (본문이 같아야 한 요청에 담을 수 있다)
  const groups = new Map<string, FreeSendRecipient[]>();
  for (const r of recipients) {
    const key = usesName ? String(r.name ?? "").trim() : "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }

  const subject = (tpl.templtName || "알림").slice(0, 40);
  let attempted = 0;
  let successCount = 0;
  let failCount = 0;
  const errors: string[] = [];
  const mids: number[] = [];
  let cost = 0;

  for (const [name, list] of groups) {
    const { body, buttons } = buildFor(name);
    const r = await sendAlimtalk({
      tplCode: opts.tplCode,
      subject,
      message: body,
      buttons,
      recipients: list.map((x) => ({ phone: x.phone, name: x.name || "고객님" })),
    });
    attempted += r.attempted;
    successCount += r.successCount;
    failCount += r.failCount;
    errors.push(...r.errors);
    mids.push(...r.mids);
    cost += r.cost;
  }

  await logAligoSend({
    sellerId: null,
    kind: "ALIMTALK",
    purpose: FREE_SEND_PURPOSE,
    templateCode: opts.tplCode,
    recipientCount: attempted,
    acceptedCount: successCount,
    failCount,
    cost,
    mids,
    errorMessage: [opts.note, ...Array.from(new Set(errors))].filter(Boolean).join("; ") || null,
  });

  return {
    ok: successCount > 0,
    reason: errors.length ? Array.from(new Set(errors)).join("; ") : undefined,
    tplCode: opts.tplCode,
    attempted,
    successCount,
    failCount,
  };
}
