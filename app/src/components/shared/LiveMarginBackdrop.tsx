import { getLiveMarginDesign } from "@/lib/liveSiteSettings";
import styles from "./LiveMarginBackdrop.module.css";

export default function LiveMarginBackdrop({ designId, placement = "live" }: { designId: string; placement?: "live" | "shop" }) {
  const design = getLiveMarginDesign(designId);
  if (!design) return null;
  return (
    <div aria-hidden="true" className={placement === "shop" ? `${styles.backdrop} ${styles.shop}` : styles.backdrop}
      style={{ backgroundColor: design.matte }}>
      <img src={design.src} width={1536} height={1024} alt="" decoding="async" data-testid="live-margin" />
    </div>
  );
}
