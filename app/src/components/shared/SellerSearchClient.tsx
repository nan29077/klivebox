"use client";
import BrandLogo from "@/components/shared/BrandLogo";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Radio, Search, ShoppingBag, Users, X } from "lucide-react";
import { DirectoryImage as SafeImage } from "@/components/hq/DirectoryUI";
import { pickSellerAvatar } from "@/lib/defaults";
import { sellerShopUrl } from "@/lib/utils";
import {
  directoryCount,
  filterDirectorySellers,
  liveStudioHref,
  type DirectorySeller,
} from "@/lib/hq/discovery";
import {
  DirectoryIntro,
  DirectoryViewToggle,
  DirectoryEmpty,
  OnAir,
  useDirectoryView,
} from "@/components/hq/DirectoryUI";
export default function SellerSearchClient({
  sellers,
}: {
  sellers: DirectorySeller[];
}) {
  const [view, setView] = useDirectoryView("klivebox-directory-sellers-view"),
    [search, setSearch] = useState(""),
    [category, setCategory] = useState(""),
    [liveOnly, setLiveOnly] = useState(false),
    [sort, setSort] = useState("popular");
  const categories = useMemo(
    () =>
      Array.from(
        new Set(
          sellers.map((s) => s.category).filter((s): s is string => Boolean(s)),
        ),
      ).sort((a, b) => a.localeCompare(b, "ko")),
    [sellers],
  );
  const filtered = useMemo(
    () =>
      filterDirectorySellers(sellers, search, category, liveOnly).sort(
        (a, b) =>
          // 2026-11-28 회의: 라이브 중인 셀러를 어떤 정렬에서도 맨 위에
          Number(Boolean(b.isLive)) - Number(Boolean(a.isLive)) ||
          (sort === "name"
            ? a.shopName.localeCompare(b.shopName, "ko")
            : sort === "new"
              ? Number(Boolean(b.isNew)) - Number(Boolean(a.isNew)) ||
                b.totalFans - a.totalFans
              : b.totalFans - a.totalFans),
      ),
    [sellers, search, category, liveOnly, sort],
  );
  const reset = () => {
    setSearch("");
    setCategory("");
    setLiveOnly(false);
  };
  return (
    <section className="hq-directory" data-directory="sellers">
      <DirectoryIntro
        kind="sellers"
        total={sellers.length}
        onAir={sellers.filter((s) => s.isLive).length}
      />
      <div className="directory-filter-panel">
        <div className="directory-search-row">
          <label className="directory-search">
            <Search size={19} />
            <input
              aria-label="라이브 셀러 검색"
              value={search}
              maxLength={80}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="셀러 이름, 카테고리, 취향으로 검색"
            />
            {search && (
              <button
                aria-label="검색어 지우기"
                type="button"
                onClick={() => setSearch("")}
              >
                <X size={16} />
              </button>
            )}
          </label>
          <div className="directory-status" role="group" aria-label="방송 상태">
            <button
              type="button"
              aria-pressed={!liveOnly}
              onClick={() => setLiveOnly(false)}
            >
              전체 셀러
            </button>
            <button
              type="button"
              aria-pressed={liveOnly}
              onClick={() => setLiveOnly(true)}
            >
              <Radio size={15} />
              방송 중
            </button>
          </div>
        </div>
        <div
          className="directory-categories"
          role="group"
          aria-label="셀러 카테고리"
        >
          <button
            type="button"
            aria-pressed={!category}
            onClick={() => setCategory("")}
          >
            전체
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
      </div>
      <div className="directory-toolbar">
        <p aria-live="polite">
          {liveOnly ? "방송 중인 셀러" : "전체 셀러"}{" "}
          <b>{filtered.length.toLocaleString("ko-KR")}</b>명
        </p>
        <div className="directory-toolbar-actions">
          <select
            aria-label="셀러 정렬"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="popular">인기순</option>
            <option value="new">신규 셀러순</option>
            <option value="name">이름순</option>
          </select>
          <DirectoryViewToggle view={view} onChange={setView} />
        </div>
      </div>
      {filtered.length ? (
        <div className="directory-sellers" data-view={view}>
          {filtered.map((s) => (
            <SellerTile key={s.slug} seller={s} />
          ))}
        </div>
      ) : (
        <DirectoryEmpty
          title={
            liveOnly
              ? "지금 방송 중인 셀러가 없습니다"
              : "조건에 맞는 셀러가 없습니다"
          }
          description="다른 검색어나 카테고리로 다시 찾아보세요."
          action={
            <button className="directory-primary" type="button" onClick={reset}>
              전체 셀러 보기
            </button>
          }
        />
      )}
    </section>
  );
}
function SellerTile({ seller: s }: { seller: DirectorySeller }) {
  const image =
    s.shopBanner ||
    s.displayImages?.[0] ||
    s.products?.find((p) => p.thumbnail)?.thumbnail;
  // 라이브 스튜디오 = 라이브 송출 입구(방송 중·예약·최근 방송). 없으면 "방송 준비 중"이고 프로필은 셀러샵 (2026-11-24)
  const studio = liveStudioHref(s.studioCode);
  return (
    <article className="directory-seller">
      <Link
        href={sellerShopUrl(s.slug)}
        className="directory-seller-cover"
        aria-label={s.shopName + " 셀러샵"}
      >
        {image ? (
          <SafeImage
            src={image}
            alt=""
            width={360}
            height={210}
            className="directory-cover-image"
          />
        ) : (
          <div className="directory-cover-fallback">
            <BrandLogo className="h-auto w-[70%] max-w-[145px]" />
          </div>
        )}
        {s.isLive ? (
          <OnAir />
        ) : s.isNew ? (
          <span className="directory-new">NEW</span>
        ) : null}
      </Link>
      <Link
        href={studio ?? sellerShopUrl(s.slug)}
        className="directory-avatar"
        aria-label={s.shopName + (studio ? " 라이브 스튜디오" : " 셀러샵")}
        data-testid="seller-card-avatar"
      >
        <SafeImage
          src={s.shopLogo}
          placeholder={pickSellerAvatar(s.slug)}
          alt={s.shopName}
          width={64}
          height={64}
          className="directory-avatar-image"
        />
      </Link>
      <div className="directory-seller-copy">
        <div className="directory-seller-title">
          <Link href={sellerShopUrl(s.slug)}>
            <h2>{s.shopName}</h2>
          </Link>
          <span className="directory-row-onair">{s.isLive && <OnAir />}</span>
        </div>
        <p className="directory-category">{s.category || "라이브 셀러"}</p>
        <p className="directory-description">
          {s.shopDescription ||
            s.mood ||
            "셀러의 샵에서 다양한 상품과 이야기를 만나보세요."}
        </p>
        {Boolean(s.tags?.length) && (
          <p className="directory-tags">{s.tags?.slice(0, 3).join(" ")}</p>
        )}
      </div>
      <div className="directory-seller-meta">
        <span>
          <Users size={14} />
          구독 {directoryCount(s.totalFans)}
        </span>
        <span>
          <ShoppingBag size={14} />
          상품 {directoryCount(s._count.shopProducts)}
        </span>
      </div>
      <div className="directory-seller-actions is-pair">
        <Link
          className="directory-act directory-act-shop"
          href={sellerShopUrl(s.slug)}
          data-testid="seller-card-shop"
        >
          <ShoppingBag size={14} />
          셀러샵
        </Link>
        {studio ? (
          <Link
            className="directory-act directory-act-studio"
            href={studio}
            data-testid="seller-card-studio"
          >
            <Radio size={14} />
            {/* 2026-11-28 방송 중이면 '방송 보기', 아니면 대표 방송(예약·최근 방송) 링크 */}
            {s.isLive ? "방송 보기" : "대표 방송"}
          </Link>
        ) : (
          <span
            className="directory-act directory-act-studio is-idle"
            aria-disabled="true"
            data-testid="seller-card-studio-idle"
          >
            <Radio size={14} />
            방송 준비 중
          </span>
        )}
      </div>
    </article>
  );
}
