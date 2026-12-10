"use client";
import { useEffect, useState } from "react";
import HomeBannerVideo from "./HomeBannerVideo";
type Item = {
  id: string;
  desktopVideo: string;
  mobileVideo: string;
  videoPoster: string;
  mobileVideoPoster: string;
};
export default function HomeBannerGallery({
  items,
  primaryId,
  active,
  playing,
  onPlay,
}: {
  items: Item[];
  primaryId: string;
  active: boolean;
  playing: boolean;
  onPlay: () => void;
}) {
  const [columns, setColumns] = useState(1);
  useEffect(() => {
    if (!active) return;
    const desktop = window.matchMedia("(min-width: 1100px)"),
      tablet = window.matchMedia("(min-width: 761px)");
    const sync = () => setColumns(desktop.matches ? 3 : tablet.matches ? 2 : 1);
    sync();
    desktop.addEventListener("change", sync);
    tablet.addEventListener("change", sync);
    return () => {
      desktop.removeEventListener("change", sync);
      tablet.removeEventListener("change", sync);
    };
  }, [active]);
  const count = active ? columns : 1;
  const tiles =
    count === 3 && items.length === 3
      ? [items[2], items[0], items[1]]
      : items.slice(0, count);
  return (
    <div className="landing-gallery" data-columns={tiles.length}>
      {tiles.map((item) => (
        <div
          className="landing-gallery-tile"
          data-primary={item.id === primaryId || undefined}
          key={item.id}
        >
          <HomeBannerVideo
            active={active}
            playing={playing}
            desktop={item.desktopVideo}
            mobile={item.mobileVideo}
            poster={item.videoPoster}
            mobilePoster={item.mobileVideoPoster}
            framed
            onPlay={onPlay}
          />
        </div>
      ))}
    </div>
  );
}
