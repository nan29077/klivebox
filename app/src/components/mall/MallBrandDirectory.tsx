"use client";
// 브랜드 셀렉션 — 전체 브랜드 찾기(검색 · 가나다/ABC 색인 · 정렬)
import { useMemo, useState } from "react";
import { Search, SearchX, X } from "lucide-react";
import MallBrandTile from "./MallBrandTile";
import type { MallBrandSummaryView } from "@/lib/mall/brand-types";

const CHO = ["ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
const BASE: Record<string, string> = { ㄲ: "ㄱ", ㄸ: "ㄷ", ㅃ: "ㅂ", ㅆ: "ㅅ", ㅉ: "ㅈ" };
const INDEX = ["ㄱ", "ㄴ", "ㄷ", "ㄹ", "ㅁ", "ㅂ", "ㅅ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ", "A-Z", "기타"];
const SORTS = [
  { key: "count", label: "상품 많은 순" },
  { key: "name", label: "이름순" },
  { key: "new", label: "새로 들어온 순" },
] as const;

/** 브랜드명 첫 글자의 색인(초성 / A-Z / 기타) */
export function brandIndexOf(name: string) {
  const ch = name.trim().charAt(0);
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const c = CHO[Math.floor((code - 0xac00) / 588)];
    return BASE[c] ?? c;
  }
  if (/[a-z]/i.test(ch)) return "A-Z";
  return "기타";
}

export default function MallBrandDirectory({ brands, rate }: { brands: MallBrandSummaryView[]; rate: number }) {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState("");
  const [sort, setSort] = useState<(typeof SORTS)[number]["key"]>("count");
  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const b of brands) m[brandIndexOf(b.name)] = (m[brandIndexOf(b.name)] ?? 0) + 1;
    return m;
  }, [brands]);
  const list = useMemo(() => {
    const term = q.trim().toLocaleLowerCase();
    const out = brands.filter(
      (b) => (!idx || brandIndexOf(b.name) === idx) && (!term || b.name.toLocaleLowerCase().includes(term)),
    );
    if (sort === "name") out.sort((a, b) => a.name.localeCompare(b.name, "ko"));
    else if (sort === "new") out.sort((a, b) => b.latestAt.localeCompare(a.latestAt));
    else out.sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name, "ko"));
    return out;
  }, [brands, q, idx, sort]);
  return (
    <div className="mcl-directory">
      <div className="mcl-dir-tools">
        <label className="mcl-dir-search">
          <Search aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="브랜드 이름으로 찾기"
            aria-label="브랜드 검색"
            maxLength={40}
          />
          {q && (
            <button type="button" onClick={() => setQ("")} aria-label="검색어 지우기">
              <X />
            </button>
          )}
        </label>
        <nav className="mall-sort mcl-dir-sort" aria-label="브랜드 정렬">
          {SORTS.map((s) => (
            <button
              key={s.key}
              type="button"
              className={sort === s.key ? "active" : ""}
              aria-pressed={sort === s.key}
              onClick={() => setSort(s.key)}
            >
              {s.label}
            </button>
          ))}
        </nav>
      </div>
      <div className="mall-tabs mcl-dir-index" role="group" aria-label="브랜드 색인">
        <button type="button" className={!idx ? "active" : ""} aria-pressed={!idx} onClick={() => setIdx("")}>
          전체 <span>{brands.length}</span>
        </button>
        {INDEX.filter((k) => counts[k]).map((k) => (
          <button
            key={k}
            type="button"
            className={idx === k ? "active" : ""}
            aria-pressed={idx === k}
            onClick={() => setIdx(idx === k ? "" : k)}
          >
            {k}
          </button>
        ))}
      </div>
      <p className="mcl-dir-total">
        <b>{list.length}</b>개 브랜드
      </p>
      {list.length === 0 ? (
        <div className="mall-empty">
          <SearchX />
          <h2>찾으시는 브랜드가 없어요</h2>
          <p>다른 이름이나 색인으로 다시 찾아보세요.</p>
          <button
            type="button"
            className="mall-btn"
            onClick={() => {
              setQ("");
              setIdx("");
            }}
          >
            전체 브랜드 보기
          </button>
        </div>
      ) : (
        <div className="mcl-brand-grid">
          {list.map((b) => (
            <MallBrandTile b={b} rate={rate} key={b.name} />
          ))}
        </div>
      )}
    </div>
  );
}
