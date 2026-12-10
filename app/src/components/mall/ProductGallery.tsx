"use client";
import { useState } from "react";
import { ImageIcon } from "lucide-react";
export default function ProductGallery({
  images,
  name,
}: {
  images: string[];
  name: string;
}) {
  const [index, setIndex] = useState(0);
  const i = Math.min(index, Math.max(images.length - 1, 0));
  return (
    <div className="mall-gallery">
      <div className="mall-gallery-main">
        {images.length ? (
          <img
            src={images[i]}
            alt={name}
            fetchPriority="high"
            width={700}
            height={700}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-gray-400">
            <ImageIcon size={55} />
          </div>
        )}
        {images.length > 1 && (
          <span className="mall-gallery-count">
            {i + 1} / {images.length}
          </span>
        )}
      </div>
      {images.length > 1 && (
        <div className="mall-gallery-thumbs">
          {images.map((src, n) => (
            <button
              type="button"
              key={src}
              onClick={() => setIndex(n)}
              className={n === i ? "active" : ""}
              aria-label={n + 1 + "번 상품 이미지"}
              aria-pressed={n === i}
            >
              <img src={src} alt="" width={65} height={65} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
