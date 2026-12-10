"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Download, Loader2 } from "lucide-react";
import {
  couponSvg,
  type CouponArtwork as Artwork,
} from "@/lib/mall/coupon-design";
export default function CouponArtwork({
  value,
  url,
  downloadable = false,
  onSaved,
}: {
  value: Artwork;
  url?: string;
  downloadable?: boolean;
  onSaved?: () => Promise<void>;
}) {
  const [qr, setQr] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    setQr("");
    if (url)
      QRCode.toDataURL(url, {
        width: 480,
        margin: 4,
        errorCorrectionLevel: "M",
        color: { dark: "#17283d", light: "#ffffff" },
      })
        .then((v) => {
          if (alive) setQr(v);
        })
        .catch(() => {
          if (alive)
            setError("QR 이미지를 만들지 못했어요. 다시 시도해 주세요.");
        });
    return () => {
      alive = false;
    };
  }, [url]);
  const svg = couponSvg({ ...value, qrDataUrl: qr || undefined });
  const src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  const download = async () => {
    setBusy(true);
    setError("");
    try {
      if (document.fonts) await document.fonts.ready;
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 1440;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error();
      const img = new Image();
      img.src = src;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = reject;
      });
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, 1080, 1440);
      ctx.drawImage(img, 0, 0, 1080, 1440);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((v) => (v ? resolve(v) : reject()), "image/png"),
      );
      const objectUrl = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = objectUrl;
      a.download = (value.preview ? "쿠폰-시안" : "나의-전용-쿠폰") + ".png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      if (onSaved) await onSaved();
    } catch {
      setError("이미지를 저장하지 못했어요. 브라우저에서 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="coupon-artwork">
      <img
        src={src}
        alt={value.title + " 쿠폰 디자인"}
        width={1080}
        height={1440}
        draggable={false}
      />
      {downloadable && (
        <button
          type="button"
          className="coupon-btn coupon-btn-secondary"
          onClick={download}
          disabled={busy || (!!url && !qr)}
        >
          {busy ? (
            <Loader2 className="coupon-spin" aria-hidden />
          ) : (
            <Download aria-hidden />
          )}
          {value.preview ? "시안 이미지 저장" : "쿠폰 PNG 저장"}
        </button>
      )}
      {error && (
        <p role="alert" className="coupon-error">
          {error}
        </p>
      )}
    </div>
  );
}
