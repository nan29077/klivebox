"use client";

import { useEffect, useRef, useState } from "react";
import NoImagePlaceholder from "@/components/shared/NoImagePlaceholder";
import { isNoImageSrc } from "@/lib/defaults";
import { nameCardDisplaySrc } from "@/lib/live/nameCardShared";

interface ProductImageProps {
  src?: string | null;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  fallbackText?: string;
  iconSize?: number;
}

/**
 * 상품 썸네일 공통 컴포넌트.
 * - src 없음(null/빈 문자열) -> NoImagePlaceholder
 * - src 로드 실패              -> NoImagePlaceholder
 * - src 정상                  -> <img>
 */
export default function ProductImage({
  src,
  alt,
  width = 100,
  height = 100,
  className = "w-full h-full object-cover",
  iconSize = 14,
}: ProductImageProps) {
  const [error, setError] = useState(false);
  const image = useRef<HTMLImageElement>(null);

  const trimmed = (src && src.trim()) || "";
  useEffect(() => {
    setError(false);
    // 캐시된 404가 hydration 전에 끝나 onError를 놓친 경우도 대체 표시한다.
    if (image.current?.complete && image.current.naturalWidth === 0) setError(true);
  }, [trimmed]);

  if (!trimmed || error || isNoImageSrc(trimmed)) {
    return <NoImagePlaceholder className={className} iconSize={iconSize} />;
  }

  let imgSrc = trimmed;
  if (!imgSrc.startsWith("http") && !imgSrc.startsWith("/")) {
    imgSrc = "/" + imgSrc;
  }

  return (
    <img
      ref={image}
      src={nameCardDisplaySrc(imgSrc)}
      alt={alt}
      width={width}
      height={height}
      className={className}
      onError={() => setError(true)}
      style={{ minWidth: 0, minHeight: 0 }}
    />
  );
}
