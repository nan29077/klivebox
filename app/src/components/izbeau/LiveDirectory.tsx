"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import AppearSellerChip from "@/components/live/AppearSellerChip";
import { useSession } from "next-auth/react";
import {
  Eye,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  Search,
  ShoppingBag,
  X,
} from "lucide-react";
import { DirectoryImage as SafeImage } from "@/components/izbeau/DirectoryUI";
import { pickSellerAvatar } from "@/lib/defaults";
import {
  directoryCount,
  liveSellerHome,
  liveStudioHref,
  liveWatchHref,
  safeExternalLive,
  type DirectoryLive,
  type LiveSellerResult,
} from "@/lib/izbeau/discovery";
import {
  DirectoryEmpty,
  DirectoryIntro,
  DirectoryViewToggle,
  OnAir,
  useDirectoryView,
} from "./DirectoryUI";
const STORAGE = "live-menu-search-q";
export default function LiveDirectory() {
  const { status } = useSession();
  const [view, setView] = useDirectoryView("sellerda-directory-live-view");
  const [lives, setLives] = useState<DirectoryLive[] | null>(null),
    [failed, setFailed] = useState(false),
    [reload, setReload] = useState(0);
  const [query, setQuery] = useState(""),
    [term, setTerm] = useState(""),
    [results, setResults] = useState<LiveSellerResult[]>([]),
    [searching, setSearching] = useState(false),
    [searchFailed, setSearchFailed] = useState(false);
  const [category, setCategory] = useState(""),
    [sort, setSort] = useState("popular"),
    [noLink, setNoLink] = useState(false);
  const request = useRef<AbortController | null>(null),
    dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let alive = true,
      ctrl: AbortController | null = null;
    const load = async () => {
      ctrl?.abort();
      ctrl = new AbortController();
      try {
        const res = await fetch("/api/live/now", {
          cache: "no-store",
          signal: ctrl.signal,
        });
        if (!res.ok) throw Error();
        const d = await res.json();
        if (alive) {
          setLives(Array.isArray(d.lives) ? d.lives : []);
          setFailed(Boolean(d.unavailable));
        }
      } catch (error) {
        if (alive && (error as Error).name !== "AbortError") {
          setFailed(true);
          setLives((p) => p ?? []);
        }
      }
    };
    load();
    const t = setInterval(load, 20000);
    return () => {
      alive = false;
      ctrl?.abort();
      clearInterval(t);
    };
  }, [reload]);
  const search = useCallback(async (value: string) => {
    const q = value.trim();
    if (!q) return;
    request.current?.abort();
    const ctrl = new AbortController();
    request.current = ctrl;
    setTerm(q);
    setSearching(true);
    setSearchFailed(false);
    setResults([]);
    try {
      sessionStorage.setItem(STORAGE, q);
    } catch {}
    try {
      const res = await fetch(
        "/api/live/search-sellers?q=" + encodeURIComponent(q),
        { signal: ctrl.signal },
      );
      if (!res.ok) throw Error();
      const d = await res.json();
      if (!ctrl.signal.aborted)
        setResults(Array.isArray(d.sellers) ? d.sellers : []);
    } catch (error) {
      if (!ctrl.signal.aborted) setSearchFailed(true);
    } finally {
      if (!ctrl.signal.aborted) setSearching(false);
    }
  }, []);
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE);
      if (saved?.trim()) {
        setQuery(saved);
        search(saved);
      }
    } catch {}
    return () => request.current?.abort();
  }, [search]);
  const clear = () => {
    request.current?.abort();
    setQuery("");
    setTerm("");
    setSearching(false);
    setSearchFailed(false);
    setResults([]);
    try {
      sessionStorage.removeItem(STORAGE);
    } catch {}
  };
  useEffect(() => {
    if (!noLink) return;
    const old = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => {
      dialog.current?.close();
      old?.focus();
    };
  }, [noLink]);
  const categories = Array.from(
    new Set((lives ?? []).map((l) => l.seller.category).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b, "ko"));
  const filtered = (lives ?? [])
    .filter((l) => !category || l.seller.category === category)
    .sort((a, b) =>
      sort === "new"
        ? (Date.parse(b.startedAt ?? "") || 0) -
          (Date.parse(a.startedAt ?? "") || 0)
        : b.viewerCount - a.viewerCount,
    );
  return (
    <section className="iz-directory" data-directory="live">
      <DirectoryIntro
        kind="live"
        total={lives?.length ?? 0}
        onAir={lives?.filter((l) => !l.demo).length ?? 0}
      />
      <div className="directory-filter-panel">
        <form
          className="directory-search-row"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) search(query);
            else clear();
          }}
        >
          <label className="directory-search">
            <Search size={19} />
            <input
              aria-label="라이브 코드 또는 셀러 검색"
              maxLength={80}
              placeholder="라이브 코드 또는 셀러 이름으로 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button type="button" aria-label="검색어 지우기" onClick={clear}>
                <X size={16} />
              </button>
            )}
          </label>
          <button className="directory-primary" type="submit">
            검색
          </button>
        </form>
        {!term && (
          <div
            className="directory-categories"
            role="group"
            aria-label="라이브 카테고리"
          >
            <button
              type="button"
              aria-pressed={!category}
              onClick={() => setCategory("")}
            >
              전체 라이브
            </button>
            {categories.map((c) => (
              <button
                type="button"
                key={c}
                aria-pressed={category === c}
                onClick={() => setCategory(category === c ? "" : c)}
              >
                {c}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="directory-toolbar">
        <p aria-live="polite">
          {term ? "검색 결과" : "지금 만나는 라이브"}{" "}
          <b>
            {(term ? results.length : filtered.length).toLocaleString("ko-KR")}
          </b>
          {term ? "명" : "개"}
          {term && (
            <button
              className="directory-text-button"
              type="button"
              onClick={clear}
            >
              전체 방송 보기
              <X size={13} />
            </button>
          )}
        </p>
        <div className="directory-toolbar-actions">
          {!term && (
            <>
              <button
                type="button"
                className="directory-refresh"
                aria-label="방송 목록 새로고침"
                onClick={() => setReload((n) => n + 1)}
              >
                <RefreshCw size={16} />
              </button>
              <select
                aria-label="라이브 정렬"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="popular">시청자순</option>
                <option value="new">최근 시작순</option>
              </select>
            </>
          )}
          <DirectoryViewToggle view={view} onChange={setView} />
        </div>
      </div>
      {!term && status === "unauthenticated" && Boolean(lives?.length) && (
        <p className="directory-notice">
          <Radio size={16} />
          방송을 선택하면 셀러의 라이브 채널로 이동합니다. 가입 후 바로 시청할
          수 있어요.
        </p>
      )}
      {searching || (!term && lives === null) ? (
        <div className="directory-loading" role="status">
          <Loader2 size={24} />
          <p>
            {term
              ? "라이브 셀러를 검색하고 있습니다"
              : "라이브를 불러오고 있습니다"}
          </p>
        </div>
      ) : term ? (
        searchFailed ? (
          <DirectoryEmpty
            title="검색 결과를 불러오지 못했습니다"
            description="잠시 후 다시 시도해 주세요."
            action={
              <button
                className="directory-primary"
                onClick={() => search(query)}
              >
                다시 검색
              </button>
            }
          />
        ) : results.length ? (
          <div className="directory-search-results" data-view={view}>
            {results.map((s) => (
              <SearchSeller
                key={s.id}
                seller={s}
                loggedIn={status === "authenticated"}
                onNoLink={() => setNoLink(true)}
              />
            ))}
          </div>
        ) : (
          <DirectoryEmpty
            title="검색 결과가 없습니다"
            description="라이브 코드나 셀러 이름을 다시 확인해 주세요."
            action={
              <button className="directory-primary" onClick={clear}>
                전체 방송 보기
              </button>
            }
          />
        )
      ) : filtered.length ? (
        <>
          <div className="directory-lives" data-view={view}>
            {filtered.map((l) => (
              <LiveTile
                key={l.code}
                live={l}
                href={liveWatchHref(l, status === "authenticated")}
                loggedIn={status === "authenticated"}
              />
            ))}
          </div>
          {failed && (
            <p className="directory-notice" role="status">
              최신 방송 정보를 갱신하지 못했습니다. 잠시 후 다시 확인해 주세요.
            </p>
          )}
        </>
      ) : (
        <DirectoryEmpty
          title={
            failed
              ? "방송 목록을 불러오지 못했습니다"
              : category
                ? "이 카테고리의 방송이 없습니다"
                : "지금 방송 중인 라이브가 없습니다"
          }
          description="라이브 코드나 셀러 이름으로 검색하거나 다른 셀러를 만나보세요."
          action={
            failed ? (
              <button
                className="directory-primary"
                onClick={() => setReload((n) => n + 1)}
              >
                다시 불러오기
              </button>
            ) : category ? (
              <button
                className="directory-primary"
                onClick={() => setCategory("")}
              >
                전체 라이브 보기
              </button>
            ) : (
              <Link className="directory-primary" href="/sellers">
                라이브 셀러 둘러보기
              </Link>
            )
          }
        />
      )}
      {/* 2026-12-04 실시간 방송 다음에 지난 방송(최근 30일, 다시보기 먼저) */}
      {!term && <PastLives view={view} />}
      <dialog
        className="directory-dialog"
        ref={dialog}
        aria-labelledby="directory-no-link-title"
        onCancel={() => setNoLink(false)}
        onClose={() => setNoLink(false)}
      >
        <Radio size={28} />
        <h2 id="directory-no-link-title">
          라이브 링크가 연결되어 있지 않습니다
        </h2>
        <p>셀러가 아직 라이브 링크를 설정하지 않았습니다.</p>
        <button
          className="directory-primary"
          autoFocus
          onClick={() => setNoLink(false)}
        >
          확인
        </button>
      </dialog>
    </section>
  );
}
// 라이브 카드 (2026-11-24): 실제 방송은 커버·제목·셀러 프로필·버튼 모두 시청 화면(로그인 전에는 송출 입구)으로,
// 예시 방송은 갈 방송이 없어 "방송 준비 중"으로 표시하고 프로필만 셀러샵 목록으로 보낸다.
function LiveTile({
  live: l,
  href,
  loggedIn,
}: {
  live: DirectoryLive;
  href: string;
  loggedIn: boolean;
}) {
  const cover = (
    <>
        <SafeImage
          src={l.thumbnail || l.seller.logo}
          placeholder={pickSellerAvatar(l.seller.slug)}
          alt=""
          width={480}
          height={360}
          className="directory-cover-image"
        />
        <div className="directory-live-top">
          <OnAir demo={l.demo} />
          <span className="directory-viewers">
            <Eye size={13} />
            {directoryCount(l.viewerCount)}
          </span>
        </div>
        {!l.demo && (
          <span className="directory-play">
            <Play size={20} fill="currentColor" />
          </span>
        )}
    </>
  );
  return (
    <article className="directory-live-card">
      {l.demo ? (
        <div className="directory-live-cover">{cover}</div>
      ) : (
        <Link
          href={href}
          className="directory-live-cover"
          aria-label={l.seller.name + " 라이브 시청: " + l.title}
        >
          {cover}
        </Link>
      )}
      <div className="directory-live-copy">
        <p className="directory-category">
          {l.seller.category || "라이브 쇼핑"}
        </p>
        {l.demo ? (
          <h2>{l.title}</h2>
        ) : (
          <Link href={href}>
            <h2>{l.title}</h2>
          </Link>
        )}
        <Link
          className="directory-live-seller"
          href={liveSellerHome(l, loggedIn)}
          data-testid="live-card-seller"
          aria-label={l.seller.name + (l.demo ? " 셀러샵 둘러보기" : " 라이브로 이동")}
        >
          <SafeImage
            src={l.seller.logo}
            placeholder={pickSellerAvatar(l.seller.slug)}
            alt=""
            width={30}
            height={30}
            className="directory-live-avatar"
          />
          <span>{l.seller.name}</span>
        </Link>
        {l.appear ? <AppearSellerChip appear={{ shopName: l.appear.name, image: l.appear.image, slug: l.appear.slug }} className="mt-1" /> : null}
        <div className="directory-live-meta">
          <span>
            <ShoppingBag size={14} />
            소개 상품 {l.productCount}개
          </span>
          {l.startedAt && Number.isFinite(Date.parse(l.startedAt)) && (
            <time dateTime={l.startedAt}>
              {new Date(l.startedAt).toLocaleTimeString("ko-KR", {
                hour: "2-digit",
                minute: "2-digit",
              })}{" "}
              시작
            </time>
          )}
        </div>
      </div>
      {l.demo ? (
        <span
          className="directory-live-cta is-idle"
          aria-disabled="true"
          data-testid="live-card-idle"
        >
          <Radio size={15} />
          방송 준비 중
        </span>
      ) : (
        <Link href={href} className="directory-live-cta">
          <Radio size={15} />
          라이브 시청
        </Link>
      )}
    </article>
  );
}
// 검색 결과 셀러 (2026-11-24): 방송 중이면 시청 화면(로그인 전에는 송출 입구),
// 방송 중이 아니면 라이브 송출 입구(예약·최근 방송), 입구도 없으면 셀러샵.
function SearchSeller({
  seller: s,
  loggedIn,
  onNoLink,
}: {
  seller: LiveSellerResult;
  loggedIn: boolean;
  onNoLink: () => void;
}) {
  const externalLive =
    s.isLive && !s.liveShareCode ? safeExternalLive(s.liveLink) : null;
  const href =
    s.isLive && s.liveShareCode
      ? "/live/" +
        encodeURIComponent(s.liveShareCode) +
        (loggedIn ? "/watch" : "")
      : externalLive ||
        liveStudioHref(s.studioCode) ||
        (s.isLive ? null : "/shop/" + encodeURIComponent(s.slug));
  const external = Boolean(externalLive && href === externalLive);
  const content = (
    <>
      <div className="directory-search-avatar">
        <SafeImage
          src={s.profileImage}
          placeholder={pickSellerAvatar(s.id)}
          alt={s.shopName}
          width={80}
          height={80}
          className="directory-avatar-image"
        />
      </div>
      <div className="directory-search-seller-copy">
        <h2>{s.shopName}</h2>
        <p>{s.mood || "라이브 셀러"}</p>
        {s.isLive ? (
          <OnAir />
        ) : (
          <span className="directory-offline">방송 준비 중</span>
        )}
      </div>
    </>
  );
  return (
    <article className="directory-search-seller">
      {href ? (
        <Link
          href={href}
          target={external ? "_blank" : undefined}
          rel={external ? "noopener noreferrer" : undefined}
          className="directory-search-seller-main"
        >
          {content}
        </Link>
      ) : (
        <button onClick={onNoLink} className="directory-search-seller-main">
          {content}
        </button>
      )}
      <Link
        href={"/shop/" + encodeURIComponent(s.slug)}
        className="directory-shop-link"
      >
        셀러샵
        <ShoppingBag size={14} />
      </Link>
    </article>
  );
}


// ── 지난 방송 (2026-12-04) ─────────────────────
type PastLive = {
  code: string;
  title: string;
  thumbnail: string | null;
  startedAt: string | null;
  endedAt: string | null;
  hasReplay: boolean;
  viewerCount: number;
  productCount: number;
  seller: { name: string; slug: string; logo: string | null; category: string | null };
  appear?: { name: string; image: string | null; slug: string } | null;
};
function PastLives({ view }: { view: string }) {
  const [rows, setRows] = useState<PastLive[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/live/recent", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => alive && setRows(Array.isArray(d?.lives) ? d.lives : []))
      .catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, []);
  if (!rows || rows.length === 0) return null;
  return (
    <section className="directory-past" aria-labelledby="directory-past-title" data-testid="live-past">
      <h2 id="directory-past-title" className="directory-past-title">
        지난 방송 <span>최근 30일</span>
      </h2>
      <div className="directory-lives" data-view={view}>
        {rows.map((l) => {
          const href = "/live/" + encodeURIComponent(l.code);
          const at = l.endedAt ?? l.startedAt;
          return (
            <article key={l.code} className="directory-live-card" data-testid="live-past-card">
              <Link href={href} className="directory-live-cover" aria-label={l.seller.name + " 지난 방송: " + l.title}>
                <SafeImage src={l.thumbnail || l.seller.logo} placeholder={pickSellerAvatar(l.seller.slug)} alt="" width={480} height={360} className="directory-cover-image" />
                <div className="directory-live-top">
                  <span className="directory-past-badge">{l.hasReplay ? "다시보기" : "지난 방송"}</span>
                </div>
              </Link>
              <div className="directory-live-copy">
                <p className="directory-category">{l.seller.category || "라이브 쇼핑"}</p>
                <Link href={href}>
                  <h2>{l.title}</h2>
                </Link>
                <Link className="directory-live-seller" href={href}>
                  <SafeImage src={l.seller.logo} placeholder={pickSellerAvatar(l.seller.slug)} alt="" width={30} height={30} className="directory-live-avatar" />
                  <span>{l.seller.name}</span>
                  {l.appear ? <AppearSellerChip appear={{ shopName: l.appear.name, image: l.appear.image, slug: l.appear.slug }} className="ml-1" /> : null}
                </Link>
                <div className="directory-live-meta">
                  <span>
                    <ShoppingBag size={14} />
                    소개 상품 {l.productCount}개
                  </span>
                  {at && Number.isFinite(Date.parse(at)) && (
                    <time dateTime={at}>{new Date(at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })} 방송</time>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
