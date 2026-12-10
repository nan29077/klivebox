"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
export default function MallSearchBox({
  initial = "",
  autoFocus = false,
}: {
  initial?: string;
  autoFocus?: boolean;
}) {
  const [q, setQ] = useState(initial);
  const router = useRouter();
  useEffect(() => setQ(initial), [initial]);
  return (
    <form
      role="search"
      className="mall-search"
      onSubmit={(e) => {
        e.preventDefault();
        router.push(
          q.trim()
            ? "/mall/products?q=" + encodeURIComponent(q.trim())
            : "/mall/products",
        );
      }}
    >
      <input
        aria-label="상품명 또는 브랜드 검색"
        value={q}
        autoFocus={autoFocus}
        maxLength={50}
        onChange={(e) => setQ(e.target.value)}
        placeholder="상품명 또는 브랜드를 검색해 보세요"
      />
      <button type="submit" aria-label="검색">
        <Search />
      </button>
    </form>
  );
}
