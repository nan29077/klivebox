"use client";

import { useBrandAsset } from "@/components/shared/BrandProvider";
import type { BrandTone } from "@/lib/klivebox/brand";
import type { CSSProperties } from "react";
import { seasons, type Season } from "@/lib/season";
import { Ornament, useSeason } from "./ThemeEffect";

/** 배경 밝기에 맞춘 K 라이브 박스 워드마크와 심벌. */
export default function BrandLogo({
  variant = "light",
  tone,
  symbolOnly = false,
  className = "h-8 w-auto",
  alt = "K-livebox",
  style,
  seasonal = false,
}: {
  variant?: "light" | "dark" | "footer-dark";
  tone?: BrandTone;
  symbolOnly?: boolean;
  className?: string;
  alt?: string;
  style?: CSSProperties;
  seasonal?: boolean | Season;
}) {
  const { value } = useSeason();
  const decor = seasonal === true ? value.logo && seasons.find(s => s.id === value.theme) : seasonal;
  const isDark = variant === "dark" || variant === "footer-dark";
  const src = useBrandAsset(symbolOnly
    ? (isDark ? "mark-dark.svg" : "mark.svg")
    : (isDark ? "logo-dark.svg" : "logo-light.svg"), tone);
  const image = (
    <img
      src={src}
      alt={alt}
      width={symbolOnly ? 46 : 218}
      height={symbolOnly ? 46 : 48}
      className={`max-w-full object-contain ${className}`}
      style={style}
      decoding="async"
    />
  );
  if (!decor) return image;

  // 이미지의 기존 반응형 너비와 높이를 그대로 사용해야 작은 헤더에서도 여백이 변하지 않는다.
  return (
    <span className="season-logo" data-pin={decor.pin} data-symbol={symbolOnly} data-dark={isDark}>
      {image}
      <Ornament name={decor.pin} className="season-pin" />
      <Ornament name={decor.tip} className="season-tip" />
    </span>
  );
}
