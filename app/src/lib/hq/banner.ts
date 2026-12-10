import { designImage, type Design, type SiteConfig } from "./config";
import { mobileSceneImage } from "./media";
import { bannerPreset, DEFAULT_BANNER_PRESETS } from "./banner-presets";

export function bannerImages(
  banner: SiteConfig["landing"]["banners"][number],
  preview?: Design,
) {
  const sceneId =
    banner.id === "fashion" || banner.id === "retail"
      ? "fashion"
      : banner.id === "food"
        ? "food"
        : "beauty";
  const index = { beauty: 0, fashion: 1, food: 2 }[sceneId];
  const preset = preview ?? banner.preset;
  const desktopPreset = banner.desktopPreset ?? "auto";
  const selected = bannerPreset(
    desktopPreset === "auto" ? DEFAULT_BANNER_PRESETS[sceneId] : desktopPreset,
  );
  const widePreset = banner.widePreset ?? "auto";
  const wide =
    widePreset === "auto"
      ? !banner.desktopImage
        ? selected
        : undefined
      : bannerPreset(widePreset);
  return {
    desktop:
      banner.desktopImage || selected?.desktop || designImage(preset, index),
    wide: banner.wideImage || wide?.wide || "",
    mobile:
      banner.mobileImage ||
      banner.desktopImage ||
      mobileSceneImage(preset, index),
  };
}
