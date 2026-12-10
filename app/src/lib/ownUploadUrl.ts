// 우리 서버에 올린 사진 주소인지 확인(2026-12-08 2차, K 라이브 박스) — 리뷰 사진 등 바깥 주소를 막을 때
/** /api/upload 가 돌려주는 주소인지: 로컬 /uploads/파일, 우리 S3·CloudFront 주소, 우리 사이트 주소의 /uploads/ */
export function isOwnUploadUrl(u: string): boolean {
  if (/^\/uploads\/[A-Za-z0-9._-]+$/.test(u)) return true;
  if (!/^https:\/\/[^\s"'<>]+$/.test(u)) return false;
  const prefix = (process.env.AWS_S3_PREFIX || "uploads").replace(/^\/|\/$/g, "");
  const bases: string[] = [];
  if (process.env.AWS_S3_PUBLIC_URL) bases.push(process.env.AWS_S3_PUBLIC_URL.replace(/\/$/, ""));
  if (process.env.AWS_S3_BUCKET) bases.push(`https://${process.env.AWS_S3_BUCKET}.s3.${process.env.AWS_S3_REGION || "ap-northeast-2"}.amazonaws.com`);
  for (const app of [process.env.NEXT_PUBLIC_APP_URL, process.env.AUTH_URL, process.env.NEXTAUTH_URL]) {
    if (app) bases.push(app.replace(/\/$/, ""));
  }
  return bases.some((b) => u.startsWith(`${b}/${prefix}/`) || u.startsWith(`${b}/uploads/`));
}
