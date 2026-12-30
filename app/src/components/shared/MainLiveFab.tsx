"use client";
// 본 사이트 오른쪽 아래 라이브 버튼 (2026-11-23 — 폐쇄몰에서 본 사이트로 옮김)
// 누르면 라이브·숏폼 미리보기 창이 화면 가운데 뜨고, 라이브는 셀러 라이브 화면(/live/코드)에서 크게 본다.
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Radio } from "lucide-react";
import MallLiveMiniPlayer from "@/components/mall/MallLiveMiniPlayer";
import "./main-live-fab.css";

/**
 * placement="legacy": 모바일형 화면(라이브·셀러샵 목록 등)에서 문의·위로가기 버튼 위에 둥근 버튼으로 붙는다
 * placement="inline": K 라이브 박스 메인 시작 버튼 줄([캡틴으로 시작하기][셀러 상품 보기][라이브])에 들어가는 버튼
 */
export default function MainLiveFab({ style, placement = "corner", className = "" }: { style?: CSSProperties; placement?: "corner" | "legacy" | "inline"; className?: string }) {
  const compact = placement === "legacy";
  const pathname = usePathname() ?? "";
  const search = useSearchParams();
  const productDetail = /^\/products\/[^/]+$/.test(pathname);
  // 셀러샵에서 연 상세(legacy)와 셀러의 직접 링크에서는 다른 셀러의 방송 목록을 불러오지 않는다.
  const sellerDetail = productDetail && (compact || !!search?.get("ref") || !!search?.get("sellerId") || !!search?.get("seller"));
  const hidden = sellerDetail || /^\/live\/[^/]+/.test(pathname);
  const [open, setOpen] = useState(false);
  const [onAir, setOnAir] = useState(0);
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => {
    if (hidden) {
      setOpen(false);
      return;
    }
    let alive = true;
    fetch("/api/mall/live", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => alive && setOnAir(Array.isArray(d?.lives) ? d.lives.filter((l: { id: string }) => !String(l.id).startsWith("demo-live-")).length : 0))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [hidden]);
  if (hidden) return null;
  const detail = productDetail || pathname === "/cart";
  if (placement === "inline")
    return (
      <span className="main-live-root main-live-inline-root">
        <button
          type="button"
          className={"main-live-inline" + (open ? " active" : "") + (className ? " " + className : "")}
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label="라이브 미리보기"
          data-testid="home-start-live"
        >
          <Radio aria-hidden />
          라이브
          {onAir > 0 && <em aria-label={`방송 중 ${onAir}개`}>LIVE</em>}
        </button>
        <MallLiveMiniPlayer open={open} onClose={close} isMember site="main" />
      </span>
    );
  return (
    <div className="main-live-root">
      <button
        type="button"
        className={"main-live-fab" + (compact ? " compact legacy" : "") + (compact && detail ? " detail" : "") + (compact && /^\/(cart|checkout)$/.test(pathname) ? " clear" : "") + (open ? " active" : "")}
        style={style}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="라이브 미리보기"
        data-testid="main-live-fab"
      >
        <Radio aria-hidden />
        {onAir > 0 && <em aria-label={`방송 중 ${onAir}개`}>LIVE</em>}
      </button>
      <MallLiveMiniPlayer open={open} onClose={close} isMember site="main" />
    </div>
  );
}
