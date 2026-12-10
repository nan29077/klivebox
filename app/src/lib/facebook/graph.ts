import "server-only";
// Facebook(Meta) Graph API 호출 모음 (2026-11-30) — 라이브 댓글 읽기·페이지 이름으로 댓글 쓰기·페이지 연결
// 시험용으로 주소를 바꿀 수 있다: FACEBOOK_GRAPH_BASE(기본 https://graph.facebook.com), FACEBOOK_DIALOG_BASE(기본 https://www.facebook.com)

const env = (k: string) => (process.env[k] || "").trim();
export const FB_GRAPH_VERSION = () => env("FACEBOOK_GRAPH_VERSION") || "v24.0";
const graphBase = () => (env("FACEBOOK_GRAPH_BASE") || "https://graph.facebook.com").replace(/\/$/, "");
const dialogBase = () => (env("FACEBOOK_DIALOG_BASE") || "https://www.facebook.com").replace(/\/$/, "");

// 페이지 목록·라이브 댓글 읽기·페이지 이름으로 댓글 쓰기에 필요한 권한
export const FB_SCOPES = ["pages_show_list", "pages_read_engagement", "pages_read_user_content", "pages_manage_engagement"];

export type FbResult<T> = { ok: true; data: T } | { ok: false; status: number; code: number | null; message: string };

export async function fbGraph<T = any>(
  path: string,
  opts: { method?: "GET" | "POST" | "DELETE"; params?: Record<string, string>; token?: string; timeoutMs?: number } = {},
): Promise<FbResult<T>> {
  const params = new URLSearchParams(opts.params || {});
  if (opts.token) params.set("access_token", opts.token);
  const method = opts.method || "GET";
  const url = `${graphBase()}/${FB_GRAPH_VERSION()}/${path.replace(/^\//, "")}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 8000);
  try {
    const res = await fetch(method === "GET" ? `${url}?${params.toString()}` : url, {
      method,
      signal: ctrl.signal,
      cache: "no-store",
      ...(method === "GET" ? {} : { headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: params.toString() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      return { ok: false, status: res.status, code: typeof data?.error?.code === "number" ? data.error.code : null, message: String(data?.error?.message || `HTTP ${res.status}`).slice(0, 180) };
    }
    return { ok: true, data: data as T };
  } catch (e) {
    return { ok: false, status: 0, code: null, message: (e as Error)?.name === "AbortError" ? "시간 초과" : String((e as Error)?.message || e).slice(0, 180) };
  } finally {
    clearTimeout(timer);
  }
}

/** 사용량 한도·일시 제한 오류인지(잠시 쉬었다 다시 시도) */
export function isFbRateLimited(r: { code: number | null; status: number }) {
  return r.code === 4 || r.code === 17 || r.code === 32 || r.code === 613 || r.code === 80001 || r.status === 429;
}
/** 토큰이 만료·취소된 경우(다시 연결해야 함) */
export function isFbTokenInvalid(r: { code: number | null }) {
  return r.code === 190 || r.code === 102;
}

export function buildFacebookAuthUrl(appId: string, redirectUri: string, state: string) {
  const p = new URLSearchParams({ client_id: appId, redirect_uri: redirectUri, state, response_type: "code", scope: FB_SCOPES.join(",") });
  return `${dialogBase()}/${FB_GRAPH_VERSION()}/dialog/oauth?${p.toString()}`;
}

/** 인가 코드 → 사용자 토큰 → 장기 사용자 토큰(약 60일) */
export async function exchangeFacebookCode(appId: string, appSecret: string, redirectUri: string, code: string) {
  const short = await fbGraph<{ access_token: string }>("oauth/access_token", { params: { client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code } });
  if (!short.ok) return short;
  const long = await fbGraph<{ access_token: string; expires_in?: number }>("oauth/access_token", {
    params: { grant_type: "fb_exchange_token", client_id: appId, client_secret: appSecret, fb_exchange_token: short.data.access_token },
  });
  if (!long.ok) return { ok: true as const, data: { access_token: short.data.access_token, expires_in: 3600 } };
  return long;
}

export type FbPage = { id: string; name: string; access_token: string };
/** 내가 관리하는 페이지 목록(페이지 토큰 포함 — 장기 사용자 토큰에서 받으면 만료 없음) */
export async function listFacebookPages(userToken: string): Promise<FbResult<FbPage[]>> {
  const r = await fbGraph<{ data: FbPage[] }>("me/accounts", { token: userToken, params: { fields: "id,name,access_token", limit: "100" } });
  if (!r.ok) return r;
  return { ok: true, data: (r.data.data || []).filter((p) => p?.id && p?.access_token) };
}

/** 페이지에서 지금 진행 중인 방송 */
export async function findPageLiveVideo(pageId: string, pageToken: string) {
  const r = await fbGraph<{ data: { id: string; title?: string; permalink_url?: string; status?: string; video?: { id: string } }[] }>(`${pageId}/live_videos`, {
    token: pageToken,
    params: { broadcast_status: '["LIVE"]', fields: "id,title,status,permalink_url,video{id}", limit: "5" },
  });
  if (!r.ok) return r;
  const v = (r.data.data || []).find((x) => x?.video?.id || x?.id);
  if (!v) return { ok: true as const, data: null };
  const videoId = v.video?.id || v.id;
  const link = v.permalink_url ? (/^https?:\/\//.test(v.permalink_url) ? v.permalink_url : `https://www.facebook.com${v.permalink_url}`) : `https://www.facebook.com/${pageId}/videos/${videoId}/`;
  return { ok: true as const, data: { videoId, liveVideoId: v.id, title: v.title || "", url: link } };
}

export type FbComment = { id: string; message?: string; created_time?: string; from?: { id?: string; name?: string } };
/** 영상의 최신 댓글(최신순) */
export async function listVideoComments(videoId: string, token: string, limit = 50, sinceMs?: number): Promise<FbResult<{ data: FbComment[] }>> {
  const data: FbComment[] = [];
  const cursors = new Set<string>();
  let after = "";
  let cutoff = sinceMs;
  do {
    const page = await fbGraph<{ data: FbComment[]; paging?: { next?: string; cursors?: { after?: string } } }>(`${videoId}/comments`, {
      token, params: { order: "reverse_chronological", filter: "stream", fields: "id,message,created_time,from{id,name}", limit: String(limit),
        ...(after ? { after } : {}) },
    });
    if (!page.ok) return page;
    const comments = page.data.data ?? [];
    data.push(...comments);
    if (cutoff == null) {
      const newest = Math.max(0, ...comments.map(c => Date.parse(c.created_time ?? "") || 0));
      if (!newest) break;
      cutoff = newest - 2000;
    }
    const boundary = cutoff;
    if (!page.data.paging?.next || comments.some(c => c.created_time && Date.parse(c.created_time) < boundary)) break;
    after = page.data.paging.cursors?.after ?? "";
    if (!after || cursors.has(after)) return { ok: false, code: null, status: 502, message: "댓글 목록을 끝까지 읽지 못했어요." };
    cursors.add(after);
  } while (after);
  return { ok: true, data: { data } };
}

/** 페이지 이름으로 영상에 댓글 쓰기 */
export async function postVideoComment(videoId: string, pageToken: string, message: string) {
  return fbGraph<{ id: string }>(`${videoId}/comments`, { method: "POST", token: pageToken, params: { message: message.slice(0, 8000) } });
}
