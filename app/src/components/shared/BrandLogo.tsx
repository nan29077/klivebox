import type { CSSProperties } from "react";

/** 배경 밝기에 맞춘 K 라이브 박스 워드마크와 심벌. */
export default function BrandLogo({
  variant = "light",
  symbolOnly = false,
  className = "h-8 w-auto",
  alt = "K 라이브 박스",
  style,
}: {
  variant?: "light" | "dark" | "footer-dark";
  symbolOnly?: boolean;
  className?: string;
  alt?: string;
  style?: CSSProperties;
}) {
  const isDark = variant === "dark" || variant === "footer-dark";
  const src = symbolOnly ? "/klivebox/mark.svg" : `/klivebox/logo-${isDark ? "dark" : "light"}.svg`;
  return (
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
}
