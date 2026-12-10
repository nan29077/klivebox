"use client";
import { type CSSProperties } from "react";
import type { Design } from "@/lib/izbeau/config";
import "./sellerda-loading.css";
export default function SellerdaLoader({
  size = 96,
  design,
}: {
  size?: number;
  design?: Design;
}) {
  return (
    <div
      className="sellerda-loader"
      role="status"
      aria-live="polite"
      style={
        {
          "--loader-size": `${Math.max(24, Math.min(size, 96))}px`,
        } as CSSProperties
      }
    >
      <img
        className="sellerda-loader-icon"
        src="/klivebox/mark.svg"
        width={size}
        height={size}
        alt=""
        aria-hidden="true"
      />
      <p>잠시만 기다려주세요</p>
    </div>
  );
}
