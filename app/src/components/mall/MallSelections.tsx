"use client";
import { useState } from "react";
import type { MallCategoryView, MallProductView } from "@/lib/mall/types";
import ProductCard from "./ProductCard";
export default function MallSelections({
  products,
  categories,
  rate,
}: {
  products: MallProductView[];
  categories: MallCategoryView[];
  rate: number;
}) {
  const [cat, setCat] = useState("");
  const roots = categories
    .filter(
      (c) =>
        !c.parentId &&
        products.some(
          (p) =>
            p.categoryId === c.id ||
            categories.find((k) => k.id === p.categoryId)?.parentId === c.id,
        ),
    )
    .slice(0, 6);
  const items = products.filter(
    (p) =>
      !cat ||
      p.categoryId === cat ||
      categories.find((c) => c.id === p.categoryId)?.parentId === cat,
  );
  return (
    <>
      <div className="mall-tabs" role="group" aria-label="추천 상품 카테고리">
        <button
          type="button"
          className={!cat ? "active" : ""}
          onClick={() => setCat("")}
          aria-pressed={!cat}
        >
          전체
        </button>
        {roots.map((c) => (
          <button
            type="button"
            key={c.id}
            className={cat === c.id ? "active" : ""}
            onClick={() => setCat(c.id)}
            aria-pressed={cat === c.id}
          >
            {c.name}
          </button>
        ))}
      </div>
      <div className="mall-product-grid">
        {items.slice(0, 8).map((p) => (
          <ProductCard key={p.id} p={p} rate={rate} />
        ))}
      </div>
    </>
  );
}
