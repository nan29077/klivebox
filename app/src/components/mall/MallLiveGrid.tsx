"use client";
import { pickSellerAvatar } from "@/lib/defaults";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Eye, Radio, RefreshCw } from "lucide-react";
import type { MallLiveFeed, MallLiveView } from "@/lib/mall/live-types";
import MallLiveShortSwitch from "./MallLiveShortSwitch";
import "./mall-lives.css";

const isDemoLive = (l: MallLiveView) => l.id.startsWith("demo-live-");

/** 할인 회원 → 전체 송출(스와이프) 화면, 그 밖의 방문자 → 셀러 라이브 대문(가입 안내). */
export function mallLiveCardHref(l: MallLiveView, isMember: boolean) {
  const code = encodeURIComponent(l.code);
  // 미리보기 예시 라이브는 실제 채널(대문)이 없으므로 항상 송출 화면에서 재생한다.
  if (isMember || isDemoLive(l)) return "/mall/live?watch=" + code;
  return "/live/" + code;
}

const viewers = (n: number) =>
  n >= 10000
    ? (n / 10000).toFixed(1).replace(/\.0$/, "") + "만"
    : n.toLocaleString("ko-KR");

function elapsed(startedAt: string | null, now: number) {
  if (!startedAt) return null;
  const min = Math.floor((now - new Date(startedAt).getTime()) / 60000);
  if (!Number.isFinite(min) || min < 0) return null;
  if (min < 1) return "방금 시작";
  return min < 60 ? `${min}분째 방송 중` : `${Math.floor(min / 60)}시간째 방송 중`;
}

export default function MallLiveGrid({
  initial,
  isMember,
  loggedIn,
}: {
  initial: MallLiveFeed;
  isMember: boolean;
  loggedIn: boolean;
}) {
  const [feed, setFeed] = useState(initial);
  // 서버와 브라우저가 같은 시각으로 첫 화면을 그리도록 목록을 만든 시각에서 시작한다(시간 표시 불일치 경고 방지)
  const [now, setNow] = useState(() => Date.parse(initial.updatedAt) || 0);
  useEffect(() => setNow(Date.now()), []);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/mall/live", { cache: "no-store" });
      const d = (await r.json()) as MallLiveFeed;
      if (Array.isArray(d?.lives)) setFeed(d);
    } catch {
      /* 다음 주기에 다시 시도 */
    } finally {
      setBusy(false);
      setNow(Date.now());
    }
  }, []);
  useEffect(() => {
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);
  const lives = feed.lives;
  return (
    <section className="mall-container mlg-lives">
      <div className="mlg-lives-heading">
        <div>
          <p className="mall-eyebrow">LIVE NOW</p>
          <h1>
            <span className="mlg-lives-dot" aria-hidden />
            지금 방송 중인 라이브
            {lives.length > 0 && <em>{lives.length}</em>}
          </h1>
          <p>K 라이브 박스 셀러들이 지금 라이브로 소개하는 상품을 만나보세요.</p>
        </div>
        <div className="mlg-lives-tools">
        <MallLiveShortSwitch active="live" />
        <button
          type="button"
          className="mlg-lives-refresh"
          onClick={load}
          disabled={busy}
          aria-label="방송 목록 새로고침"
        >
          <RefreshCw className={busy ? "spin" : ""} />
          <span>새로고침</span>
        </button>
        </div>
      </div>

      {!isMember && lives.length > 0 && (
        <p className="mlg-lives-note">
          {loggedIn
            ? "방송을 누르면 셀러의 라이브 채널로 이동해요. 셀러 코드나 초대 링크로 등록하면 회원가로 쇼핑할 수 있어요."
            : "방송을 누르면 셀러의 라이브 채널로 이동해요. 간편 가입하고 바로 시청해 보세요."}
        </p>
      )}

      {lives.length === 0 ? (
        <div className="mlg-lives-empty">
          <Radio aria-hidden />
          <strong>
            {feed.unavailable
              ? "방송 목록을 불러오지 못했어요"
              : "지금 방송 중인 라이브가 없어요"}
          </strong>
          <p>
            {feed.unavailable
              ? "잠시 후 다시 시도해 주세요."
              : "곧 새로운 라이브가 시작돼요. 라이브 셀러를 먼저 둘러보세요."}
          </p>
          <Link href="/mall/products" className="mall-btn outline">
            상품 보기
          </Link>
        </div>
      ) : (
        <ul className="mlg-lives-grid">
          {lives.map((l) => (
            <li key={l.id}>
              <LiveCard live={l} href={mallLiveCardHref(l, isMember)} now={now} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function LiveCard({ live, href, now }: { live: MallLiveView; href: string; now: number }) {
  const [imgOk, setImgOk] = useState(true);
  const [logoOk, setLogoOk] = useState(true);
  const thumb = live.thumbnail || live.seller.logo;
  const time = elapsed(live.startedAt, now);
  return (
    <Link
      href={href}
      className="mlg-card"
      aria-label={`${live.seller.name} 라이브 — ${live.title}`}
    >
      <div className="mlg-card-media">
        {thumb && imgOk ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt="" loading="lazy" onError={() => setImgOk(false)} />
        ) : (
          <span className="mlg-card-fallback">
            <Radio aria-hidden />
          </span>
        )}
        <div className="mlg-card-top">
          <span className="mlg-badge">
            <i aria-hidden /> LIVE
          </span>
          <span className="mlg-viewers">
            <Eye aria-hidden /> {viewers(live.viewerCount)}
          </span>
          {isDemoLive(live) && <span className="mlg-demo">예시</span>}
        </div>
        <div className="mlg-card-bottom">
          <p className="mlg-title">{live.title}</p>
          <div className="mlg-seller">
            <span className="mlg-avatar">
              {/* 로고가 없으면 캐릭터 이미지 */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={live.seller.logo && logoOk ? live.seller.logo : pickSellerAvatar(live.seller.slug || live.seller.name)} alt="" onError={() => setLogoOk(false)} />
            </span>
            <span className="mlg-seller-name">{live.seller.name}</span>
          </div>
          {time && <p className="mlg-time">{time}</p>}
        </div>
      </div>
    </Link>
  );
}
