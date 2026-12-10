import "server-only";
// 숏폼 설정값(환경변수). 서버가 나뉘어도 서비스마다 자기 값으로 동작한다.
//   SHORTFORM_BUCKET            영상 저장 S3 버킷 (없으면 AWS_S3_BUCKET)
//   SHORTFORM_PREFIX            저장 경로 접두어 (기본 shortforms)
//   SHORTFORM_PUBLIC_URL        공개 주소(CloudFront 등, 없으면 AWS_S3_PUBLIC_URL → S3 기본 주소)
//   SHORTFORM_LAMBDA_FUNCTION   영상 작업 공간(Lambda) 함수 이름 — 있으면 실제 작업자 사용
//   SHORTFORM_CALLBACK_SECRET   작업 완료 알림 서명 비밀값 (없으면 AUTH_SECRET)
//   SHORTFORM_CALLBACK_BASE     작업자가 알려 줄 우리 서비스 주소 (없으면 NEXT_PUBLIC_APP_URL / AUTH_URL)
//   SHORTFORM_TRANSCRIBE        "aws"(기본, 작업자 있을 때) | "off"
//   (개발 전용) SHORTFORM_WORKER=local, SHORTFORM_TRANSCRIBE=fake, SHORTFORM_FONT=글꼴 경로
import { AWS_REGION } from "./aws";

const env = (k: string) => (process.env[k] || "").trim();
export const isProduction = () => process.env.NODE_ENV === "production";

/** 로컬 미리보기(예시 데이터) 모드 — 운영에서는 절대 켜지지 않는다. */
export const shortformPreviewEnv = () =>
  !isProduction() && (env("SHORTFORM_PREVIEW") === "1" || env("KLIVEBOX_LOCAL_PREVIEW") === "1");

export const SF_BUCKET = () => env("SHORTFORM_BUCKET") || env("AWS_S3_BUCKET");
export const SF_PREFIX = () => (env("SHORTFORM_PREFIX") || "shortforms").replace(/^\/+|\/+$/g, "");
export const SF_REGION = AWS_REGION;

export function sfPublicUrl(key: string) {
  const base = env("SHORTFORM_PUBLIC_URL") || env("AWS_S3_PUBLIC_URL");
  if (base) return `${base.replace(/\/+$/, "")}/${key}`;
  return `https://${SF_BUCKET()}.s3.${SF_REGION}.amazonaws.com/${key}`;
}

/** 영상 작업 방식: 실제 AWS 작업자 / 개발용 로컬 작업자 / 없음 */
export function workerMode(): "lambda" | "local" | "none" {
  if (env("SHORTFORM_LAMBDA_FUNCTION")) return "lambda";
  if (!isProduction() && env("SHORTFORM_WORKER") === "local") return "local";
  return "none";
}
export const lambdaFunction = () => env("SHORTFORM_LAMBDA_FUNCTION");

/** 원본 영상 올리기: S3 직접 업로드 / 개발용 로컬 저장 / 불가 */
export function uploadMode(): "s3" | "local" | "none" {
  if (SF_BUCKET()) return "s3";
  if (!isProduction()) return "local";
  return "none";
}

export function transcribeMode(): "aws" | "fake" | "off" {
  const v = env("SHORTFORM_TRANSCRIBE");
  if (v === "off") return "off";
  if (v === "fake" && !isProduction()) return "fake";
  return workerMode() === "lambda" ? "aws" : "off";
}

export const callbackSecret = () => env("SHORTFORM_CALLBACK_SECRET") || env("AUTH_SECRET") || env("NEXTAUTH_SECRET");
export const callbackBase = () =>
  (env("SHORTFORM_CALLBACK_BASE") || env("NEXT_PUBLIC_APP_URL") || env("AUTH_URL") || "http://localhost:3000").replace(/\/+$/, "");
