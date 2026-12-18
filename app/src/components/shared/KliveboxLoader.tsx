"use client";
import { BrandSymbol } from "@/components/shared/BrandProvider";
import { type CSSProperties } from "react";
import type { Design } from "@/lib/hq/config";
import "./klivebox-loading.css";
export default function KliveboxLoader({
  size = 96,
  design,
}: {
  size?: number;
  design?: Design;
}) {
  return (
    <div
      className="klivebox-loader"
      role="status"
      aria-live="polite"
      style={
        {
          "--loader-size": `${Math.max(24, Math.min(size, 96))}px`,
        } as CSSProperties
      }
    >
      <BrandSymbol
        className="klivebox-loader-icon"
        width={size}
        height={size}
        alt=""
        aria-hidden="true"
      />
      <p>잠시만 기다려주세요</p>
    </div>
  );
}
