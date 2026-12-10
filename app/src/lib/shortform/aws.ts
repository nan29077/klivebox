import "server-only";
// AWS 서명(SigV4) 도우미 — 새 패키지를 늘리지 않으려고 직접 서명한다.
//   · signedFetch: Lambda 호출·ECS 실행·Transcribe 조회 같은 AWS REST/JSON API 호출
//   · presignS3Put / presignS3Get: 브라우저가 S3 로 바로 올리고/받는 1회용 주소
// 자격 증명은 이미 쓰고 있는 S3 클라이언트의 기본 체인(환경변수 → EC2 역할)을 그대로 쓴다.
import { createHash, createHmac } from "crypto";
import { S3Client } from "@aws-sdk/client-s3";

export const AWS_REGION = process.env.SHORTFORM_REGION || process.env.AWS_S3_REGION || process.env.AWS_IVS_REGION || "ap-northeast-2";

type Creds = { accessKeyId: string; secretAccessKey: string; sessionToken?: string };
let credClient: S3Client | null = null;

export async function awsCredentials(): Promise<Creds> {
  if (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY)
    return {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
      sessionToken: process.env.AWS_SESSION_TOKEN || undefined,
    };
  if (!credClient) credClient = new S3Client({ region: AWS_REGION });
  const c = await credClient.config.credentials();
  return { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, sessionToken: c.sessionToken };
}

const sha256 = (v: string | Buffer) => createHash("sha256").update(v).digest("hex");
const hmac = (key: Buffer | string, v: string) => createHmac("sha256", key).update(v).digest();
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const encPath = (p: string) => p.split("/").map(enc).join("/");

function signingKey(secret: string, date: string, region: string, service: string) {
  return hmac(hmac(hmac(hmac("AWS4" + secret, date), region), service), "aws4_request");
}
function amzDate(d = new Date()) {
  const iso = d.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { full: iso, short: iso.slice(0, 8) };
}

/** 헤더 서명 방식으로 AWS API 를 호출한다. */
export async function signedFetch(opts: {
  service: string;
  region?: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  host: string;
  path: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: string;
}): Promise<Response> {
  const region = opts.region ?? AWS_REGION;
  const creds = await awsCredentials();
  const { full, short } = amzDate();
  const body = opts.body ?? "";
  const headers: Record<string, string> = {
    host: opts.host,
    "x-amz-date": full,
    "x-amz-content-sha256": sha256(body),
    ...Object.fromEntries(Object.entries(opts.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])),
  };
  if (creds.sessionToken) headers["x-amz-security-token"] = creds.sessionToken;
  const names = Object.keys(headers).sort();
  const canonicalQuery = Object.entries(opts.query ?? {})
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${enc(k)}=${enc(v)}`)
    .join("&");
  const canonical = [
    opts.method,
    encPath(opts.path),
    canonicalQuery,
    names.map((n) => `${n}:${String(headers[n]).trim()}\n`).join(""),
    names.join(";"),
    headers["x-amz-content-sha256"],
  ].join("\n");
  const scope = `${short}/${region}/${opts.service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", full, scope, sha256(canonical)].join("\n");
  const sig = createHmac("sha256", signingKey(creds.secretAccessKey, short, region, opts.service)).update(toSign).digest("hex");
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${sig}`;
  const url = `https://${opts.host}${encPath(opts.path)}${canonicalQuery ? "?" + canonicalQuery : ""}`;
  const { host: _h, ...sendHeaders } = headers;
  return fetch(url, { method: opts.method, headers: sendHeaders, body: opts.method === "GET" ? undefined : body, cache: "no-store" });
}

/** S3 1회용 주소(쿼리 서명). */
async function presignS3(method: "PUT" | "GET", bucket: string, key: string, expiresSec: number, region = AWS_REGION, contentType?: string) {
  const creds = await awsCredentials();
  const { full, short } = amzDate();
  const host = `${bucket}.s3.${region}.amazonaws.com`;
  const scope = `${short}/${region}/s3/aws4_request`;
  const q: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${creds.accessKeyId}/${scope}`,
    "X-Amz-Date": full,
    "X-Amz-Expires": String(Math.max(60, Math.min(7 * 86400, expiresSec))),
    "X-Amz-SignedHeaders": contentType ? "content-type;host" : "host",
  };
  if (creds.sessionToken) q["X-Amz-Security-Token"] = creds.sessionToken;
  const canonicalQuery = Object.entries(q)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${enc(k)}=${enc(v)}`)
    .join("&");
  const canonicalHeaders = contentType ? `content-type:${contentType}\nhost:${host}\n` : `host:${host}\n`;
  const canonical = [method, encPath("/" + key), canonicalQuery, canonicalHeaders, q["X-Amz-SignedHeaders"], "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", full, scope, sha256(canonical)].join("\n");
  const sig = createHmac("sha256", signingKey(creds.secretAccessKey, short, region, "s3")).update(toSign).digest("hex");
  return `https://${host}${encPath("/" + key)}?${canonicalQuery}&X-Amz-Signature=${sig}`;
}
export const presignS3Put = (bucket: string, key: string, contentType: string, expiresSec = 3600) =>
  presignS3("PUT", bucket, key, expiresSec, AWS_REGION, contentType);
export const presignS3Get = (bucket: string, key: string, expiresSec = 600) => presignS3("GET", bucket, key, expiresSec);
