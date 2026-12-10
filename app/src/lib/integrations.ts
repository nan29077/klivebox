// 외부 연동(키·계약) 준비 상태와 안내 (2026-11-27, K 라이브 박스·K 브랜드몰)
// - 키나 연동이 아직 없으면 에러·404 대신 '연동 준비 중' 안내를 보여 준다.
// - 키를 넣거나 연동되면 코드 수정 없이 다음 요청부터 바로 정상 동작한다.
// - 손님·셀러에게는 내부 사정(키 이름)을 보여 주지 않고, 최고관리자에게만 무엇을 어디서 설정하는지 알려 준다.
import { NextResponse } from "next/server";

export type IntegrationKey =
  | "youtube"
  | "youtubeLogin"
  | "facebookLogin"
  | "ivs"
  | "alimtalk"
  | "mt"
  | "cardPay"
  | "seedpay"
  | "ongi"
  | "payout"
  | "storage"
  | "shortform"
  | "openai"
  | "naverShop";

export type IntegrationMeta = {
  key: IntegrationKey;
  name: string; // 화면에 보이는 이름
  purpose: string; // 무엇에 쓰는지
  /** 최고관리자가 화면에서 직접 설정할 수 있으면 그 주소 */
  settingsHref?: string;
  settingsLabel?: string;
  /** 서버 환경설정(.env)에 넣어야 하는 값 — 최고관리자 화면에만 표시 */
  envVars?: string[];
};

export const INTEGRATIONS: IntegrationMeta[] = [
  { key: "youtube", name: "YouTube 방송 연동", purpose: "YouTube 라이브 자동 감지·채팅 연동", envVars: ["YOUTUBE_API_KEY"] },
  { key: "youtubeLogin", name: "YouTube 계정 연결", purpose: "셀러 YouTube 계정 연결(방송 자동 연결·동시 송출)", envVars: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"] },
  { key: "facebookLogin", name: "Facebook 라이브 연동", purpose: "셀러 Facebook 페이지 연결(방송 화면·댓글 주고받기). 앱 ID 가 없어도 셀러 개인 앱으로 연결 가능", envVars: ["FACEBOOK_APP_ID", "FACEBOOK_APP_SECRET"] },
  { key: "ivs", name: "자체 송출(AWS)", purpose: "K 라이브 박스 자체 라이브 송출 채널", envVars: ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_IVS_REGION"] },
  { key: "alimtalk", name: "카카오 알림톡", purpose: "주문·라이브 알림톡 발송", envVars: ["ALIGO_API_KEY", "ALIGO_USER_ID", "ALIGO_SENDER_KEY", "ALIGO_SENDER"] },
  { key: "mt", name: "평생번호 문자(MT)", purpose: "평생번호 문자 주문 답장 발송", envVars: ["MO 제공업체 연동 값(MO_PROVIDER 등)"] },
  { key: "cardPay", name: "카드 결제(스마트로)", purpose: "카드·간편결제", envVars: ["SMARTROPAY_MID", "SMARTROPAY_MERCHANT_KEY"] },
  { key: "seedpay", name: "카드 결제(시드페이)", purpose: "주문서 카드 결제", envVars: ["SEEDPAY_MID", "SEEDPAY_MERCHANT_KEY"] },
  { key: "ongi", name: "간편계좌 결제", purpose: "간편계좌(계좌이체) 결제", envVars: ["ONGI_QR_CODE"] },
  { key: "payout", name: "지급대행(쿠콘)", purpose: "셀러·파트너 정산금 이체", settingsHref: "/admin/deposit-transfer", settingsLabel: "수동이체(지급대행 확인)에서 설정" },
  { key: "storage", name: "사진 저장소(S3)", purpose: "상품·샵 사진 업로드", envVars: ["AWS_S3_BUCKET", "AWS_S3_REGION"] },
  { key: "shortform", name: "숏폼 영상 저장소", purpose: "숏폼 영상 업로드", envVars: ["SHORTFORM_BUCKET 또는 AWS_S3_BUCKET"] },
  { key: "openai", name: "AI(OpenAI)", purpose: "AI 답변·쿠팡 최저가 조회", settingsHref: "/admin/settings?tab=ai", settingsLabel: "권한 설정 › AI 설정에서 등록" },
  { key: "naverShop", name: "네이버 쇼핑 검색", purpose: "네이버 최저가 조회", settingsHref: "/admin/mall?tab=products", settingsLabel: "K 브랜드몰 관리 › 상품 › 최저가 설정에서 등록" },
];

export const integrationMeta = (key: IntegrationKey) => INTEGRATIONS.find((m) => m.key === key)!;

export type IntegrationAudience = "customer" | "seller" | "admin";
export function audienceOf(role?: string | null): IntegrationAudience {
  if (role === "SUPER_ADMIN") return "admin";
  if (role === "SELLER" || role === "MIDDLE_ADMIN" || role === "NODE" || role === "BRAND_ADMIN") return "seller";
  return "customer";
}

/** 보는 사람에 맞춘 안내 문구 */
export function integrationMessage(key: IntegrationKey, audience: IntegrationAudience) {
  const m = integrationMeta(key);
  if (audience === "customer") {
    if (key === "cardPay" || key === "seedpay" || key === "ongi") return "지금은 이 결제 방법을 준비하고 있어요. 다른 결제 방법을 이용해 주세요.";
    return "지금은 이 기능을 준비하고 있어요. 준비가 끝나면 바로 이용할 수 있어요.";
  }
  if (audience === "seller") return `${m.name} 연결을 준비하고 있어요. 연결되면 자동으로 켜져요. 급하면 운영팀에 문의해 주세요.`;
  const how = m.settingsHref ? `${m.settingsLabel}하면 바로 켜져요.` : `서버 환경설정에 ${m.envVars?.join(", ")} 값을 넣고 서버를 다시 시작하면 바로 켜져요.`;
  return `${m.name} 연동 키가 아직 등록되지 않았어요. ${how}`;
}

/** API 응답: 연동 준비 중 (503). 최고관리자에게만 설정 주소를 준다. */
export function integrationNotReady(key: IntegrationKey, role?: string | null, extra: Record<string, unknown> = {}) {
  const audience = audienceOf(role);
  const m = integrationMeta(key);
  return NextResponse.json(
    {
      code: "INTEGRATION_NOT_READY",
      service: key,
      serviceName: m.name,
      error: integrationMessage(key, audience),
      ...(audience === "admin" ? { settingsHref: m.settingsHref || "/admin/integrations", settingsLabel: m.settingsHref ? m.settingsLabel : "연동 상태 보기" } : {}),
      ...extra,
    },
    { status: 503 },
  );
}
