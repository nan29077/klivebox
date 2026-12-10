import type { CSSProperties } from "react";
import { getLiveMarginDesign } from "@/lib/liveSiteSettings";
import styles from "./LiveMarginBackdrop.module.css";

export default function LiveMarginBackdrop({ designId, placement = "live" }: { designId: string; placement?: "live" | "shop" }) {
  const design = getLiveMarginDesign(designId);
  if (!design) return null;

  return (
    <div aria-hidden="true" className={placement === "shop" ? `${styles.backdrop} ${styles.shop}` : styles.backdrop} style={{ "--live-margin-image": `url("${design.src}")` } as CSSProperties}>
      <span className={styles.left} />
      <span className={styles.right} />
    </div>
  );
}
