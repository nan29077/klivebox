"use client";
import { roomFetch } from "@/lib/live/roomClient";
import { useEffect, useState } from "react";
import { copyText } from "@/lib/clipboard";
import { useToast } from "@/components/ui/Toast";
import { Buddy } from "./Party";
import "./studio.css";

const url = "/api/seller/game-studio";
export function RoomLink({ room }: { room?: { token: string } }) {
  const [token, set] = useState("");
  const toast = useToast();
  useEffect(() => {
    if (!room)
      roomFetch(url, { cache: "no-store" })
        .then((r) => r.json())
        .then((v) => set(v.room?.token))
        .catch(() => {});
  }, [room]);
  return (
    <div className="kbg-hub kbg-link">
      <div style={{ width: 66, flexShrink: 0 }}>
        <Buddy />
      </div>
      <div style={{ flex: 1 }}>
        <b>방송실 게임 오버레이</b>
        <p>PRISM·OBS에 전체 화면 크기로 한 번 등록하세요. 게임을 바꿔도 주소는 그대로예요.</p>
      </div>
      <button
        disabled={!token && !room?.token}
        onClick={async () => {
          const ok = await copyText(location.origin + "/overlay/game?k=" + (room?.token || token));
          ok
            ? toast.success("방송실 전용 주소가 복사됐어요. 외부 공유에 주의하세요.")
            : toast.error("복사하지 못했어요.");
        }}
      >
        통합 URL 복사
      </button>
    </div>
  );
}
export function Awards({ gameId = "", refresh = "" }: { gameId?: string; refresh?: string }) {
  const [open, toggle] = useState(false),
    [page, select] = useState(0),
    [data, set] = useState<any>(null),
    [tick, bump] = useState(0);
  const toast = useToast();
  useEffect(() => {
    if (!open) return;
    let alive = true;
    set(null);
    roomFetch(url + "?awards=1&gameId=" + gameId + "&page=" + page, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (alive) set(d);
      })
      .catch(() => toast.error("조회하지 못했어요."));
    return () => {
      alive = false;
    };
  }, [open, page, tick, refresh, gameId]);
  return (
    <section className="kbg-hub kbg-awards">
      <button onClick={() => toggle(!open)}>
        🏆 {gameId ? "이 게임" : "전체 게임"} 당첨 · 경품 지급 내역 {open ? "−" : "＋"}
      </button>
      {open && (
        <>
          <p>계정과 회차별 기록입니다. 배송정보는 경품 지급에만 사용하세요.</p>
          {data?.rows?.length === 0 && <p>당첨 내역이 없어요.</p>}
          {data?.rows?.map((w: any) => (
            <Award key={w.id} w={w} refresh={() => bump((v) => v + 1)} />
          ))}
          <div className="kbg-row">
            <button disabled={!page} onClick={() => select(page - 1)}>
              이전
            </button>
            <b>{page + 1}</b>
            <button disabled={!data?.more} onClick={() => select(page + 1)}>
              다음
            </button>
            <button onClick={() => bump((v) => v + 1)}>새로고침</button>
          </div>
        </>
      )}
    </section>
  );
}
function Award({ w, refresh }: { w: any; refresh: () => void }) {
  const [code, enter] = useState("");
  const [info, set] = useState<any>(null),
    [note, edit] = useState(w.note),
    [busy, lock] = useState(false);
  const toast = useToast();
  async function request(mode: "view" | "save" | "toggle" | "confirm") {
    if (mode === "view" && info) {
      set(null);
      return;
    }
    lock(true);
    try {
      const res =
        mode === "view"
          ? await roomFetch(url + "?winner=" + w.id, { cache: "no-store" })
          : await roomFetch(url, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(
                mode === "confirm"
                  ? { id: w.id, code }
                  : { id: w.id, note, done: mode === "toggle" ? !w.fulfilledAt : undefined },
              ),
            });
      const d = await res.json();
      if (!res.ok) throw Error(d.error);
      if (mode === "view") set(d.delivery);
      else refresh();
    } catch (e) {
      toast.error((e as Error).message || "처리하지 못했어요.");
    } finally {
      lock(false);
    }
  }
  return (
    <article>
      <b>
        {w.place ? w.place + "등 · " : ""}
        {w.nickname}　{w.prize || "별도 경품 없음"}　· 쿠폰 {w.coupons}장
      </b>
      <p>
        {w.title} · {new Date(w.createdAt).toLocaleString("ko-KR")} · 회차 {w.roundId.slice(-8)}{" "}
        {w.userId && " · 계정 " + w.userId}
      </p>
      {!w.userId && (
        <div className="kbg-claim">
          <b>회원 확인 대기</b>
          <p>
            당첨자에게만 확인 링크를 전달하세요. 회원이 로그인 후 받은 일회용 번호를 확인하면 이 당첨 건에
            연결되고 쿠폰이 발급됩니다.
          </p>
          <div className="kbg-row">
            <button
              onClick={async () => {
                const ok = await copyText(location.origin + "/my/game-coupons?claim=" + w.id);
                ok ? toast.success("회원 확인 링크를 복사했어요.") : toast.error("복사하지 못했어요.");
              }}
            >
              확인 링크 복사
            </button>
            <input
              maxLength={16}
              aria-label="회원 확인 번호"
              value={code}
              onChange={(e) => enter(e.target.value.trim())}
              placeholder="회원 확인 번호"
            />
            <button
              className="kbg-main"
              disabled={busy || code.length !== 16}
              onClick={() => {
                if (confirm("당첨 회원이 맞는지 확인했나요? 연결된 쿠폰은 즉시 발급됩니다."))
                  request("confirm");
              }}
            >
              회원 확인
            </button>
          </div>
        </div>
      )}
      <p>
        {w.fulfilledAt ? "지급 완료 · " + new Date(w.fulfilledAt).toLocaleString("ko-KR") : "지급 확인 전"}
      </p>
      {info && (
        <div className="kbg-delivery">
          회원 {info.name || "미등록"} · 연락처 {info.phone || "미등록"}
          <br />
          받는 분 {info.recipient || "미등록"} · {info.recipientPhone || "미등록"}
          <br />
          배송지 {[info.zipCode, info.address1, info.address2].map((v) => v || "미등록").join(" ")}
        </div>
      )}
      <div className="kbg-row">
        <button disabled={busy || !w.userId} onClick={() => request("view")}>
          {info ? "정보 숨기기" : "배송정보 확인"}
        </button>
        <input
          placeholder="지급 메모 · 송장번호"
          maxLength={90}
          value={note}
          onChange={(e) => edit(e.target.value)}
        />
        <button disabled={busy} onClick={() => request("save")}>
          저장
        </button>
        <button disabled={busy || !w.userId} className="kbg-main" onClick={() => request("toggle")}>
          {w.fulfilledAt ? "지급 취소 표시" : "지급 완료 처리"}
        </button>
      </div>
    </article>
  );
}
