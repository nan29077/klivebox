import type { CSSProperties, ReactNode } from "react";
import { defaultMotion, type Motion } from "@/lib/stickerMotion";
import "./sticker-motion.css";
export default function StickerMotion({
  children,
  settings = defaultMotion,
}: {
  children: ReactNode;
  settings?: Motion;
}) {
  const { motion, speed } = settings;
  return (
    <span
      key={motion + speed}
      className="klb-sticker"
      data-motion={motion}
      style={
        {
          "--period": (motion === "float" ? 2.4 : motion === "pop" ? 0.72 : 1.3) * [1.5, 1, 0.69][speed] + "s",
        } as CSSProperties
      }
    >
      {children}
    </span>
  );
}
