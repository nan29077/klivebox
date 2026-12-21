// 동일 브라우저의 다른 탭과 공유되는 계정·쿠키에 선택한 방송실을 저장하지 않는다.
export function currentRoom() {
  if (typeof window === "undefined") return "";
  const { pathname, searchParams } = new URL(window.location.href);
  if (pathname !== "/middle/live" && !(pathname === "/agency" && searchParams.get("tab") === "live")) return "";
  return searchParams.get("room") || "";
}

export function roomFetch(input: string, init?: RequestInit, room = currentRoom()) {
  if (!room || !input.startsWith("/api/")) return fetch(input, init);
  const headers = new Headers(init?.headers);
  headers.set("x-klb-live-room", room);
  return fetch(input, { ...init, headers, cache: "no-store" });
}

// EventSource는 사용자 정의 헤더를 지원하지 않아 구독할 방을 쿼리에 실어 보낸다.
export function studioEventsPath(liveId?: string, room = currentRoom()) {
  const query = new URLSearchParams({ events: "" });
  if (liveId) query.set("liveId", liveId);
  if (room) query.set("room", room);
  return "/api/klive?" + query;
}

export function hostRoomPath(host: "PARTNER" | "AGENCY", room?: string, panel?: string, detail?: string) {
  const query = new URLSearchParams();
  if (host === "AGENCY") query.set("tab", "live");
  if (room) query.set("room", room);
  if (panel && panel !== "live") query.set("panel", panel);
  if (detail) query.set(panel === "shortform" ? "short" : "game", detail);
  return (host === "PARTNER" ? "/middle/live" : "/agency") + (query.size ? "?" + query : "");
}
