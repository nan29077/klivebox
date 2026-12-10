"use client";
// K 브랜드몰 숏폼 — 모아보기(모바일 2개·PC 5개씩)와 전체 화면(위아래 스와이프).
// 누구나 볼 수 있고, 구매는 몰 회원(회원가)만. 비회원이 구매를 누르면 가입 안내를 띄운다.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Clapperboard, Eye, Heart } from "lucide-react";
import ShortformViewer from "@/components/shortform/ShortformViewer";
import MallLiveShortSwitch from "./MallLiveShortSwitch";
import { memberPrice } from "@/lib/mall/format";
import type { ShortFormCard, ShortFormProductView } from "@/lib/shortform/server";
import "./mall-shorts.css";

type Props = { shorts: ShortFormCard[]; demo: boolean; isMember: boolean; loggedIn: boolean; rate: number };

const count = (n: number) => (n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, "") + "만" : n.toLocaleString("ko-KR"));
const sec = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "");

function useMallBuy({ isMember, loggedIn, demo }: Pick<Props, "isMember" | "loggedIn" | "demo">) {
  const router = useRouter();
  const [prompt, setPrompt] = useState<ShortFormProductView | null>(null);
  const buy = useCallback(
    (_s: ShortFormCard, p: ShortFormProductView) => {
      if (isMember || demo) router.push("/mall/products/" + encodeURIComponent(p.productId));
      else setPrompt(p);
    },
    [isMember, demo, router],
  );
  const modal = prompt ? (
    <div className="msf-join-backdrop" role="dialog" aria-modal="true" aria-label="회원 가입 안내" onClick={() => setPrompt(null)}>
      <div className="msf-join" onClick={(e) => e.stopPropagation()}>
        <h2>회원가로 구매하려면 가입이 필요해요</h2>
        <p>
          &lsquo;{prompt.name}&rsquo;은 K 브랜드몰 회원 전용 가격으로 판매돼요. 셀러 코드나 초대 링크로 등록하면 바로 회원가로 쇼핑할 수 있어요.
        </p>
        <div className="msf-join-actions">
          <Link href={"/mall/join?next=" + encodeURIComponent("/mall/products/" + prompt.productId)} className="msf-join-primary">
            {loggedIn ? "초대 코드 등록하기" : "간편 가입하고 회원가 보기"}
          </Link>
          {!loggedIn && (
            <Link href={"/mall/login?callbackUrl=" + encodeURIComponent("/mall/products/" + prompt.productId)} className="msf-join-secondary">
              이미 회원이에요 (로그인)
            </Link>
          )}
          <button type="button" className="msf-join-close" onClick={() => setPrompt(null)}>
            계속 둘러볼게요
          </button>
        </div>
      </div>
    </div>
  ) : null;
  return { buy, modal };
}

function usePrice(rate: number, isMember: boolean) {
  return useCallback(
    (p: ShortFormProductView) =>
      isMember && rate > 0 ? { price: memberPrice(p.price, rate), list: p.price, badge: `회원 ${rate}%` } : { price: p.price, list: null, badge: isMember ? null : "회원가 있음" },
    [rate, isMember],
  );
}

const shareUrl = (s: ShortFormCard) => (typeof window === "undefined" ? "" : `${location.origin}/mall/shorts?watch=${encodeURIComponent(s.shareCode)}`);

/** /mall/shorts — 숏폼 모아보기 */
export function MallShortGrid(props: Props) {
  const { shorts, demo, isMember, loggedIn, rate } = props;
  const params = useSearchParams();
  const router = useRouter();
  const watch = params?.get("watch") ?? null;
  const [open, setOpen] = useState<number | null>(null);
  const { buy, modal } = useMallBuy(props);
  const priceLabel = usePrice(rate, isMember);
  useEffect(() => {
    if (!watch) return;
    const i = shorts.findIndex((s) => s.shareCode === watch);
    if (i >= 0) setOpen(i);
  }, [watch, shorts]);
  const close = () => {
    setOpen(null);
    if (watch) router.replace("/mall/shorts", { scroll: false });
  };
  return (
    <section className="mall-container msf-page">
      <div className="msf-head">
        <div>
          <p className="mall-eyebrow">SHORT CLIPS</p>
          <h1>
            숏폼으로 보는 셀러 추천
            {shorts.length > 0 && <em>{shorts.length}</em>}
          </h1>
          <p>짧은 영상으로 상품을 보고, 마음에 들면 바로 회원가로 구매하세요.</p>
        </div>
        <MallLiveShortSwitch active="shorts" />
      </div>
      {!isMember && shorts.length > 0 && (
        <p className="msf-note">
          {loggedIn ? "숏폼은 누구나 볼 수 있어요. 초대 코드를 등록하면 회원가로 구매할 수 있어요." : "숏폼은 누구나 볼 수 있어요. 구매는 간편 가입 후 회원가로 할 수 있어요."}
        </p>
      )}
      {shorts.length === 0 ? (
        <div className="msf-empty">
          <Clapperboard aria-hidden />
          <strong>아직 올라온 숏폼이 없어요</strong>
          <p>곧 셀러들의 숏폼이 올라와요. 회원가 상품을 먼저 둘러보세요.</p>
          <Link href="/mall/products" className="mall-btn outline">
            상품 보기
          </Link>
        </div>
      ) : (
        <ul className="msf-grid">
          {shorts.map((s, i) => (
            <li key={s.id}>
              <ShortCard s={s} priceLabel={priceLabel} onOpen={() => setOpen(i)} />
            </li>
          ))}
        </ul>
      )}
      {open !== null && shorts[open] && (
        <ShortformViewer items={shorts} initialIndex={open} onClose={close} onBuy={buy} shareUrl={shareUrl} priceLabel={priceLabel} accent="#0050c8" />
      )}
      {modal}
    </section>
  );
}

function ShortCard({ s, onOpen, priceLabel }: { s: ShortFormCard; onOpen: () => void; priceLabel: (p: ShortFormProductView) => { price: number; list?: number | null } }) {
  const [imgOk, setImgOk] = useState(true);
  const p = s.products[0];
  const pl = p ? priceLabel(p) : null;
  return (
    <button type="button" className="msf-card" onClick={onOpen} aria-label={`숏폼 보기: ${s.title}`}>
      {s.coverUrl && imgOk ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={s.coverUrl} alt="" loading="lazy" onError={() => setImgOk(false)} />
      ) : (
        <video src={s.videoUrl + "#t=0.5"} muted playsInline preload="metadata" />
      )}
      <span className="msf-card-top">
        <span className="msf-chip">
          <Eye aria-hidden /> {count(s.viewCount)}
        </span>
        <span style={{ display: "flex", gap: 4 }}>
          {s.demo && <span className="msf-chip">예시</span>}
          {s.durationSec ? <span className="msf-chip">{sec(s.durationSec)}</span> : null}
        </span>
      </span>
      <span className="msf-card-body">
        <span className="msf-card-title">{s.title}</span>
        {p && pl && (
          <span className="msf-card-product">
            {p.thumbnail && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.thumbnail} alt="" loading="lazy" />
            )}
            <span>
              <small>{p.name}</small>
              <b>
                {pl.list ? <s>{pl.list.toLocaleString("ko-KR")}</s> : null}
                {pl.price.toLocaleString("ko-KR")}원
              </b>
            </span>
          </span>
        )}
        {s.likeCount > 0 && (
          <span className="msf-chip" style={{ marginTop: 6 }}>
            <Heart aria-hidden /> {count(s.likeCount)}
          </span>
        )}
      </span>
    </button>
  );
}

/** /mall/live?tab=shorts — 플로팅 라이브 버튼의 전체 화면 숏폼(위아래 스와이프) */
export function MallShortsFull(props: Props & { initialCode?: string }) {
  const { shorts, isMember, rate, initialCode } = props;
  const router = useRouter();
  const { buy, modal } = useMallBuy(props);
  const priceLabel = usePrice(rate, isMember);
  const start = useMemo(() => Math.max(0, shorts.findIndex((s) => s.shareCode === initialCode)), [shorts, initialCode]);
  // mall-live-hub: 라이브 송출 화면과 같이 모바일에서 몰 머리·아래 메뉴를 숨기고 전체 화면으로 보여 준다
  if (!shorts.length)
    return (
      <div className="mall-live-hub msf-full-hub">
      <div className="msf-full-empty">
        <MallLiveShortSwitch active="shorts" variant="full" />
        <Clapperboard aria-hidden style={{ width: 36, height: 36, opacity: 0.6 }} />
        <strong>아직 올라온 숏폼이 없어요</strong>
        <Link href="/mall">몰 홈으로</Link>
      </div>
      </div>
    );
  return (
    <div className="mall-live-hub msf-full-hub">
      <ShortformViewer
        items={shorts}
        initialIndex={start}
        embedded
        onClose={() => router.push("/mall")}
        onBuy={buy}
        shareUrl={shareUrl}
        priceLabel={priceLabel}
        accent="#0050c8"
        topSlot={<MallLiveShortSwitch active="shorts" variant="full" />}
      />
      {modal}
    </div>
  );
}
