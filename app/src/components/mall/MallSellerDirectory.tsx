"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  LayoutGrid,
  List,
  Radio,
  RefreshCw,
  Search,
  SlidersHorizontal,
  UsersRound,
  X,
} from "lucide-react";
import {
  MALL_SELLER_CATEGORIES,
  filterMallSellers,
  sellerChannelHref,
  type MallSellerFeed,
  type MallSellerView,
} from "@/lib/mall/seller-types";
import { mallSellerPortrait } from "@/lib/mall/seller-portrait";
import MallLiveAlertButton from "@/components/mall/MallLiveAlertButton";
import { useMallViewer } from "@/components/mall/MallViewerContext";
const VIEW_KEY = "brandmall-seller-directory-view";
function Portrait({ seller }: { seller: MallSellerView }) {
  const [failed, setFailed] = useState(0);
  const image = useRef<HTMLImageElement>(null);
  const previous = useRef(seller.portrait);
  const fallback = mallSellerPortrait(seller.id);
  const src = failed ? fallback : seller.portrait || fallback;
  useEffect(() => {
    if (previous.current !== seller.portrait) {
      previous.current = seller.portrait;
      setFailed(0);
    }
  }, [seller.portrait]);
  useEffect(() => {
    // 캐시된 404가 hydration 전에 발생해 onError를 놓친 경우에도 캐릭터로 전환한다.
    if (image.current?.complete && image.current.naturalWidth === 0)
      setFailed(src === fallback ? 2 : 1);
  }, [src, fallback]);
  return (
    <span className="mall-seller-portrait">
      {failed < 2 ? (
        <img
          ref={image}
          src={src}
          alt=""
          width={160}
          height={160}
          loading="lazy"
          onError={() => setFailed(src === fallback ? 2 : 1)}
        />
      ) : (
        <span aria-hidden="true">{seller.name.trim().slice(0, 1) || "S"}</span>
      )}
    </span>
  );
}
export default function MallSellerDirectory({
  initial,
}: {
  initial: MallSellerFeed;
}) {
  const router = useRouter();
  const [feed, setFeed] = useState(initial);
  const [pending, startTransition] = useTransition();
  const [view, setView] = useState<"cards" | "list">("cards");
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [liveOnly, setLiveOnly] = useState(false);
  const [limit, setLimit] = useState(20);
  // 방송 알림 구독(셀러 팔로우) — 폐쇄몰 소속(캡틴)과 별개 (2026-11-23)
  const { loggedIn } = useMallViewer();
  const [alerts, setAlerts] = useState<Set<string>>(() => new Set());
  const [alertOptIn, setAlertOptIn] = useState(true);
  const [selfSellerId, setSelfSellerId] = useState<string | null>(null);
  useEffect(() => {
    if (!loggedIn) return;
    let gone = false;
    fetch("/api/mall/live-alerts", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (gone || !Array.isArray(d?.sellerIds)) return;
        setAlerts(new Set<string>(d.sellerIds));
        setAlertOptIn(d.optIn !== false);
        setSelfSellerId(d.selfSellerId ?? null);
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [loggedIn]);
  const changeAlert = (sellerId: string, on: boolean) =>
    setAlerts((prev) => {
      const next = new Set(prev);
      if (on) next.add(sellerId);
      else next.delete(sellerId);
      return next;
    });

  useEffect(() => setFeed(initial), [initial]);
  useEffect(() => {
    const controller = new AbortController();
    let disposed = false,
      fetching = false;
    const refresh = async () => {
      if (fetching || document.visibilityState !== "visible") return;
      fetching = true;
      try {
        const response = await fetch("/api/mall/sellers", {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await response.json();
        if (!Array.isArray(data.sellers)) throw new Error("목록 형식 오류");
        if (!disposed)
          setFeed({ sellers: data.sellers, unavailable: !!data.unavailable });
      } catch {
        if (!disposed && !controller.signal.aborted)
          setFeed((previous) => ({ ...previous, unavailable: true }));
      } finally {
        fetching = false;
      }
    };
    const timer = setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  useEffect(() => {
    try {
      if (localStorage.getItem(VIEW_KEY) === "list") setView("list");
    } catch {}
  }, []);
  const changeView = (next: "cards" | "list") => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {}
  };
  const categories = MALL_SELLER_CATEGORIES;
  const filtered = useMemo(
    () => filterMallSellers(feed.sellers, query, category, liveOnly),
    [feed.sellers, query, category, liveOnly],
  );
  const liveCount = feed.sellers.filter((s) => s.liveCode).length;
  const reset = () => {
    setQuery("");
    setCategory("");
    setLiveOnly(false);
    setLimit(20);
  };
  return (
    <section className="mall-container mall-sellers">
      <div className="mall-sellers-heading">
        <div>
          <p className="mall-eyebrow">MEET YOUR LIVE SELLERS</p>
          <h1>
            취향이 통하는
            <br className="mall-sellers-mobile-break" /> 라이브 셀러
          </h1>
          <p>좋은 선택을 함께하는 셀러의 라이브샵에서 만나요.</p>
        </div>
        <div className="mall-sellers-summary">
          <span>
            <UsersRound />
            <b>{feed.sellers.length.toLocaleString("ko-KR")}</b> 셀러
          </span>
          <span>
            <i />
            <b>{liveCount.toLocaleString("ko-KR")}</b> 방송 중
          </span>
        </div>
      </div>
      <div className="mall-sellers-toolbar">
        <div className="mall-sellers-search">
          <Search size={19} />
          <input
            aria-label="라이브 셀러 검색"
            placeholder="셀러명, 취향, 카테고리로 찾아보세요"
            maxLength={80}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(20);
            }}
          />
          {query && (
            <button
              type="button"
              aria-label="셀러 검색어 지우기"
              onClick={() => {
                setQuery("");
                setLimit(20);
              }}
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>
      <div className="mall-sellers-filters">
        <div
          className="mall-sellers-categories"
          role="group"
          aria-label="셀러 카테고리"
        >
          <button
            type="button"
            aria-pressed={!category}
            onClick={() => {
              setCategory("");
              setLimit(20);
            }}
          >
            전체
          </button>
          {categories.map((c) => (
            <button
              type="button"
              key={c}
              aria-pressed={category === c}
              onClick={() => {
                setCategory(c);
                setLimit(20);
              }}
            >
              {c}
            </button>
          ))}
        </div>
        {/* 방송 중인 셀러(왼쪽) · 리스트/카드 보기(오른쪽 끝) 한 줄 */}
        <div className="mall-sellers-filter-row">
          <button
            type="button"
            className="mall-sellers-live-filter"
            aria-pressed={liveOnly}
            aria-label="K 라이브 박스 자체 송출 중인 셀러만 보기"
            title="K 라이브 박스 자체 송출 방송 중인 셀러만 표시"
            onClick={() => {
              setLiveOnly(!liveOnly);
              setLimit(20);
            }}
          >
            {liveOnly ? <Check size={14} /> : <Radio size={14} />}
            <span className="mall-sellers-live-long">방송 중인 셀러만</span>
            <span className="mall-sellers-live-short">방송 중만</span>
            <span className="mall-sellers-live-count">{liveCount}</span>
          </button>
          <div
            className="mall-sellers-view"
            role="group"
            aria-label="셀러 목록 보기 방식"
          >
            <button
              type="button"
              aria-pressed={view === "list"}
              onClick={() => changeView("list")}
            >
              <List size={17} />
              <span>리스트 보기</span>
            </button>
            <button
              type="button"
              aria-pressed={view === "cards"}
              onClick={() => changeView("cards")}
            >
              <LayoutGrid size={16} />
              <span>카드 보기</span>
            </button>
          </div>
        </div>
      </div>
      <div className="mall-sellers-result">
        <p aria-live="polite">
          전체 <b>{filtered.length.toLocaleString("ko-KR")}</b>명
          {(query || category || liveOnly) && (
            <button type="button" onClick={reset}>
              <SlidersHorizontal size={12} />
              초기화
            </button>
          )}
        </p>
        <button
          type="button"
          disabled={pending}
          onClick={() => startTransition(() => router.refresh())}
        >
          <RefreshCw size={13} className={pending ? "animate-spin" : ""} />
          새로고침
        </button>
      </div>
      {feed.unavailable ? (
        <div className="mall-sellers-empty">
          <span className="mall-seller-empty-icon">
            <RefreshCw />
          </span>
          <h2>셀러 목록을 잠시 불러오지 못했어요</h2>
          <p>잠시 후 새로고침해 주세요.</p>
          <button
            type="button"
            className="mall-btn"
            disabled={pending}
            onClick={() => startTransition(() => router.refresh())}
          >
            다시 불러오기
          </button>
        </div>
      ) : filtered.length ? (
        <>
          <div className="mall-sellers-grid" data-view={view}>
            {filtered.slice(0, limit).map((s) => (
              <div key={s.id} className="mall-seller-card-wrap">
              <Link
                href={sellerChannelHref(s)}
                className="mall-seller-card"
                data-onair={!!s.liveCode}
                aria-label={s.name + " 라이브샵 보기"}
              >
                <div className="mall-seller-card-visual">
                  <span className="mall-seller-orbit" />
                  <Portrait seller={s} />
                  {s.liveCode && (
                    <span
                      className="mall-seller-onair"
                      aria-label="K 라이브 박스 자체 송출 방송 중"
                    >
                      <i />
                      ON AIR
                    </span>
                  )}
                </div>
                <div className="mall-seller-card-info">
                  <span className="mall-seller-category">{s.category}</span>
                  <h2>{s.name}</h2>
                  <p className="mall-seller-description">
                    {s.description ||
                      "셀러의 취향이 담긴 라이브샵을 만나보세요."}
                  </p>
                  <span className="mall-seller-followers">
                    <UsersRound size={12} />
                    팔로워 {s.followers.toLocaleString("ko-KR")}명
                  </span>
                  <span className="mall-seller-visit">
                    라이브샵 보기
                    <ArrowUpRight size={14} />
                  </span>
                </div>
              </Link>
              {s.id !== selfSellerId && (
                <MallLiveAlertButton
                  sellerId={s.id}
                  sellerName={s.name}
                  on={alerts.has(s.id)}
                  loggedIn={loggedIn}
                  optIn={alertOptIn}
                  onChange={changeAlert}
                  onOptIn={() => setAlertOptIn(true)}
                />
              )}
              </div>
            ))}
          </div>
          {limit < filtered.length && (
            <button
              type="button"
              className="mall-sellers-more"
              onClick={() => setLimit((n) => n + 20)}
            >
              셀러 더 보기
              <span>
                {Math.min(limit, filtered.length)} / {filtered.length}
              </span>
              <ArrowDown size={16} />
            </button>
          )}
        </>
      ) : (
        <div className="mall-sellers-empty">
          <span className="mall-seller-empty-icon">
            <UsersRound />
          </span>
          <h2>
            {query || category || liveOnly
              ? "조건에 맞는 셀러가 없어요"
              : "새로운 만남을 준비하고 있어요"}
          </h2>
          <p>
            {query || category || liveOnly
              ? "다른 검색어나 카테고리로 찾아보세요."
              : "등록된 라이브 셀러가 이곳에 소개됩니다."}
          </p>
          {(query || category || liveOnly) && (
            <button type="button" className="mall-btn outline" onClick={reset}>
              전체 셀러 보기
            </button>
          )}
        </div>
      )}
    </section>
  );
}
