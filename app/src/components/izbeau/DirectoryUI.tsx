"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  LayoutGrid,
  ImageOff,
  List,
  Radio,
  Search,
  Users,
} from "lucide-react";
import type { DirectoryView } from "@/lib/izbeau/discovery";
import { normalizeProfileAvatar } from "@/lib/defaults";
import "./directory.css";
export function useDirectoryView(key: string) {
  const [view, setView] = useState<DirectoryView>("card");
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved === "card" || saved === "list") setView(saved);
    } catch {}
  }, [key]);
  return [
    view,
    (next: DirectoryView) => {
      setView(next);
      try {
        localStorage.setItem(key, next);
      } catch {}
    },
  ] as const;
}
export function DirectoryIntro({
  kind,
  total,
  onAir,
}: {
  kind: "sellers" | "live";
  total: number;
  onAir: number;
}) {
  const sellers = kind === "sellers";
  return (
    <header className="directory-heading">
      <div>
        <p className="directory-eyebrow">
          K LIVE BOX · {sellers ? "LIVE SELLERS" : "LIVE NOW"}
        </p>
        <h1>{sellers ? "라이브 셀러" : "라이브"}</h1>
        <p className="directory-lead">
          {sellers
            ? "취향이 통하는 셀러를 발견하고, 샵과 라이브에서 더 가까이 만나세요."
            : "좋은 상품과 생생한 이야기가 만나는 곳. 지금 진행 중인 라이브를 만나보세요."}
        </p>
      </div>
      <div className="directory-heading-side">
        <div className="directory-summary">
          <span>
            <Users size={16} />
            {sellers ? "전체 셀러" : "라이브"}{" "}
            <b>{total.toLocaleString("ko-KR")}</b>
          </span>
          <span className="directory-onair">
            <Radio size={16} />
            방송 중 <b>{onAir.toLocaleString("ko-KR")}</b>
          </span>
        </div>
        <Link
          className="directory-crosslink"
          href={sellers ? "/live" : "/sellers"}
        >
          {sellers ? "라이브 둘러보기" : "라이브 셀러 만나기"}
          <ArrowUpRight size={16} />
        </Link>
      </div>
    </header>
  );
}
export function DirectoryViewToggle({
  view,
  onChange,
}: {
  view: DirectoryView;
  onChange: (v: DirectoryView) => void;
}) {
  return (
    <div className="directory-view" role="group" aria-label="보기 방식">
      <button
        type="button"
        aria-pressed={view === "card"}
        onClick={() => onChange("card")}
      >
        <LayoutGrid size={16} />
        카드형
      </button>
      <button
        type="button"
        aria-pressed={view === "list"}
        onClick={() => onChange("list")}
      >
        <List size={16} />
        리스트형
      </button>
    </div>
  );
}
export function DirectoryEmpty({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="directory-empty" role="status">
      <Search size={28} />
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function OnAir({ demo = false }: { demo?: boolean }) {
  return (
    <span className={"directory-live-badge" + (demo ? " is-demo" : "")}>
      <i />
      {demo ? "미리보기" : "ON AIR"}
    </span>
  );
}

/** SSR 때 먼저 실패한 이미지도 마운트 후 감지한다. 실제 등록 사진을 우선하고 실패할 때만 캐릭터로 전환. */
export function DirectoryImage({
  src,
  placeholder,
  alt,
  width = 100,
  height = 100,
  className = "",
}: {
  src?: string | null;
  placeholder?: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const ref = useRef<HTMLImageElement>(null);
  const candidates = [
    normalizeProfileAvatar(src),
    normalizeProfileAvatar(placeholder),
  ].filter((s): s is string => Boolean(s));
  const actual = candidates.find((s) => !failed.includes(s));
  const fail = () => {
    if (actual) setFailed((p) => (p.includes(actual) ? p : [...p, actual]));
  };
  useEffect(() => {
    if (actual && ref.current?.complete && ref.current.naturalWidth === 0)
      setFailed((p) => (p.includes(actual) ? p : [...p, actual]));
  }, [actual]);
  return actual ? (
    <img
      ref={ref}
      src={actual}
      alt={alt}
      width={width}
      height={height}
      loading="lazy"
      className={className}
      onError={fail}
    />
  ) : (
    <span
      role="img"
      aria-label={alt || "이미지 준비 중"}
      className={className}
      style={{
        display: "grid",
        placeItems: "center",
        background: "#eef4ff",
        color: "#8fabd0",
      }}
    >
      <ImageOff size={22} />
    </span>
  );
}
