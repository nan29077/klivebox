import crypto from "crypto";

// K-LIVE 설치 파일(APK) 다운로드 링크 서명(2026-12-19)
// 카카오톡 같은 앱 안 브라우저는 파일을 직접 받지 못해 링크를 크롬 등 다른 브라우저로 넘긴다.
// 넘겨받은 브라우저에는 로그인이 없어서 "로그인 후 다운로드" 오류 글자만 보이던 문제를 막으려고,
// 로그인한 셀러 화면에서 받은 링크에는 30분짜리 서명을 붙여 로그인 없이도 받을 수 있게 한다.
const SECRET =
  process.env.AUTH_SECRET ||
  process.env.NEXTAUTH_SECRET ||
  (process.env.NODE_ENV === "production" ? "" : "klb-apk-link-dev");
const TTL_MS = 30 * 60_000;

export function signApkLink(sellerId: string): string | null {
  if (!SECRET) return null;
  const payload = `apk|${sellerId}|${Date.now() + TTL_MS}`;
  const sig = crypto.createHmac("sha256", SECRET).update(payload).digest("hex");
  return Buffer.from(`${payload}|${sig}`).toString("base64url");
}

export function verifyApkLink(token: string | null | undefined): string | null {
  if (!SECRET || !token || token.length > 400) return null;
  try {
    const [kind, sellerId, expStr, sig] = Buffer.from(token, "base64url").toString("utf8").split("|");
    const exp = Number(expStr);
    if (kind !== "apk" || !sellerId || !sig || !Number.isSafeInteger(exp) || exp <= Date.now()) return null;
    const expected = crypto.createHmac("sha256", SECRET).update(`apk|${sellerId}|${expStr}`).digest("hex");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return sellerId;
  } catch {
    return null;
  }
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** 브라우저로 직접 연 경우(주소창·다른 브라우저로 넘어온 링크) 오류 글자 대신 보여 줄 안내 화면 */
export function apkNoticePage(title: string, message: string, button: { href: string; label: string }, status: number): Response {
  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>K-LIVE 설치 파일</title>
<style>body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;background:#f3f6fc;color:#13213d;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:20px;box-sizing:border-box}
main{background:#fff;border-radius:18px;box-shadow:0 10px 30px rgba(19,33,61,.12);max-width:380px;width:100%;padding:28px 24px;text-align:center}
h1{font-size:18px;margin:0 0 10px}p{font-size:14px;line-height:1.65;color:#3d4b68;margin:0 0 20px;white-space:pre-line}
a{display:block;background:#1f5eff;color:#fff;text-decoration:none;font-weight:700;border-radius:12px;padding:14px;font-size:15px}</style></head>
<body><main><h1>${escape(title)}</h1><p>${escape(message)}</p><a href="${escape(button.href)}">${escape(button.label)}</a></main></body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

/** 주소창·링크로 연 화면 요청인지(앱·fetch 요청이 아니라) */
export function isPageRequest(req: Request): boolean {
  const mode = req.headers.get("sec-fetch-mode");
  if (mode) return mode === "navigate";
  return (req.headers.get("accept") || "").includes("text/html");
}
