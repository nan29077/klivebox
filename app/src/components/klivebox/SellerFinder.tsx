import Link from "next/link";
import { ArrowRight, Radio, Search, Store } from "lucide-react";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { shopPath } from "@/lib/klivebox/group";
import { bannerUrl, findBanner, storeBanners } from "@/lib/klivebox/storefront";
import { channelSlotIds } from "@/lib/liveChannel";
import { influencerOnlyUserIds } from "@/lib/mall/accounts";
import { sellerProfileImage } from "@/lib/sellerLive";
import { siteImage } from "@/lib/klivebox/siteImagery";
import css from "@/app/find-sellers/[kind]/sellers.module.css";

export type FinderKind = "live" | "group";
export type FinderParams = { q?: string; on?: string; page?: string };

// 셀러 검색 + 결과 목록 (셀러 찾기 화면과 건물 층 안내 화면에서 함께 쓴다)
// - 공동구매 셀러: 카드를 누르면 그 셀러의 공동구매 몰로 바로 이동
// - 라이브 셀러: [라이브 입구] 방송 중이면 시청 화면, 아니면 셀러의 라이브 채널 입구 / [셀러샵] 셀러샵
export async function readFinderQuery(kind: FinderKind, params: FinderParams) {
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 70) : "";
  const onAir = kind === "live" && params.on === "1";
  const requested = Number(params.page);
  const page = Number.isSafeInteger(requested) ? Math.max(1, Math.min(250, requested)) : 1;
  const isGroup = kind === "group";
  const [hidden, channels, tests] = await Promise.all([
    isGroup ? [] : influencerOnlyUserIds(),
    isGroup ? [] : channelSlotIds().catch(() => [] as string[]),
    process.env.NODE_ENV === "production" ? prisma.testAccount.findMany({ select: { userId: true } }) : [],
  ]);
  const criteria: Prisma.SellerProfileWhereInput = {
    isApproved: true,
    user: { isActive: true, role: "SELLER" },
    userId: { notIn: [...hidden, ...tests.map(x => x.userId)] },
    groupStore: isGroup ? { isNot: null } : { is: null },
    ...(isGroup ? {} : { id: { notIn: channels } }),
    ...(onAir ? { liveStreams: { some: { status: "LIVE" } } } : {}),
    ...(query ? { OR: [
      { shopName: { contains: query } }, { slug: { contains: query } }, { category: { contains: query } }, { shopDescription: { contains: query } },
      ...(isGroup ? [{ groupListings: { some: { product: { isActive: true, name: { contains: query } } } } }] : []),
    ] } : {}),
  };
  const size = 24;
  const [rows, total, onAirCount] = await Promise.all([
    prisma.sellerProfile.findMany({ where: criteria, skip: (page - 1) * size, take: size + 1, orderBy: [{ totalFans: "desc" }, { shopName: "asc" }, { id: "asc" }], select: {
      id: true, slug: true, shopName: true, shopDescription: true, shopBanner: true, shopLogo: true, category: true,
      user: { select: { avatar: true, image: true } }, groupStore: { select: { banner: true } },
      _count: { select: { groupListings: { where: { product: { isActive: true } } } } },
      liveStreams: { where: { status: "LIVE" }, orderBy: { startedAt: "desc" }, take: 1, select: { title: true, shareCode: true, thumbnailImage: true } },
    } }),
    prisma.sellerProfile.count({ where: { ...criteria, OR: undefined, liveStreams: undefined } }),
    isGroup ? Promise.resolve(0) : prisma.sellerProfile.count({ where: { ...criteria, OR: undefined, liveStreams: { some: { status: "LIVE" } } } }),
  ]);
  // 방송 중이 아닌 라이브 셀러는 가장 최근 방송 채널 코드로 라이브 입구를 연다.
  const offIds = isGroup ? [] : rows.filter(r => !r.liveStreams[0]).map(r => r.id);
  const recent = offIds.length ? await prisma.liveStream.findMany({
    where: { sellerId: { in: offIds } }, orderBy: { createdAt: "desc" }, select: { sellerId: true, shareCode: true },
  }) : [];
  const channelCode = new Map<string, string>();
  for (const r of recent) if (!channelCode.has(r.sellerId)) channelCode.set(r.sellerId, r.shareCode);
  return { kind, isGroup, query, onAir, page, size, rows, total, onAirCount, channelCode };
}

type FinderData = Awaited<ReturnType<typeof readFinderQuery>>;

export default function SellerFinder({ data, path, keep = {}, showTabs = true, tabHref }: {
  data: FinderData; path: string; keep?: Record<string, string>; showTabs?: boolean; tabHref?: (kind: FinderKind) => string;
}) {
  const { isGroup, query, onAir, page, size, rows, channelCode } = data;
  const nav = (options: Record<string, string> = {}) => {
    const q = new URLSearchParams({ ...keep, ...(query ? { q: query } : {}), ...(onAir ? { on: "1" } : {}), ...options });
    return path + (q.size ? "?" + q : "") + "#seller-finder";
  };
  const tab = tabHref ?? ((kind: FinderKind) => "/find-sellers/" + kind);
  return <div className={css.finder} id="seller-finder" data-kind={data.kind}>
    {showTabs && <nav className={css.tabs} aria-label="셀러 종류"><Link href={tab("live")} aria-current={!isGroup ? "page" : undefined}>라이브 셀러</Link><Link href={tab("group")} aria-current={isGroup ? "page" : undefined}>공동구매 셀러</Link></nav>}
    <form className={css.search} action={path + "#seller-finder"}>
      <Search size={20} aria-hidden="true"/>
      <input aria-label="셀러 검색" type="search" name="q" placeholder={isGroup ? "공동구매 셀러·몰 이름·상품 검색" : "라이브 셀러·샵 이름 검색"} maxLength={70} defaultValue={query}/>
      {Object.entries(keep).map(([k, v]) => <input key={k} type="hidden" name={k} value={v}/>)}
      {onAir && <input type="hidden" name="on" value="1"/>}
      <button>검색</button>
    </form>
    {!isGroup && <div className={css.filters}><Link href={nav({ on: "0" })} aria-current={!onAir ? "page" : undefined}>전체 셀러</Link><Link href={nav({ on: "1" })} aria-current={onAir ? "page" : undefined}><Radio size={17}/> 방송 중</Link></div>}
    <div className={css.resultsHead}>
      <h2>{query ? `‘${query}’ 검색 결과` : onAir ? "지금 방송 중인 셀러" : isGroup ? "공동구매 셀러 목록" : "라이브 셀러 목록"}</h2>
      <p>{isGroup ? "셀러를 누르면 그 셀러의 공동구매 샵으로 바로 이동해요." : "방송 중이면 라이브 입구로, 아니면 셀러샵에서 상품을 볼 수 있어요."}</p>
    </div>
    {rows.length === 0 && <p className={css.empty}>{query ? "검색 결과가 없습니다. 이름이나 상품 검색어를 바꿔 보세요." : onAir ? "현재 방송 중인 셀러가 없습니다." : "등록된 셀러가 없습니다."}</p>}
    <div className={css.grid}>{rows.slice(0, size).map(s => {
      const live = s.liveStreams[0];
      const logo = sellerProfileImage(s);
      const shop = "/shop/" + encodeURIComponent(s.slug);
      const code = live?.shareCode ?? channelCode.get(s.id);
      const liveHref = code ? "/live/" + encodeURIComponent(code) : null;
      const cover = isGroup ? bannerUrl((findBanner(s.groupStore?.banner) ?? storeBanners[0]).id) : live?.thumbnailImage || s.shopBanner || siteImage("live-lane", true);
      const body = <>
        <span className={css.cover}><img alt="" loading="lazy" src={cover}/>
          {live ? <span className={css.liveBadge}><Radio size={13}/> LIVE</span> : isGroup ? <span className={css.groupBadge}>공구 {s._count.groupListings}개</span> : null}
        </span>
        <span className={css.cardBody}>
          <span className={css.identity}>
            <span className={css.avatar}>{logo ? <img src={logo} alt="" loading="lazy"/> : s.shopName.slice(0, 1)}</span>
            <span><strong>{s.shopName}</strong>{s.category && <small>{s.category}</small>}</span>
          </span>
          <span className={css.description}>{live ? `지금 방송 중 · ${live.title}` : s.shopDescription || (isGroup ? "셀러가 고른 공동구매 상품을 공구가로 만나보세요." : "셀러가 고른 상품과 다음 방송을 셀러샵에서 확인하세요.")}</span>
          {isGroup && <span className={css.cta}>공동구매 샵 입장<ArrowRight size={16}/></span>}
        </span>
      </>;
      if (isGroup) return <Link className={css.card} key={s.slug} href={shopPath(s.slug)} aria-label={s.shopName + " 공동구매 샵 입장"}>{body}</Link>;
      return <div className={css.card} key={s.slug} data-live={live ? "1" : undefined}>
        <Link className={css.cardMain} href={live && liveHref ? liveHref : shop} aria-label={s.shopName + (live ? " 라이브 입장" : " 셀러샵 보기")}>{body}</Link>
        <span className={css.cardActions}>
          {liveHref
            ? <Link className={live ? css.actionLive : undefined} href={liveHref}><Radio size={15} aria-hidden="true"/>{live ? "라이브 보기" : "라이브 입구"}</Link>
            : <span className={css.actionOff} aria-disabled="true"><Radio size={15} aria-hidden="true"/>방송 준비 중</span>}
          <Link href={shop}><Store size={15} aria-hidden="true"/>셀러샵</Link>
        </span>
      </div>;
    })}</div>
    {(page > 1 || rows.length > size) && <nav className={css.pages} aria-label="검색 결과 페이지">
      {page > 1 && <Link href={nav({ page: String(page - 1) })}>이전</Link>}<span>{page} 페이지</span>
      {rows.length > size && <Link href={nav({ page: String(page + 1) })}>다음</Link>}
    </nav>}
  </div>;
}
